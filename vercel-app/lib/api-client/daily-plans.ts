/**
 * 직급별 일일 일정표 API
 */
import type { HistoryDetail, HistoryEmployee, HistorySummary } from "@/lib/daily-plan-history"
import { apiFetch } from "../api/fetch"
import { apiFetchWithOffline } from "../api/fetch-offline"

export type DailyPlan = {
  id: number
  plan_date: string
  employee_id: number
  employee_name: string
  employee_store: string
  role_scope: string
  position: string
  store_name: string
  route_stores: string[] | null
  shift_in: string
  shift_out: string
  template_id: number | null
  status: string
  briefing_note: string
  published_at: string | null
  closed_at: string | null
  est_total: number
  actual_total: number
  work_log_id: string
}

export type DailyPlanItem = {
  id: number
  plan_id: number
  source: string
  ref_id: string
  store_name: string
  time_slot: string
  block: string
  category: string
  title: string
  description: string
  est_minutes: number
  link_type: string
  photo_required: boolean
  status: string
  started_at: string | null
  finished_at: string | null
  actual_minutes: number | null
  skip_reason: string
  photo_urls: string[] | null
  note: string
  sort_order: number
  delegated_to_employee_id?: number | null
  delegated_to_name?: string
  delegated_from_item_id?: number | null
  delegated_by_name?: string
}

export type DailyPlanSummary = {
  total: number
  done: number
  skipped: number
  cancelled?: number
  open: number
  estTotal: number
  actualTotal: number
  doneRate: number
}

export type DailyPlanBundle = {
  plan: DailyPlan
  items: DailyPlanItem[]
  summary: DailyPlanSummary
  /** 매장 간 이동 분 (템플릿) */
  travelMinutes?: number
}

export type MyDailyPlanResponse = {
  success?: boolean
  message?: string
  date?: string
  today: DailyPlanBundle | null
  tomorrow: DailyPlanBundle | null
  notReady?: boolean
}

export async function getMyDailyPlan(params: { date?: string; planId?: number } = {}) {
  const q = new URLSearchParams()
  if (params.date) q.set("date", params.date)
  if (params.planId) q.set("planId", String(params.planId))
  const res = await apiFetchWithOffline(`/api/getMyDailyPlan?${q}`)
  return (await res.json()) as MyDailyPlanResponse
}

export type DailyPlanItemAction =
  | "start"
  | "done"
  | "skip"
  | "reopen"
  | "note"
  | "photo"
  | "remove_photo"
  | "add"
  | "remove"
  | "cancel"
  | "delegate"
  | "verify_pass"
  | "verify_reject"

export async function updateDailyPlanItem(data: {
  action: DailyPlanItemAction
  itemId?: number
  planId?: number
  note?: string
  skipReason?: string
  photoUrl?: string
  actualMinutes?: number
  title?: string
  estMinutes?: number
  storeName?: string
  category?: string
  timeSlot?: string
  targetEmployeeId?: number
}) {
  const res = await apiFetch("/api/updateDailyPlanItem", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  })
  return (await res.json()) as {
    success?: boolean
    message?: string
    messageKey?: string
    item?: DailyPlanItem | null
    delegatedItem?: DailyPlanItem | null
    targetPlanId?: number
  }
}

export type DailyPlanTeamMember = {
  employeeId: number
  name: string
  nick: string
  store: string
  job: string
  planRole: string
  planId: number | null
  planStatus: string | null
  published: boolean
  total: number
  done: number
  open: number
  late: number
  doneRate: number
}

export async function getDailyPlanTeam(date?: string) {
  const q = new URLSearchParams()
  if (date) q.set("date", date)
  const res = await apiFetchWithOffline(`/api/store/daily-plan-team?${q}`)
  return (await res.json()) as {
    success?: boolean
    message?: string
    date?: string
    canManageTeam?: boolean
    mePlanId?: number | null
    members?: DailyPlanTeamMember[]
    notReady?: boolean
  }
}

export async function delegateDailyPlanItem(itemId: number, targetEmployeeId: number) {
  return updateDailyPlanItem({ action: "delegate", itemId, targetEmployeeId })
}

export type CloseDailyPlanResult = {
  planId: number
  done: number
  total: number
  estTotal: number
  actualTotal: number
  workLogId: string
  carried: number
}

export async function closeDailyPlan(planId: number) {
  const res = await apiFetch("/api/closeDailyPlan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ planId }),
  })
  return (await res.json()) as { success?: boolean; message?: string; messageKey?: string; result?: CloseDailyPlanResult }
}

export type ReopenDailyPlanResult = {
  planId: number
  carryRemoved: number
  carryKept: number
}

export async function reopenDailyPlan(planId: number) {
  const res = await apiFetch("/api/store/reopen-daily-plan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ planId }),
  })
  return (await res.json()) as {
    success?: boolean
    message?: string
    messageKey?: string
    result?: ReopenDailyPlanResult
  }
}

export type DailyPlanBoardRow = DailyPlan & {
  total: number
  done: number
  skipped: number
  estMinutes: number
  actualMinutes: number
  late: number
  doingTitle: string
  nextTitle: string
  visitsDone: number
  visitsTotal: number
  hqTasks: { id: number; title: string; store: string; estMinutes: number; status: string }[]
  isMine: boolean
  suspiciousFlags?: string[]
  suspiciousCount?: number
  suspiciousFlagCounts?: Partial<Record<"TOO_FAST" | "BULK" | "OUTSIDE_SHIFT" | "LEFT_OPEN", number>>
}

export type DailyPlanCandidate = {
  id: number
  name: string
  nick: string
  store: string
  job: string
  planRole: string
}

export type DailyPlanBoardResponse = {
  success?: boolean
  message?: string
  date: string
  today: string
  nowHm: string
  plans: DailyPlanBoardRow[]
  candidates: DailyPlanCandidate[]
  canEditTemplates?: boolean
  canAssignAll?: boolean
  notReady?: boolean
}

export async function getDailyPlanBoard(date: string, opts: { candidates?: boolean } = {}) {
  const q = new URLSearchParams({ date })
  if (opts.candidates) q.set("candidates", "1")
  const res = await apiFetchWithOffline(`/api/getDailyPlanBoard?${q}`)
  return (await res.json()) as DailyPlanBoardResponse
}

export type DailyPlanAssignmentTask = {
  title: string
  store?: string
  estMinutes?: number
  category?: string
  timeSlot?: string
}

export async function saveDailyPlanAssignment(data: {
  date: string
  employeeId: number
  routeStores?: string[]
  tasks?: DailyPlanAssignmentTask[]
  briefing?: string
  publish?: boolean
}) {
  const res = await apiFetch("/api/saveDailyPlanAssignment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  })
  return (await res.json()) as { success?: boolean; message?: string; messageKey?: string; planId?: number; pushed?: number }
}

export async function generateDailyPlans(date: string) {
  const res = await apiFetch("/api/generateDailyPlans", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ date }),
  })
  return (await res.json()) as {
    success?: boolean
    message?: string
    result?: { created: number; existing: number; skipped: number; failed: number }
  }
}

export type RoutineTemplateItemDto = {
  id?: number
  sortOrder: number
  timeSlot: string
  block: string
  category: string
  title: string
  description: string
  estMinutes: number
  weekdays: string
  photoRequired: boolean
  linkType: string
  perStore: boolean
  /** 0 = 전원 */
  employeeId: number
}

export type RoutineTemplateDto = {
  id: number
  name: string
  roleScope: string
  position: string
  storeName: string
  /** 0 = 직급·매장 공통 */
  employeeId: number
  status: string
  version: number
  note: string
  travelMinutes: number
  updatedBy: string
  updatedAt: string
  items: RoutineTemplateItemDto[]
}

export async function getRoutineTemplates() {
  const res = await apiFetchWithOffline("/api/getRoutineTemplates")
  return (await res.json()) as {
    success?: boolean
    list: RoutineTemplateDto[]
    canEdit?: boolean
    canCopy?: boolean
    storeLeadOnly?: boolean
    allowedStores?: string[]
    notReady?: boolean
  }
}

export async function saveRoutineTemplate(
  data: Partial<RoutineTemplateDto> & { deleteTemplate?: boolean; employeeId?: number | null }
) {
  const res = await apiFetch("/api/saveRoutineTemplate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  })
  return (await res.json()) as { success?: boolean; message?: string; id?: number }
}

/** 주간 보기 — 기존 일정 id 일괄 공개 */
export async function publishDailyPlansBulk(planIds: number[]) {
  const res = await apiFetch("/api/store/publish-daily-plans", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ planIds }),
  })
  return (await res.json()) as {
    success?: boolean
    message?: string
    published?: number
    skipped?: number
    created?: number
    failed?: number
  }
}

/** 주간 보기 — 빈 칸 생성 + (기본) 공개 */
export async function ensurePublishDailyPlanTargets(
  targets: { employeeId: number; date: string }[],
  opts: { publish?: boolean } = {}
) {
  const res = await apiFetch("/api/store/publish-daily-plans", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targets, publish: opts.publish !== false }),
  })
  return (await res.json()) as {
    success?: boolean
    message?: string
    created?: number
    published?: number
    skipped?: number
    failed?: number
  }
}

export async function dismissDailyPlanTargets(
  targets: { employeeId: number; date: string }[],
  opts: { reason: string; suppressAuto?: boolean }
) {
  const res = await apiFetch("/api/store/dismiss-daily-plans", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      targets,
      reason: opts.reason,
      suppressAuto: opts.suppressAuto !== false,
    }),
  })
  return (await res.json()) as {
    success?: boolean
    message?: string
    messageKey?: string
    deleted?: number
    cancelled?: number
    skipped?: number
    failed?: number
    skippedList?: { employeeId: number; date: string; reason: string }[]
  }
}

export async function moveDailyPlan(data: {
  fromEmployeeId: number
  fromDate: string
  toEmployeeId: number
  toDate: string
  suppressAuto?: boolean
}) {
  const res = await apiFetch("/api/store/move-daily-plan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...data, suppressAuto: data.suppressAuto !== false }),
  })
  return (await res.json()) as { success?: boolean; message?: string; messageKey?: string; planId?: number }
}

/** 시간 분석 제안 적용 — 같은 직급 템플릿의 같은 이름 항목 예상 분 변경 */
export async function applyRoutineEstimate(data: { roleScope: string; title: string; estMinutes: number }) {
  const res = await apiFetch("/api/saveRoutineTemplate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ applyEstimate: data }),
  })
  return (await res.json()) as { success?: boolean; message?: string; updated?: number; templates?: number }
}

/** 루틴 템플릿을 다른 매장(들)으로 복제 (초안, 같은 직급·구역·매장 충돌 시 건너뜀) */
export async function copyRoutineTemplate(data: { sourceId: number; targetStoreNames: string[] }) {
  const res = await apiFetch("/api/store/copy-routine-template", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  })
  return (await res.json()) as {
    success?: boolean
    message?: string
    created?: number
    skipped?: number
    createdList?: { id: number; storeName: string; name: string }[]
    skippedList?: { storeName: string; reason: string }[]
  }
}

export type DailyPlanWeekCell = {
  id: number
  date: string
  employeeId: number
  employeeName: string
  employeeStore: string
  role: string
  position: string
  store: string
  route: string[]
  status: string
  published: boolean
  shiftIn: string
  shiftOut: string
  total: number
  done: number
  cancelled?: number
  locked?: boolean
}

export async function getDailyPlanWeek(start: string) {
  const res = await apiFetchWithOffline(`/api/getDailyPlanWeek?start=${encodeURIComponent(start)}`)
  return (await res.json()) as {
    success?: boolean
    start: string
    end: string
    today: string
    list: DailyPlanWeekCell[]
    notReady?: boolean
  }
}

export type StoreActionPlanLink = {
  planId: number
  date: string
  employeeName: string
  itemStatus: string
  planStatus: string
}

export async function getStoreActionPlanLinks(ids: number[]) {
  if (ids.length === 0) return {} as Record<string, StoreActionPlanLink[]>
  const res = await apiFetchWithOffline(`/api/storeActionDailyPlan?ids=${ids.slice(0, 300).join(",")}`)
  const j = (await res.json()) as { success?: boolean; links?: Record<string, StoreActionPlanLink[]> }
  return j.links || {}
}

export async function addStoreActionToDailyPlan(data: { actionId: number; date: string; who: "owner" | "verifier" | "me" }) {
  const res = await apiFetch("/api/storeActionDailyPlan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  })
  return (await res.json()) as {
    success?: boolean
    message?: string
    messageKey?: string
    added?: boolean
    employeeName?: string
    date?: string
  }
}

export type StoreVisitCoverage = {
  store: string
  lastVisitDate: string
  lastVisitBy: string
  nextPlanDate: string
  nextPlanBy: string
  plannedSoon: boolean
}

export async function getStoreVisitCoverage(stores: string[]) {
  if (stores.length === 0) return { list: [] as StoreVisitCoverage[], windowDays: 3 }
  const q = new URLSearchParams({ mode: "coverage", stores: stores.slice(0, 100).join(",") })
  const res = await apiFetchWithOffline(`/api/dailyPlanVisits?${q}`)
  const j = (await res.json()) as { list?: StoreVisitCoverage[]; windowDays?: number }
  return { list: Array.isArray(j.list) ? j.list : [], windowDays: j.windowDays || 3 }
}

export type VisitSuggestionDto = {
  store: string
  score: number
  overdue: number
  pendingVerify: number
  dueSoon: number
  daysSinceVisit: number | null
}

export async function getVisitSuggestions(employeeId: number, date: string) {
  const q = new URLSearchParams({ mode: "suggest", employeeId: String(employeeId), date })
  const res = await apiFetchWithOffline(`/api/dailyPlanVisits?${q}`)
  const j = (await res.json()) as { list?: VisitSuggestionDto[]; hasCandidates?: boolean }
  return { list: Array.isArray(j.list) ? j.list : [], hasCandidates: !!j.hasCandidates }
}

export async function addVisitToDailyPlan(data: { store: string; date: string; employeeId?: number }) {
  const res = await apiFetch("/api/dailyPlanVisits", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  })
  return (await res.json()) as {
    success?: boolean
    message?: string
    messageKey?: string
    added?: boolean
    employeeName?: string
    date?: string
  }
}

export type DailyPlanTimeRow = {
  roleScope: string
  category: string
  title: string
  count: number
  done: number
  skipped: number
  estSum: number
  actualSum: number
  avgEst: number
  avgActual: number
  overrun: number
}

export async function getDailyPlanTimeSummary(start: string, end: string) {
  const q = new URLSearchParams({ start, end })
  const res = await apiFetchWithOffline(`/api/getDailyPlanTimeSummary?${q}`)
  return (await res.json()) as { success?: boolean; start: string; end: string; list: DailyPlanTimeRow[]; notReady?: boolean }
}

export type DailyPlanHistoryEmployee = HistoryEmployee
export type DailyPlanHistoryDetail = HistoryDetail
export type DailyPlanHistorySummary = HistorySummary

export async function getDailyPlanHistory(params: { start: string; end: string; store?: string; employeeId?: number }) {
  const q = new URLSearchParams({ start: params.start, end: params.end })
  if (params.store) q.set("store", params.store)
  if (params.employeeId) q.set("employeeId", String(params.employeeId))
  const res = await apiFetchWithOffline(`/api/store/daily-plan-history?${q}`)
  return (await res.json()) as {
    success?: boolean
    message?: string
    notReady?: boolean
    today?: string
    start?: string
    end?: string
    rangeCapped?: boolean
    needsStore?: boolean
    tooMany?: boolean
    truncated?: boolean
    attendanceAvailable?: boolean
    skippedNoWindow?: number
    storeOptions?: string[]
    storeAvgRate?: number
    summary?: DailyPlanHistorySummary
    employees?: DailyPlanHistoryEmployee[]
    detail?: DailyPlanHistoryDetail | null
  }
}

export type DailyPlanScorePerson = {
  employeeId: number
  employeeName: string
  storeName: string
  roleScope: string
  position: string
  planDays: number
  eligible: number
  done: number
  skipped: number
  notDone: number
  late: number
  suspicious: number
  doneRate: number
  score: number
  grade: string
  belowStoreAvg: boolean
  breakdown: {
    completionPts: number
    latePenalty: number
    notDonePenalty: number
    suspiciousPenalty: number
  }
}

export type DailyPlanScoreSummaryResponse = {
  success?: boolean
  message?: string
  start: string
  end: string
  today: string
  people: DailyPlanScorePerson[]
  storeAvgDoneRate: Record<string, number>
  kpi: {
    people: number
    assigned: number
    doneRate: number
    late: number
    notDone: number
    suspicious: number
    avgScore: number
    estMinutes: number
    actualMinutes: number
  } | null
}

export async function getDailyPlanScoreSummary(start: string, end: string) {
  const q = new URLSearchParams({ start, end })
  const res = await apiFetchWithOffline(`/api/getDailyPlanScoreSummary?${q}`)
  return (await res.json()) as DailyPlanScoreSummaryResponse
}
