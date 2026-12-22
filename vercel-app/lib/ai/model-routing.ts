/** 질문 난이도별 모델 선택 — 단순 조회는 빠르고 싼 모델, 비교·원인 분석·리포트는 상위 모델 */

import type { AiIntent } from "@/lib/ai/types"

export type AiModelTier = "fast" | "advanced"

export type AiModelChoice = {
  tier: AiModelTier
  model: string
  /** 상위 모델 호출 실패 시 재시도할 모델 */
  fallbackModel: string | null
  maxToolRounds: number
  reason: string
}

const DEFAULT_FAST_MODEL = "gpt-4o-mini"
const DEFAULT_ADVANCED_MODEL = "gpt-4o"

const ANALYSIS_RE =
  /비교|대비|원인|이유|왜|분석|추세|트렌드|전략|개선|예측|리포트|보고서|요약해|정리해|compare|versus|\bvs\b|why|cause|trend|analy[sz]e|forecast|report|strategy|เปรียบเทียบ|สาเหตุ|ทำไม|วิเคราะห์|แนวโน้ม|รายงาน/i
const CORRECTION_RE = /틀렸|틀린|아닌데|잘못|다시\s*확인|그게\s*아니|wrong|incorrect|not right|ไม่ถูก|ผิด/i
const MULTI_TOPIC_RE = /(매출|근태|출근|재고|불만|발주|마감|배달|원가|조리).*(매출|근태|출근|재고|불만|발주|마감|배달|원가|조리)/

export function resolveAiModelEnv(env: Record<string, string | undefined> = process.env) {
  const fast = env.OPENAI_ERP_AI_MODEL?.trim() || DEFAULT_FAST_MODEL
  const advanced = env.OPENAI_ERP_AI_MODEL_ADVANCED?.trim() || DEFAULT_ADVANCED_MODEL
  const routing = String(env.OPENAI_ERP_AI_ROUTING || "").trim().toLowerCase()
  return { fast, advanced, routingEnabled: routing !== "off" && routing !== "0" && routing !== "false" }
}

export function pickErpAskModel(
  input: { query: string; intent: AiIntent; historyTurns: number; allStores: boolean },
  env: Record<string, string | undefined> = process.env
): AiModelChoice {
  const { fast, advanced, routingEnabled } = resolveAiModelEnv(env)
  const fastChoice = (reason: string): AiModelChoice => ({ tier: "fast", model: fast, fallbackModel: null, maxToolRounds: 4, reason })
  if (!routingEnabled || advanced === fast) return fastChoice(routingEnabled ? "same_model" : "routing_off")

  const q = String(input.query || "")
  const reasons: string[] = []
  if (input.intent === "reporting" || input.intent === "ops_recommend") reasons.push(`intent:${input.intent}`)
  if (ANALYSIS_RE.test(q)) reasons.push("analysis")
  if (CORRECTION_RE.test(q)) reasons.push("correction")
  if (MULTI_TOPIC_RE.test(q)) reasons.push("multi_topic")
  if (q.length > 160) reasons.push("long_query")
  if (input.allStores && input.historyTurns >= 4) reasons.push("long_all_store_thread")

  if (!reasons.length) return fastChoice("simple_lookup")
  return { tier: "advanced", model: advanced, fallbackModel: fast, maxToolRounds: 5, reason: reasons.join(",") }
}

/** 모델 이름 오류(미지원·권한 없음)처럼 다른 모델로 재시도하면 풀리는 실패인지 */
export function isModelUnavailableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || "")
  return /\((400|403|404)\)/.test(msg) && /model/i.test(msg)
}
