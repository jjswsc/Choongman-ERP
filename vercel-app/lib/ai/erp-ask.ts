import "server-only"

import { getBangkokDateTimeString } from "@/lib/bangkok-time"
import { resolveSaasTenantScope } from "@/lib/saas-tenant-scope"
import { streamChatCompletionWithTools, type LlmResult, type ToolChatMessage } from "@/lib/ai/llm"
import { applyAiDateRangePolicy, buildAiDataPolicy, type AiDataPolicy } from "@/lib/ai/policy"
import { buildAiIntentGuide, buildAiSystemPrompt, resolveAiResponseLanguage } from "@/lib/ai/llm-locale"
import {
  erpToolLabel,
  erpToolsForPolicy,
  executeErpTool,
  loadErpStoreDirectory,
  type ErpStoreEntry,
  type ErpToolContext,
} from "@/lib/ai/erp-tools"
import type { StoreOpsInsight } from "@/lib/ai/store-ops-advisor"
import { clipAskHistory, resolveAskStoreFromQuery, type ErpAskHistoryTurn } from "@/lib/ai/erp-ask-scope"
import { isModelUnavailableError, pickErpAskModel, type AiModelTier } from "@/lib/ai/model-routing"
import type { AiFact } from "@/lib/ai/ai-fact"
import type { AiCitation, AiIntent, AiScopedAuth } from "@/lib/ai/types"

const MAX_STORES_IN_PROMPT = 80

export type ErpAskMeta = {
  requestedStore: string
  resolvedStore: string
  isStoreCoerced: boolean
  storeScope: AiDataPolicy["storeScope"]
  requestedStart: string
  requestedEnd: string
  resolvedStart: string
  resolvedEnd: string
  maxDateRangeDays: number
  isDateRangeClamped: boolean
}

export type ErpAskEvent =
  | { type: "meta"; meta: ErpAskMeta; policy: AiDataPolicy }
  | { type: "tool"; name: string; label: string; status: "start" | "done" }
  | { type: "citations"; citations: AiCitation[] }
  | { type: "facts"; facts: AiFact[] }
  | { type: "store_ops"; insight: StoreOpsInsight }
  | { type: "delta"; text: string }
  | {
      type: "done"
      model: string | null
      usage: LlmResult["usage"]
      toolNames: string[]
      modelTier: AiModelTier
      routingReason: string
    }

export type ErpAskInput = {
  scoped: AiScopedAuth
  query: string
  intent: AiIntent
  lang: string
  requestedStore: string
  requestedStart: string
  requestedEnd: string
  history?: ErpAskHistoryTurn[]
  /** 기존 API 핸들러 재사용(원가 분석 등) — 요청자의 Authorization·Cookie */
  authHeaders?: Record<string, string>
}

const WEEKDAY_KO = ["일", "월", "화", "수", "목", "금", "토"]

function formatStoreDirectory(stores: ErpStoreEntry[]): string {
  if (!stores.length) return "(매장 목록 없음)"
  const lines = stores
    .slice(0, MAX_STORES_IN_PROMPT)
    .map((s) => `- ${s.code}${s.names.length ? `: ${s.names.filter((n) => n !== s.code).join(" / ")}` : ""}`)
  if (stores.length > MAX_STORES_IN_PROMPT) lines.push(`- … 외 ${stores.length - MAX_STORES_IN_PROMPT}개`)
  return lines.join("\n")
}

function buildErpSystemPrompt(input: {
  lang: string
  intent: AiIntent
  policy: AiDataPolicy
  scoped: AiScopedAuth
  stores: ErpStoreEntry[]
}): string {
  const now = getBangkokDateTimeString()
  const weekday = WEEKDAY_KO[new Date(`${now.slice(0, 10)}T12:00:00+07:00`).getUTCDay()]
  const scopeLine =
    input.policy.storeScope === "own_store"
      ? `이 사용자는 자기 매장(${input.scoped.store || "-"})만 조회할 수 있다. 도구의 store 인자는 서버에서 이 매장으로 고정된다.`
      : "이 사용자는 전 매장을 조회할 수 있다."
  return [
    buildAiSystemPrompt(input.lang),
    "",
    "## ERP 데이터 규칙",
    `- 현재 방콕 시각: ${now.slice(0, 16)} (${weekday}요일). "오늘·어제·이번 주"는 이 기준(Asia/Bangkok)으로 날짜를 계산한다.`,
    `- ${scopeLine} 조회 가능 기간은 최대 ${input.policy.maxDateRangeDays}일.`,
    "- 매출·주문·조리시간·근태·재고·인원 같은 수치 질문은 반드시 도구로 조회한 뒤 그 결과로만 답한다. 도구 없이 수치를 지어내지 않는다.",
    "- 질문에 매장·날짜·시간이 적혀 있으면 화면에서 고른 매장·기간보다 질문 내용을 우선한다. \"전매장·전체 매장·all stores\"이면 도구 store는 \"All\".",
    "- 매장 이름(한국어·태국어·영어 별칭)은 아래 매장 목록의 code로 바꿔 도구에 넘긴다.",
    "- 출근 인원은 get_attendance의 clockedInCount(출근한 고유 직원 수)이다. logCount는 출퇴근·휴식 기록 건수이므로 인원으로 쓰지 않는다. 재직 인원·적정 인원은 get_staffing이며 출근 인원과 섞지 않는다.",
    "- 도구가 준 이름 목록에 없는 직원을 \"기타 N명\"처럼 지어내지 않는다. 사용자가 이전 답을 정정하면 도구를 다시 조회하고 도구 숫자를 우선한다.",
    "- 결근·지각·\"누가 안 나왔어\"는 get_schedule_attendance(근무표 대비)를 쓴다. 근무표가 없는 날은 get_attendance만으로 출근 인원을 답한다.",
    "- 불만은 get_complaints, 일마감·정산 차액·미마감은 get_daily_close, 본사 발주·입고 요청은 get_store_orders, 배달앱 취소·Grab 영업 상태는 get_delivery_ops, 메뉴 원가율·마진은 get_menu_cost.",
    "- 답변에 쓰는 숫자는 도구 결과의 숫자를 그대로 쓴다(반올림만 허용). 화면에 도구 수치 카드가 따로 표시되므로 서로 달라지면 안 된다.",
    "- 이전 대화가 있으면 그 질문·답에 이어서 답한다. 후속 질문도 필요하면 도구를 다시 호출한다.",
    "- 직원용 태국어 LINE 공지로 바꿔 달라고 하면: 태국어, 남성 존칭 ครับ만 사용(ค่ะ/คะ 금지), 마크다운 표·굵게(**) 금지, 이모지·줄바꿈·번호로 구조화, 공지 본문만 하나의 ```text 코드 블록에 넣는다.",
    "- 비교가 도움이 되면(예: 평소 대비, 지난주 같은 요일) 도구를 한 번 더 호출해 비교한다.",
    "- 데이터 한계(조회 상한, 체크율 낮음, 데이터 없음)는 답변에 분명히 적는다.",
    "- 답변 형식: 결론 한두 문장 → 핵심 수치(필요하면 짧은 표) → 바로 할 수 있는 다음 행동 2~3개. 금액 단위는 THB.",
    `- ${buildAiIntentGuide(input.intent, resolveAiResponseLanguage(input.lang))}`,
    "",
    "## 매장 목록 (code: 별칭)",
    formatStoreDirectory(input.stores),
  ].join("\n")
}

function addUsage(a: LlmResult["usage"], b: LlmResult["usage"]): LlmResult["usage"] {
  if (!b) return a
  if (!a) return b
  return {
    promptTokens: a.promptTokens + b.promptTokens,
    completionTokens: a.completionTokens + b.completionTokens,
    totalTokens: a.totalTokens + b.totalTokens,
  }
}

export async function* runErpAsk(input: ErpAskInput): AsyncGenerator<ErpAskEvent> {
  const lang = resolveAiResponseLanguage(input.lang)
  const policy = buildAiDataPolicy({ scoped: input.scoped, intent: input.intent, requestedStore: input.requestedStore })
  const ranged = applyAiDateRangePolicy({
    start: input.requestedStart,
    end: input.requestedEnd,
    maxDays: policy.maxDateRangeDays,
  })
  const history = clipAskHistory(input.history)
  const [tenantScope, stores] = await Promise.all([
    resolveSaasTenantScope({ auth: input.scoped.auth }),
    loadErpStoreDirectory(input.scoped, policy),
  ])
  const askStore = resolveAskStoreFromQuery({
    query: input.query,
    resolvedStore: policy.resolvedStore,
    storeScope: policy.storeScope,
    history,
    storeTokens: stores.flatMap((s) => [s.code, ...s.names]),
  })
  yield {
    type: "meta",
    policy,
    meta: {
      requestedStore: policy.requestedStore,
      resolvedStore: askStore,
      isStoreCoerced: policy.isStoreCoerced,
      storeScope: policy.storeScope,
      requestedStart: input.requestedStart,
      requestedEnd: input.requestedEnd,
      resolvedStart: ranged.start || "",
      resolvedEnd: ranged.end || "",
      maxDateRangeDays: policy.maxDateRangeDays,
      isDateRangeClamped: ranged.isClamped,
    },
  }

  const ctx: ErpToolContext = { scoped: input.scoped, policy, tenantScope, lang, stores, authHeaders: input.authHeaders }
  const tools = erpToolsForPolicy(policy)
  const choice = pickErpAskModel({
    query: input.query,
    intent: input.intent,
    historyTurns: history.length,
    allStores: askStore === "All",
  })
  let activeModel = choice.model
  let modelTier = choice.tier

  const messages: ToolChatMessage[] = [
    { role: "system", content: buildErpSystemPrompt({ lang: input.lang, intent: input.intent, policy, scoped: input.scoped, stores }) },
    ...history.map((turn) =>
      turn.role === "assistant"
        ? ({ role: "assistant", content: turn.content } as ToolChatMessage)
        : ({ role: "user", content: turn.content } as ToolChatMessage)
    ),
    {
      role: "user",
      content:
        `화면 선택: 매장 ${askStore || "-"}, 기간 ${ranged.start || "-"} ~ ${ranged.end || "-"}\n` +
        `질문: ${input.query}`,
    },
  ]

  let model: string | null = null
  let usage: LlmResult["usage"] = null
  const toolNames: string[] = []

  for (let round = 0; round <= choice.maxToolRounds; round++) {
    const allowTools = round < choice.maxToolRounds
    let pendingCalls: { calls: { id: string; type: "function"; function: { name: string; arguments: string } }[]; content: string } | null = null
    for (let attempt = 0; attempt < 2; attempt++) {
      let emitted = false
      try {
        for await (const ev of streamChatCompletionWithTools(messages, {
          tools,
          toolChoice: allowTools ? "auto" : "none",
          temperature: 0.2,
          maxTokens: modelTier === "advanced" ? 2000 : 1500,
          model: activeModel,
        })) {
          if (ev.type === "delta") {
            emitted = true
            yield ev
          } else if (ev.type === "tool_calls") pendingCalls = ev
          else {
            model = ev.model ?? model
            usage = addUsage(usage, ev.usage)
          }
        }
        break
      } catch (e) {
        if (emitted || attempt > 0 || !choice.fallbackModel || activeModel === choice.fallbackModel || !isModelUnavailableError(e)) {
          throw e
        }
        activeModel = choice.fallbackModel
        modelTier = "fast"
      }
    }
    if (!pendingCalls || !allowTools) break

    messages.push({ role: "assistant", content: pendingCalls.content || null, tool_calls: pendingCalls.calls })
    for (const c of pendingCalls.calls) {
      yield { type: "tool", name: c.function.name, label: erpToolLabel(c.function.name, lang), status: "start" }
    }
    const results = await Promise.all(
      pendingCalls.calls.map(async (c) => ({ call: c, out: await executeErpTool(ctx, c.function.name, c.function.arguments) }))
    )
    for (const { call, out } of results) {
      toolNames.push(call.function.name)
      messages.push({ role: "tool", tool_call_id: call.id, content: out.content })
      yield { type: "tool", name: call.function.name, label: erpToolLabel(call.function.name, lang), status: "done" }
      if (out.citations.length) yield { type: "citations", citations: out.citations }
      if (out.facts?.length) yield { type: "facts", facts: out.facts }
      if (out.storeOps) yield { type: "store_ops", insight: out.storeOps }
    }
  }

  yield { type: "done", model, usage, toolNames, modelTier, routingReason: choice.reason }
}
