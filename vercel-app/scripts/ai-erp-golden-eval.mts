/**
 * AI 센터 정답 질문 세트 — 배포된 /api/ai/ask 를 실제 로그인 토큰으로 호출해
 * 도구 사용·답변 수치(도구 fact와 일치)·금지 문구를 검사한다.
 *
 *   AI_EVAL_BASE_URL=https://xxx.vercel.app AI_EVAL_TOKEN=<로그인 토큰> npm run ai:golden
 *   npm run ai:golden -- --only=attendance   (id 부분 일치)
 */
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { answerMentionsFact, type AiFact } from "../lib/ai/ai-fact"

type GoldenCase = {
  id: string
  query: string
  followup?: string
  store?: string
  intent?: "qa" | "reporting" | "ops_recommend"
  expectTools?: string[]
  factsMustAppear?: string[]
  mustInclude?: string[]
  mustNotMatch?: string[]
}

type AskResult = {
  answer: string
  facts?: AiFact[]
  toolNames?: string[]
  model?: string | null
  modelTier?: string | null
  conversationId?: number
}

const here = dirname(fileURLToPath(import.meta.url))
const baseUrl = String(process.env.AI_EVAL_BASE_URL || "").replace(/\/+$/, "")
const token = String(process.env.AI_EVAL_TOKEN || "").trim()
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7) || ""

if (!baseUrl || !token) {
  console.error("AI_EVAL_BASE_URL 과 AI_EVAL_TOKEN 이 필요합니다.")
  process.exit(2)
}

const { cases } = JSON.parse(readFileSync(join(here, "ai-erp-golden-cases.json"), "utf8")) as { cases: GoldenCase[] }

function todayBangkok(): string {
  return new Date().toLocaleString("en-CA", { timeZone: "Asia/Bangkok" }).slice(0, 10)
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${path} HTTP ${res.status}: ${text.slice(0, 300)}`)
  return JSON.parse(text) as T
}

function ask(c: GoldenCase, query: string, conversationId?: number): Promise<AskResult> {
  const today = todayBangkok()
  return post<AskResult>("/api/ai/ask", {
    query,
    intent: c.intent || "qa",
    store: c.store || "All",
    lang: "ko",
    dateRange: { start: today, end: today },
    conversationId,
  })
}

/** 이어 묻기는 서버가 저장된 대화에서 맥락을 읽으므로 첫 턴을 저장한다 */
async function saveTurn(c: GoldenCase, answer: string): Promise<number> {
  const saved = await post<{ conversationId: number }>("/api/ai/conversations", {
    query: `[golden] ${c.query}`,
    answer,
    intent: c.intent || "qa",
  })
  return saved.conversationId
}

function check(c: GoldenCase, r: AskResult): string[] {
  const fails: string[] = []
  const tools = r.toolNames || []
  for (const t of c.expectTools || []) if (!tools.includes(t)) fails.push(`도구 미사용: ${t} (사용: ${tools.join(",") || "없음"})`)
  for (const key of c.factsMustAppear || []) {
    const facts = (r.facts || []).filter((f) => f.key === key)
    if (!facts.length) {
      fails.push(`fact 없음: ${key}`)
      continue
    }
    const last = facts[facts.length - 1]
    if (!answerMentionsFact(r.answer, last)) fails.push(`답변에 수치 불일치: ${key}=${last.value}`)
  }
  for (const s of c.mustInclude || []) if (!r.answer.includes(s)) fails.push(`필수 문구 없음: ${s}`)
  for (const re of c.mustNotMatch || []) if (new RegExp(re).test(r.answer)) fails.push(`금지 패턴: /${re}/`)
  return fails
}

let failed = 0
const selected = cases.filter((c) => !only || c.id.includes(only))
for (const c of selected) {
  const started = Date.now()
  try {
    let r = await ask(c, c.query)
    if (c.followup) r = await ask(c, c.followup, await saveTurn(c, r.answer))
    const fails = check(c, r)
    const sec = ((Date.now() - started) / 1000).toFixed(1)
    if (fails.length) {
      failed += 1
      console.log(`✗ ${c.id} (${sec}s, ${r.modelTier || "-"} ${r.model || ""})`)
      for (const f of fails) console.log(`    - ${f}`)
      console.log(`    answer: ${r.answer.replace(/\s+/g, " ").slice(0, 240)}`)
    } else {
      console.log(`✓ ${c.id} (${sec}s, ${r.modelTier || "-"})`)
    }
  } catch (e) {
    failed += 1
    console.log(`✗ ${c.id} — ${e instanceof Error ? e.message : String(e)}`)
  }
}

console.log(`\n${selected.length - failed}/${selected.length} 통과`)
process.exit(failed ? 1 : 0)
