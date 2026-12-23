import { apiFetchWithOffline } from "@/lib/api-client"
import type { AiFact } from "@/lib/ai/ai-fact"
import type { DailyBriefing } from "@/lib/ai/daily-briefing-core"

export type { AiFact, DailyBriefing }
export type AiIntent = "qa" | "reporting" | "ops_recommend"
export type AiModelTier = "fast" | "advanced"

export interface AiScopeMeta {
  requestedStore: string
  resolvedStore: string
  isStoreCoerced: boolean
  storeScope: "all" | "own_store"
}

export interface AiAskPolicyMeta extends AiScopeMeta {
  requestedStart: string
  requestedEnd: string
  resolvedStart: string
  resolvedEnd: string
  maxDateRangeDays: number
  isDateRangeClamped: boolean
}

export interface AiAskRequest {
  query: string
  intent: AiIntent
  store?: string
  lang?: string
  dateRange?: { start?: string; end?: string }
  conversationId?: number
}

export interface AiCitation {
  id: string
  source: string
  title: string
  snippet: string
  updatedAt?: string | null
}

export interface AiAskResponse {
  answer: string
  plan?: string[]
  citations: AiCitation[]
  meta?: AiAskPolicyMeta
  externalSummary?: string
  externalSignals?: {
    date: string
    store: string
    weatherText: string
    rainProb: number | null
    tempMinC: number | null
    tempMaxC: number | null
    isHoliday: boolean
    holidayName: string | null
    eventTags: string[]
  }[]
  storeOpsMetrics?: {
    store: string
    start: string
    end: string
    salesTotal: number
    hqOutboundTotal: number
    ratioPct: number | null
    completedOrders: number
  } | null
  storeBreakdown?: {
    store: string
    salesTotal: number
    hqOutboundTotal: number
    ratioPct: number | null
    completedOrders: number
  }[] | null
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number } | null
  model?: string | null
  facts?: AiFact[]
  toolNames?: string[]
  modelTier?: AiModelTier | null
}

export class AiApiError extends Error {
  status: number
  code: string | null

  constructor(message: string, status: number, code?: string | null) {
    super(message)
    this.name = "AiApiError"
    this.status = status
    this.code = code || null
  }
}

function parseAiApiError(text: string, fallback: string): { message: string; code: string | null } {
  try {
    const parsed = JSON.parse(text) as { error?: unknown; code?: unknown }
    const message = String(parsed.error || "").trim() || fallback
    const code = parsed.code == null ? null : String(parsed.code)
    return { message, code }
  } catch {
    const message = String(text || "").trim() || fallback
    return { message, code: null }
  }
}

export interface AiCenterHealthResponse {
  step: number
  label: string
  allTablesOk: boolean
  openaiConfigured: boolean
  vectorSearchReady?: boolean
  readyForStep1: boolean
  tables: Record<string, { ok: boolean; error?: string }>
  nextActions: string[]
}

export async function getAiCenterHealth(): Promise<AiCenterHealthResponse> {
  const res = await apiFetchWithOffline("/api/ai/health")
  const text = await res.text()
  if (!res.ok) {
    const parsed = parseAiApiError(text, "AI 상태 확인 실패")
    throw new AiApiError(parsed.message, res.status, parsed.code)
  }
  return JSON.parse(text) as AiCenterHealthResponse
}

export async function askAiCenter(payload: AiAskRequest): Promise<AiAskResponse> {
  const res = await apiFetchWithOffline("/api/ai/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  const text = await res.text()
  if (!res.ok) {
    const parsed = parseAiApiError(text, "AI 질의 실패")
    throw new AiApiError(parsed.message, res.status, parsed.code)
  }
  return JSON.parse(text) as AiAskResponse
}

export type AiActionType =
  | "create_notice_draft"
  | "create_followup_task"
  | "update_followup_task_status"
  | "save_accounting_workflow_status"
  | "create_weather_campaign_draft"
  | "create_shift_adjustment_draft"

export interface AiActionProposalInput {
  actionType: AiActionType
  reason: string
  payload: Record<string, unknown>
}

export interface AiActionRequestRow {
  id: number
  status: "pending_approval" | "approved" | "rejected" | "executed" | "failed"
  actionType: AiActionType
  reason: string
  payload: Record<string, unknown>
  preview: string
  createdAt: string
  requestedBy: string
  requestedStore: string
  approvedBy?: string | null
  approvedAt?: string | null
  executedAt?: string | null
  error?: string | null
  executionResultType?: string | null
  executionResultId?: number | null
  continueUrl?: string | null
}

export async function proposeAiAction(payload: AiActionProposalInput): Promise<{ request: AiActionRequestRow }> {
  const res = await apiFetchWithOffline("/api/ai/actions/propose", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  const text = await res.text()
  if (!res.ok) {
    const parsed = parseAiApiError(text, "AI 실행 제안 실패")
    throw new AiApiError(parsed.message, res.status, parsed.code)
  }
  return JSON.parse(text) as { request: AiActionRequestRow }
}

/** 답변을 공지 작성·업무일지로 넘길 때 기록만 남긴다. 본문은 sessionStorage로 전달. */
export async function handoffAiAnswer(input: {
  kind: "notice" | "task"
  title: string
  content: string
  targetStore?: string
  dueDate?: string
}): Promise<{ url: string }> {
  const res = await apiFetchWithOffline("/api/ai/actions/handoff", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  })
  const text = await res.text()
  if (!res.ok) {
    const parsed = parseAiApiError(text, "넘기기 기록 실패")
    throw new AiApiError(parsed.message, res.status, parsed.code)
  }
  return JSON.parse(text) as { url: string }
}

export async function approveAiAction(input: {
  requestId: number
  approve: boolean
  comment?: string
}): Promise<{ ok: true; request: AiActionRequestRow }> {
  const res = await apiFetchWithOffline("/api/ai/actions/approve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  })
  const text = await res.text()
  if (!res.ok) {
    const parsed = parseAiApiError(text, "AI 승인 처리 실패")
    throw new AiApiError(parsed.message, res.status, parsed.code)
  }
  return JSON.parse(text) as { ok: true; request: AiActionRequestRow }
}

export async function getAiActionHistory(
  limit = 30,
  store?: string
): Promise<{ items: AiActionRequestRow[]; meta?: AiScopeMeta }> {
  const sp = new URLSearchParams()
  sp.set("limit", String(Math.max(1, Math.min(limit, 200))))
  if (store && String(store).trim()) sp.set("store", String(store).trim())
  const res = await apiFetchWithOffline(`/api/ai/actions/history?${sp.toString()}`)
  const text = await res.text()
  if (!res.ok) {
    const parsed = parseAiApiError(text, "AI 이력 조회 실패")
    throw new AiApiError(parsed.message, res.status, parsed.code)
  }
  return JSON.parse(text) as { items: AiActionRequestRow[]; meta?: AiScopeMeta }
}

export interface AiMetrics {
  pendingApprovals: number
  executedToday: number
  failedToday: number
  successRate7d: number
  promptTokensToday?: number
  completionTokensToday?: number
  totalTokensToday?: number
  meta?: AiScopeMeta
}

export async function getAiMetrics(store?: string): Promise<AiMetrics> {
  const sp = new URLSearchParams()
  if (store && String(store).trim()) sp.set("store", String(store).trim())
  const url = sp.toString() ? `/api/ai/metrics?${sp.toString()}` : "/api/ai/metrics"
  const res = await apiFetchWithOffline(url)
  const text = await res.text()
  if (!res.ok) {
    const parsed = parseAiApiError(text, "AI 지표 조회 실패")
    throw new AiApiError(parsed.message, res.status, parsed.code)
  }
  return JSON.parse(text) as AiMetrics
}

export async function syncExternalContext(days = 7): Promise<{ ok: boolean; synced: number; message?: string }> {
  const res = await apiFetchWithOffline("/api/ai/external/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ days }),
  })
  const text = await res.text()
  if (!res.ok) {
    const parsed = parseAiApiError(text, "외부 환경 동기화 실패")
    throw new AiApiError(parsed.message, res.status, parsed.code)
  }
  return JSON.parse(text) as { ok: boolean; synced: number; message?: string }
}

export interface AiNoticeDraftRow {
  id: number
  title: string
  content: string
  targetStore: string
  source: string
  createdBy: string
  createdAt: string
  continueUrl?: string
}

export interface AiFollowupTaskRow {
  id: number
  title: string
  description: string
  owner: string | null
  storeScope: string
  dueDate: string | null
  status: string
  source: string
  createdBy: string
  createdAt: string
  continueUrl?: string
}

export interface AiConversationSummary {
  id: number
  title: string
  lastIntent: string | null
  createdAt: string
  updatedAt: string
}

export interface AiConversationMessage {
  id: number
  role: "user" | "assistant"
  content: string
  intent: string | null
  createdAt: string
  meta?: {
    facts?: AiFact[]
    citations?: AiCitation[]
    toolNames?: string[]
    model?: string
    modelTier?: AiModelTier
  }
}

export async function getAiDrafts(
  store?: string,
  limit = 30
): Promise<{ noticeDrafts: AiNoticeDraftRow[]; followupTasks: AiFollowupTaskRow[]; meta?: AiScopeMeta }> {
  const sp = new URLSearchParams()
  sp.set("limit", String(Math.max(1, Math.min(limit, 100))))
  if (store && String(store).trim()) sp.set("store", String(store).trim())
  const res = await apiFetchWithOffline(`/api/ai/drafts?${sp.toString()}`)
  const text = await res.text()
  if (!res.ok) {
    const parsed = parseAiApiError(text, "AI 초안 조회 실패")
    throw new AiApiError(parsed.message, res.status, parsed.code)
  }
  return JSON.parse(text) as {
    noticeDrafts: AiNoticeDraftRow[]
    followupTasks: AiFollowupTaskRow[]
    meta?: AiScopeMeta
  }
}

export type AiAskStreamHandlers = {
  onMeta?: (payload: Partial<AiAskResponse>) => void
  onDelta?: (text: string) => void
  onTool?: (payload: { name: string; label: string; status: "start" | "done" }) => void
  onCitations?: (citations: AiCitation[]) => void
  onFacts?: (facts: AiFact[]) => void
  onDone?: (payload: {
    model?: string | null
    usage?: AiAskResponse["usage"]
    toolNames?: string[]
    modelTier?: AiModelTier | null
  }) => void
  onError?: (message: string) => void
}

export async function getStoreOpsInsight(store?: string, start?: string, end?: string): Promise<{
  summary: string
  lines: string[]
  hasData: boolean
  metrics?: AiAskResponse["storeOpsMetrics"]
  storeBreakdown?: NonNullable<AiAskResponse["storeBreakdown"]>
}> {
  const sp = new URLSearchParams()
  if (store && String(store).trim()) sp.set("store", String(store).trim())
  if (start) sp.set("start", start)
  if (end) sp.set("end", end)
  const url = sp.toString() ? `/api/ai/store-ops?${sp.toString()}` : "/api/ai/store-ops"
  const res = await apiFetchWithOffline(url)
  const text = await res.text()
  if (!res.ok) {
    const parsed = parseAiApiError(text, "매장 운영 지표 조회 실패")
    throw new AiApiError(parsed.message, res.status, parsed.code)
  }
  return JSON.parse(text) as {
    summary: string
    lines: string[]
    hasData: boolean
    metrics?: AiAskResponse["storeOpsMetrics"]
    storeBreakdown?: NonNullable<AiAskResponse["storeBreakdown"]>
  }
}

export async function askAiCenterStream(payload: AiAskRequest, handlers: AiAskStreamHandlers): Promise<void> {
  const res = await apiFetchWithOffline("/api/ai/ask/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  if (!res.ok || !res.body) {
    const text = await res.text()
    const parsed = parseAiApiError(text, "AI 스트리밍 질의 실패")
    throw new AiApiError(parsed.message, res.status, parsed.code)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const parts = buffer.split("\n\n")
    buffer = parts.pop() || ""
    for (const part of parts) {
      const line = part.trim()
      if (!line.startsWith("data:")) continue
      const raw = line.slice(5).trim()
      if (raw === "[DONE]") continue
      try {
        const json = JSON.parse(raw) as Record<string, unknown>
        const type = String(json.type || "")
        if (type === "meta") handlers.onMeta?.(json as Partial<AiAskResponse>)
        else if (type === "delta") handlers.onDelta?.(String(json.text || ""))
        else if (type === "tool") {
          handlers.onTool?.({
            name: String(json.name || ""),
            label: String(json.label || json.name || ""),
            status: json.status === "done" ? "done" : "start",
          })
        } else if (type === "citations") {
          handlers.onCitations?.(Array.isArray(json.citations) ? (json.citations as AiCitation[]) : [])
        } else if (type === "facts") {
          handlers.onFacts?.(Array.isArray(json.facts) ? (json.facts as AiFact[]) : [])
        } else if (type === "done") {
          handlers.onDone?.({
            model: json.model == null ? null : String(json.model),
            usage: json.usage as AiAskResponse["usage"],
            toolNames: Array.isArray(json.toolNames) ? json.toolNames.map(String) : [],
            modelTier: json.modelTier === "advanced" || json.modelTier === "fast" ? json.modelTier : null,
          })
        } else if (type === "error") handlers.onError?.(String(json.message || "stream error"))
      } catch {
        // ignore
      }
    }
  }
}

export async function getAiConversations(limit = 20): Promise<{ items: AiConversationSummary[] }> {
  const sp = new URLSearchParams()
  sp.set("limit", String(Math.max(1, Math.min(limit, 50))))
  const res = await apiFetchWithOffline(`/api/ai/conversations?${sp.toString()}`)
  const text = await res.text()
  if (!res.ok) {
    const parsed = parseAiApiError(text, "대화 이력 조회 실패")
    throw new AiApiError(parsed.message, res.status, parsed.code)
  }
  return JSON.parse(text) as { items: AiConversationSummary[] }
}

export async function getAiConversationDetail(id: number): Promise<{
  conversation: AiConversationSummary | null
  messages: AiConversationMessage[]
}> {
  const res = await apiFetchWithOffline(`/api/ai/conversations?id=${id}`)
  const text = await res.text()
  if (!res.ok) {
    const parsed = parseAiApiError(text, "대화 상세 조회 실패")
    throw new AiApiError(parsed.message, res.status, parsed.code)
  }
  return JSON.parse(text) as {
    conversation: AiConversationSummary | null
    messages: AiConversationMessage[]
  }
}

export async function saveAiConversationTurn(input: {
  conversationId?: number
  query: string
  answer: string
  intent: AiIntent
  meta?: Record<string, unknown>
}): Promise<{ conversationId: number; assistantMessageId: number | null }> {
  const res = await apiFetchWithOffline("/api/ai/conversations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  })
  const text = await res.text()
  if (!res.ok) {
    const parsed = parseAiApiError(text, "대화 저장 실패")
    throw new AiApiError(parsed.message, res.status, parsed.code)
  }
  const json = JSON.parse(text) as { conversationId: number; assistantMessageId?: number | null }
  return { conversationId: json.conversationId, assistantMessageId: json.assistantMessageId ?? null }
}

export interface AiFeedbackOverview {
  up: number
  down: number
  positiveRatePct: number | null
  recentNegative: {
    id: number
    createdAt: string
    userName: string
    userStore: string
    comment: string
    query: string
    answer: string
    toolNames: string
    model: string
    modelTier: string
    conversationId: number | null
  }[]
}

export async function sendAiFeedback(input: {
  rating: 1 | -1
  comment?: string
  query: string
  answer: string
  conversationId?: number
  messageId?: number | null
  facts?: AiFact[]
  toolNames?: string[]
  model?: string | null
  modelTier?: AiModelTier | null
}): Promise<void> {
  const res = await apiFetchWithOffline("/api/ai/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  })
  if (!res.ok) {
    const parsed = parseAiApiError(await res.text(), "평가 저장 실패")
    throw new AiApiError(parsed.message, res.status, parsed.code)
  }
}

export async function getAiFeedbackOverview(days = 7): Promise<AiFeedbackOverview> {
  const res = await apiFetchWithOffline(`/api/ai/feedback?days=${days}&limit=20`)
  const text = await res.text()
  if (!res.ok) {
    const parsed = parseAiApiError(text, "평가 조회 실패")
    throw new AiApiError(parsed.message, res.status, parsed.code)
  }
  return JSON.parse(text) as AiFeedbackOverview
}

export async function getAiDailyBriefing(input: {
  store?: string
  date?: string
  lang?: string
  refresh?: boolean
}): Promise<{ briefing: DailyBriefing; cached: boolean }> {
  const sp = new URLSearchParams()
  if (input.store) sp.set("store", input.store)
  if (input.date) sp.set("date", input.date)
  if (input.lang) sp.set("lang", input.lang)
  if (input.refresh) sp.set("refresh", "1")
  const res = await apiFetchWithOffline(`/api/ai/briefing?${sp.toString()}`)
  const text = await res.text()
  if (!res.ok) {
    const parsed = parseAiApiError(text, "브리핑 조회 실패")
    throw new AiApiError(parsed.message, res.status, parsed.code)
  }
  return JSON.parse(text) as { briefing: DailyBriefing; cached: boolean }
}

export async function getAiModuleStatus(): Promise<{ enabled: boolean }> {
  const res = await apiFetchWithOffline("/api/ai/module-status")
  if (!res.ok) return { enabled: true }
  return (await res.json()) as { enabled: boolean }
}
