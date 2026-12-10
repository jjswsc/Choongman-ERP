/** 일일 일정표 — 템플릿 선택·항목 생성·요약 (순수 함수, DB 없음) */

import { dailyPlanItemTitle, koThText } from "@/lib/daily-plan-i18n"
import { employeeReceivesStoreActionAudience } from "@/lib/store-action-audience"
import { storeActionAppearsOnPlanDate } from "@/lib/store-action-items"

export const DAILY_PLAN_ROLES = ["supervisor", "manager", "staff"] as const
export type DailyPlanRole = (typeof DAILY_PLAN_ROLES)[number]

export const DAILY_PLAN_POSITIONS = ["all", "service", "kitchen", "office"] as const

export const ROUTINE_TEMPLATE_STATUSES = ["draft", "pilot", "active", "archived"] as const
export type RoutineTemplateStatus = (typeof ROUTINE_TEMPLATE_STATUSES)[number]

export const DAILY_PLAN_ITEM_SOURCES = ["routine", "hq_task", "action", "carry", "visit"] as const
export type DailyPlanItemSource = (typeof DAILY_PLAN_ITEM_SOURCES)[number]

/** DB status 문자열 — delegated / awaiting_verify 는 위임 흐름용, cancelled 는 매니저 취소 */
export const DAILY_PLAN_ITEM_STATUSES = ["todo", "doing", "done", "skipped", "delegated", "awaiting_verify", "cancelled"] as const
export type DailyPlanItemStatus = (typeof DAILY_PLAN_ITEM_STATUSES)[number]

/** 일정 취소 사유 코드. skip_reason·cancel_reason 에 그대로 저장 */
export const DAILY_PLAN_CANCEL_REASONS = ["wrong_person", "wrong_store", "duplicate", "not_needed"] as const
export type DailyPlanCancelReason = (typeof DAILY_PLAN_CANCEL_REASONS)[number]

export function isDailyPlanCancelReason(value: string): value is DailyPlanCancelReason {
  return (DAILY_PLAN_CANCEL_REASONS as readonly string[]).includes(value)
}

export type DailyPlanDismissItem = {
  status: string
  source: string
  startedAt?: string | null
  delegatedToEmployeeId?: number | null
  delegatedFromItemId?: number | null
}

/** 하루 일정 전체를 지우거나 취소하지 못하게 막는 항목 */
export function dailyPlanItemBlocksDismiss(item: DailyPlanDismissItem): boolean {
  if (item.status === "cancelled") return false
  if (item.status !== "todo") return true
  if (item.startedAt) return true
  if (item.delegatedToEmployeeId) return true
  if (item.delegatedFromItemId) return true
  return false
}

/** 하루 일정 삭제/취소 불가 이유. null 이면 진행 가능 */
export function dailyPlanDismissBlock(
  planStatus: string,
  items: DailyPlanDismissItem[]
): "closed" | "cancelled" | "in_progress" | null {
  if (planStatus === "closed") return "closed"
  if (planStatus === "cancelled") return "cancelled"
  if (items.some(dailyPlanItemBlocksDismiss)) return "in_progress"
  return null
}

/** 항목 하나 취소. 방문(체크인 연동)과 위임·착수 항목은 제외 */
export function canCancelDailyPlanItem(item: DailyPlanDismissItem): boolean {
  if (item.source === "visit") return false
  if (item.status !== "todo") return false
  if (item.startedAt) return false
  if (item.delegatedToEmployeeId) return false
  if (item.delegatedFromItemId) return false
  return true
}

/** 진행률·완료 건수에 넣는 상태 (위임만 한 delegated 는 미완료 — 피위임자 실제 완료 후 awaiting_verify) */
export function isDailyPlanProgressDone(status: string): boolean {
  return status === "done" || status === "awaiting_verify"
}

/**
 * 일정표 마감 후에도 상태 변경을 허용하는 액션.
 * 위임받은 사본(delegated_from)만 — 직원이 「เสร็จ」를 눌러야 매니저 화면에 ยืนยันเสร็จ가 뜬다.
 * 마감 후 사진·메모만 되고 완료가 막히면 원본이 มอบหมายแล้ว에 영원히 남는 사고가 난다.
 */
export function canMutateDelegatedCopyWhenPlanClosed(opts: {
  action: string
  delegatedFromItemId?: number | null
}): boolean {
  if (!(Number(opts.delegatedFromItemId) > 0)) return false
  return opts.action === "start" || opts.action === "done" || opts.action === "skip" || opts.action === "reopen"
}

/** UI: 마감돼도 위임받은 미완료 사본은 เสร็จ/못 함/시작 버튼을 보여 준다 */
export function canEditDailyPlanItemStatus(opts: {
  readOnly?: boolean
  planClosed: boolean
  status: string
  delegatedFromItemId?: number | null
}): boolean {
  if (opts.readOnly) return false
  if (!opts.planClosed) return true
  if (!(Number(opts.delegatedFromItemId) > 0)) return false
  return opts.status === "todo" || opts.status === "doing" || opts.status === "done" || opts.status === "skipped"
}

/** 사진 URL 합치기 (뒤쪽 우선, 최대 max개) */
export function mergeDailyPlanPhotoUrls(a: string[] | null | undefined, b: string[] | null | undefined, max = 6): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const u of [...(a || []), ...(b || [])]) {
    const s = String(u || "").trim()
    if (!s || seen.has(s)) continue
    seen.add(s)
    out.push(s)
  }
  return out.slice(-max)
}

/** 잘못 올린 사진 URL 한 장 제거 */
export function removeDailyPlanPhotoUrl(urls: string[] | null | undefined, photoUrl: string): string[] {
  const target = String(photoUrl || "").trim()
  const list = (urls || []).map((u) => String(u || "").trim()).filter(Boolean)
  if (!target) return list
  return list.filter((u) => u !== target)
}

/** store-action-photos public URL → Storage object path (쿼리 제거) */
export function storeActionPhotoObjectPathFromPublicUrl(url: string): string | null {
  const raw = String(url || "").trim().split("?")[0]
  const m = raw.match(/\/object\/public\/store-action-photos\/(.+)$/i)
  if (!m?.[1]) return null
  try {
    return decodeURIComponent(m[1])
  } catch {
    return m[1]
  }
}

export const DAILY_PLAN_LINK_TYPES = [
  "none",
  "store_check",
  "store_visit",
  "store_actions",
  "schedule",
  "stock_take",
] as const

export const DAILY_PLAN_CATEGORIES = ["인원", "시설", "교육", "재고·발주", "청결", "당일 과제", "고객", "기타"] as const

/** 하루 기준 근무 분(7시간) — 일정표 총 예상 시간 비교용 */
export const DAILY_PLAN_WORKDAY_MINUTES = 420

export type RoutineTemplateItem = {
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
  /**
   * 0/없음 = 템플릿 적용 대상 전원.
   * 있으면 그 직원 일정에만 포함. 템플릿 직급과 달라도(매니저 템플릿 → 직원) 생성 시 그 사람 표로 옮긴다.
   */
  employeeId: number
}

export type RoutineTemplateItemDiffKind = "personal_only" | "shared_only" | "both_same" | "both_changed"

export type RoutineTemplateItemDiff = {
  title: string
  kind: RoutineTemplateItemDiffKind
  personalEst?: number
  sharedEst?: number
  personalWeekdays?: string
  sharedWeekdays?: string
}

export type RoutineTemplate = {
  id: number
  name: string
  roleScope: string
  position: string
  storeName: string
  /** 0/없음 = 직급·매장 공통. 있으면 해당 직원 전용(역할 템플릿보다 우선) */
  employeeId: number
  status: string
  version: number
  note: string
  /** 매장 간 이동 분 */
  travelMinutes: number
  updatedBy: string
  updatedAt: string
  items: RoutineTemplateItem[]
}

export type PlanItemDraft = {
  source: DailyPlanItemSource
  refId: string
  storeName: string
  timeSlot: string
  block: string
  category: string
  title: string
  description: string
  estMinutes: number
  linkType: string
  photoRequired: boolean
  sortOrder: number
}

export type OpenActionLite = {
  id: number
  store: string
  title: string
  status: string
  dueDate: string
  /** day | week | month_30 | month_cal — 없으면 week로 취급 */
  horizon?: string
  ownerName: string
  ownerUserId: string
  verifierName: string
  verifierUserId: string
  targetStore?: string
  targetRole?: string
  targetPermissionGroup?: string
  targetRecipients?: string
}

export type CarryLite = {
  id: number
  source: string
  refId: string
  storeName: string
  title: string
  category: string
  description: string
  estMinutes: number
  linkType: string
}

export type HqTaskInput = {
  title: string
  storeName?: string
  estMinutes?: number
  category?: string
  timeSlot?: string
  description?: string
}

function norm(s: string | null | undefined): string {
  return String(s || "").trim().toLowerCase()
}

export function addDaysYmdUtc(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number)
  const t = Date.UTC(y, (m || 1) - 1, d || 1) + days * 86400000
  return new Date(t).toISOString().slice(0, 10)
}

/** ISO 요일 1=월 … 7=일 */
export function isoWeekdayOfYmd(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number)
  const wd = new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay()
  return wd === 0 ? 7 : wd
}

export function weekdayMatches(weekdays: string, isoWeekday: number): boolean {
  const w = String(weekdays || "").trim()
  if (!w) return true
  return w.includes(String(isoWeekday))
}

/**
 * 매니저 Daily Job 구역 — employees.job(Service/Kitchen)만 반영.
 * job 미설정·기타 직무면 `all`(공통 템플릿만, 기존과 동일).
 */
export function managerDailyPlanPosition(job: string | null | undefined): string {
  const raw = String(job || "").trim()
  if (!raw) return "all"
  const m = raw.toLowerCase()
  if (
    m.includes("kitchen") ||
    m.includes("주방") ||
    m.includes("ครัว") ||
    m.includes("キッチン")
  ) {
    return "kitchen"
  }
  if (
    m.includes("service") ||
    m.includes("서비스") ||
    m.includes("บริการ") ||
    m.includes("サービス")
  ) {
    return "service"
  }
  return "all"
}

/** 직원 목록 필터용 근무구역. job이 Service/Kitchen이면 그 구역, Office는 별도, 그 외·Officer는 all */
export function dailyPlanDeptFromJob(job: string | null | undefined): "service" | "kitchen" | "office" | "all" {
  const pos = managerDailyPlanPosition(job)
  if (pos === "service" || pos === "kitchen") return pos
  const m = String(job || "").trim().toLowerCase()
  if (!m) return "all"
  if (/(^|[^a-z])office([^a-z]|$)|오피스|สำนักงาน|ออฟฟิศ|オフィス/.test(m)) return "office"
  return "all"
}

/** job이 비어 있으면 일정표 position(service/kitchen/office)을 쓴다 */
export function dailyPlanDeptKey(
  job: string | null | undefined,
  position?: string | null
): "service" | "kitchen" | "office" | "all" {
  const fromJob = dailyPlanDeptFromJob(job)
  if (fromJob !== "all") return fromJob
  const p = String(position || "").trim().toLowerCase()
  if (p === "service" || p === "kitchen" || p === "office") return p
  return "all"
}

function templateEmployeeId(t: Pick<RoutineTemplate, "employeeId">): number {
  const n = Number(t.employeeId || 0)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** 직급·포지션·매장·(선택)개인에 가장 구체적으로 맞는 파일럿/운영 템플릿 */
export function pickRoutineTemplate(
  templates: RoutineTemplate[],
  params: { role: DailyPlanRole; position: string; store: string; employeeId?: number }
): RoutineTemplate | null {
  const pos = norm(params.position) || "all"
  const store = norm(params.store)
  const empId = Number(params.employeeId || 0)
  let best: { t: RoutineTemplate; score: number } | null = null
  for (const t of templates) {
    if (t.status !== "pilot" && t.status !== "active") continue
    if (norm(t.roleScope) !== params.role) continue
    const tid = templateEmployeeId(t)
    if (tid > 0 && (!(empId > 0) || tid !== empId)) continue
    const tStore = norm(t.storeName)
    if (tStore && tStore !== store) continue
    const tPos = norm(t.position) || "all"
    // position=all 요청은 공통(all) 템플릿만. 구역 전용은 pickRoutineTemplatesForPlan에서 별도 병합.
    // position=service|kitchen|office 는 동일 구역 또는 all 폴백.
    if (pos === "all") {
      if (tPos !== "all") continue
    } else if (tPos !== "all" && tPos !== pos) {
      continue
    }
    const score =
      (tid > 0 ? 8 : 0) + (tStore ? 4 : 0) + (tPos !== "all" ? 2 : 0) + (t.status === "active" ? 1 : 0)
    if (!best || score > best.score || (score === best.score && t.id > best.t.id)) best = { t, score }
  }
  return best?.t ?? null
}

function pickFromPool(
  pool: RoutineTemplate[],
  params: { role: DailyPlanRole; position: string; store: string; employeeId?: number }
): RoutineTemplate[] {
  const pos = norm(params.position) || "all"
  if (pos === "service" || pos === "kitchen") {
    const area = pickRoutineTemplate(pool, { ...params, position: pos })
    const shared = pickRoutineTemplate(pool, { ...params, position: "all" })
    const out: RoutineTemplate[] = []
    if (area) out.push(area)
    if (shared && shared.id !== area?.id) out.push(shared)
    return out
  }
  const one = pickRoutineTemplate(pool, params)
  return one ? [one] : []
}

/**
 * 일정표에 쓸 템플릿 목록.
 * 해당 직원 전용 템플릿이 있으면 그것만 사용. 없으면 직급·매장 공통.
 * 매니저 service/kitchen → 구역 전용 + 공통(all)을 함께 (중복 id 제거).
 * all/office → 단일 템플릿.
 */
export function pickRoutineTemplatesForPlan(
  templates: RoutineTemplate[],
  params: { role: DailyPlanRole; position: string; store: string; employeeId?: number }
): RoutineTemplate[] {
  const empId = Number(params.employeeId || 0)
  if (empId > 0) {
    const personal = templates.filter((t) => templateEmployeeId(t) === empId)
    const fromPersonal = pickFromPool(personal, params)
    if (fromPersonal.length > 0) return fromPersonal
  }
  const shared = templates.filter((t) => templateEmployeeId(t) === 0)
  return pickFromPool(shared, params)
}

/** 구역+공통 템플릿 아이템 병합. primary(첫 번째) id·메타 유지, title 중복 제거 */
export function mergeRoutineTemplatesForPlan(templates: RoutineTemplate[]): RoutineTemplate | null {
  if (templates.length === 0) return null
  if (templates.length === 1) return templates[0]
  const primary = templates[0]
  const seen = new Set<string>()
  const items: RoutineTemplateItem[] = []
  let sortBase = 0
  for (const t of templates) {
    const sorted = [...t.items].sort((a, b) => a.sortOrder - b.sortOrder)
    for (const it of sorted) {
      const key = norm(it.title)
      if (!key || seen.has(key)) continue
      seen.add(key)
      items.push({ ...it, sortOrder: sortBase + (Number(it.sortOrder) || 0) })
    }
    sortBase += 1000
  }
  return { ...primary, items }
}

function itemEmployeeId(i: Pick<RoutineTemplateItem, "employeeId">): number {
  const n = Number(i.employeeId || 0)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** 일정표 생성 시 항목이 이 직원에게 포함되는지 */
export function routineItemAppliesToEmployee(
  item: Pick<RoutineTemplateItem, "employeeId">,
  employeeId: number
): boolean {
  const tid = itemEmployeeId(item)
  return tid <= 0 || tid === Number(employeeId || 0)
}

/**
 * 다른 템플릿에서 이 직원에게만 지정된 항목.
 * 매니저 체크리스트 한 줄을 매장 직원에게 맡기면, 그 직원 일정 생성 때 여기로 모인다.
 * 이미 이 사람 표에 고른 템플릿은 excludeTemplateIds 로 빼서 중복을 막는다.
 */
export function collectAssignedRoutineItems(
  templates: RoutineTemplate[],
  params: { employeeId: number; store: string; excludeTemplateIds?: number[] }
): RoutineTemplateItem[] {
  const empId = Number(params.employeeId || 0)
  if (!(empId > 0)) return []
  const store = norm(params.store)
  const exclude = new Set(params.excludeTemplateIds || [])
  const out: RoutineTemplateItem[] = []
  const seen = new Set<string>()
  for (const t of templates) {
    if (t.status !== "pilot" && t.status !== "active") continue
    if (exclude.has(t.id)) continue
    const tStore = norm(t.storeName)
    if (tStore && tStore !== store) continue
    for (const it of t.items) {
      if (itemEmployeeId(it) !== empId) continue
      const title = String(it.title || "").trim()
      if (!title) continue
      const key = `${norm(title)}|${String(it.weekdays || "")}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push(it)
    }
  }
  return out
}

/** 지정 항목을 일정 템플릿 뒤에 붙인다. 기본 템플릿이 없어도 지정 항목만으로 표를 만들 수 있다. */
export function withAssignedRoutineItems(
  base: RoutineTemplate | null,
  extras: RoutineTemplateItem[],
  role: DailyPlanRole
): RoutineTemplate | null {
  if (extras.length === 0) return base
  const items = extras.map((it, i) => ({ ...it, sortOrder: 100000 + i * 10 }))
  if (!base) {
    return {
      id: 0,
      name: "",
      roleScope: role,
      position: "all",
      storeName: "",
      employeeId: 0,
      status: "active",
      version: 0,
      note: "",
      travelMinutes: 0,
      updatedBy: "",
      updatedAt: "",
      items,
    }
  }
  return { ...base, items: [...base.items, ...items] }
}

/**
 * 개인 전용 템플릿 vs 직급·매장 공통(병합) 항목 비교 — UI 미리보기용.
 * title(정규화) 기준.
 */
export function diffPersonalAgainstSharedTemplate(
  personal: RoutineTemplate | null | undefined,
  shared: RoutineTemplate | null | undefined
): RoutineTemplateItemDiff[] {
  const pMap = new Map<string, RoutineTemplateItem>()
  const sMap = new Map<string, RoutineTemplateItem>()
  for (const it of personal?.items || []) {
    const k = norm(it.title)
    if (k) pMap.set(k, it)
  }
  for (const it of shared?.items || []) {
    const k = norm(it.title)
    if (k) sMap.set(k, it)
  }
  const keys = [...new Set([...pMap.keys(), ...sMap.keys()])].sort()
  return keys.map((k) => {
    const p = pMap.get(k)
    const s = sMap.get(k)
    const title = p?.title || s?.title || k
    if (p && !s) {
      return { title, kind: "personal_only" as const, personalEst: p.estMinutes, personalWeekdays: p.weekdays }
    }
    if (!p && s) {
      return { title, kind: "shared_only" as const, sharedEst: s.estMinutes, sharedWeekdays: s.weekdays }
    }
    const same =
      Number(p!.estMinutes) === Number(s!.estMinutes) &&
      String(p!.weekdays || "") === String(s!.weekdays || "") &&
      !!p!.perStore === !!s!.perStore &&
      String(p!.timeSlot || "") === String(s!.timeSlot || "")
    return {
      title,
      kind: same ? ("both_same" as const) : ("both_changed" as const),
      personalEst: p!.estMinutes,
      sharedEst: s!.estMinutes,
      personalWeekdays: p!.weekdays,
      sharedWeekdays: s!.weekdays,
    }
  })
}

function matchesPerson(
  userId: string,
  name: string,
  employee: { id: number; name: string; nick?: string }
): boolean {
  if (userId && String(employee.id) === String(userId).trim()) return true
  const n = norm(name)
  if (!n) return false
  return n === norm(employee.name) || (!!employee.nick && n === norm(employee.nick))
}

/** 일정표에 넣을 개선 과제 — 담당·일정대상(매장/직책/개인), SV는 재확인 대기·담당 매장 기한초과.
 * 주간·월간은 미완료인 동안 매일, 당일은 기한≤내일만. */
export function selectActionsForPlan(params: {
  actions: OpenActionLite[]
  role: DailyPlanRole
  employee: { id: number; name: string; nick?: string; store?: string; job?: string; role?: string }
  dateYmd: string
  routeStores: string[]
}): { action: OpenActionLite; kind: "owner" | "verify" }[] {
  const route = new Set(params.routeStores.map(norm))
  const out: { action: OpenActionLite; kind: "owner" | "verify" }[] = []
  const seen = new Set<number>()
  for (const a of params.actions) {
    if (seen.has(a.id)) continue
    const isOwner = matchesPerson(a.ownerUserId, a.ownerName, params.employee)
    const inAudience =
      !isOwner &&
      employeeReceivesStoreActionAudience(
        {
          store: String(params.employee.store || ""),
          name: params.employee.name,
          job: params.employee.job,
          role: params.employee.role,
        },
        a
      )
    const ownerDue =
      (isOwner || inAudience) &&
      (a.status === "open" || a.status === "in_progress") &&
      storeActionAppearsOnPlanDate({
        horizon: a.horizon,
        dueDate: a.dueDate,
        dateYmd: params.dateYmd,
      })
    if (ownerDue) {
      out.push({ action: a, kind: "owner" })
      seen.add(a.id)
      continue
    }
    if (params.role === "supervisor") {
      const isVerifier = matchesPerson(a.verifierUserId, a.verifierName, params.employee)
      const inRoute = route.has(norm(a.store))
      const pendingVerify = a.status === "pending_verify" && (isVerifier || inRoute)
      const overdueInRoute = inRoute && !!a.dueDate && a.dueDate < params.dateYmd
      if (pendingVerify || overdueInRoute) {
        out.push({ action: a, kind: "verify" })
        seen.add(a.id)
      }
    }
  }
  return out
}

function draftKey(d: Pick<PlanItemDraft, "source" | "storeName" | "title" | "refId">): string {
  return `${d.source}|${norm(d.storeName)}|${d.refId || norm(d.title)}`
}

export function planItemDraftKey(d: Pick<PlanItemDraft, "source" | "storeName" | "title" | "refId">): string {
  return draftKey(d)
}

/**
 * 일정표 항목 생성.
 * 순서: 템플릿 머리(매장 항목 이전) → 당일 과제(본사·이월·매장 무관 과제) → 매장별(방문 + 매장 항목 + 매장 과제) → 템플릿 꼬리
 */
export function buildDailyPlanItems(params: {
  template: RoutineTemplate | null
  role: DailyPlanRole
  dateYmd: string
  homeStore: string
  routeStores: string[]
  employee: { id: number; name: string; nick?: string; store?: string; job?: string; role?: string }
  actions: OpenActionLite[]
  carry: CarryLite[]
  hqTasks: HqTaskInput[]
}): PlanItemDraft[] {
  const isoWd = isoWeekdayOfYmd(params.dateYmd)
  const tplItems = (params.template?.items || [])
    .filter(
      (i) =>
        weekdayMatches(i.weekdays, isoWd) &&
        String(i.title || "").trim() &&
        routineItemAppliesToEmployee(i, params.employee.id)
    )
    .sort((a, b) => a.sortOrder - b.sortOrder)
  const firstPerStore = tplItems.find((i) => i.perStore)
  const head = tplItems.filter((i) => !i.perStore && (!firstPerStore || i.sortOrder < firstPerStore.sortOrder))
  const tail = tplItems.filter((i) => !i.perStore && firstPerStore && i.sortOrder > firstPerStore.sortOrder)
  const perStoreItems = tplItems.filter((i) => i.perStore)

  const stores =
    params.role === "supervisor" && params.routeStores.length > 0
      ? params.routeStores
      : params.homeStore
        ? [params.homeStore]
        : []
  const storeSet = new Set(stores.map(norm))

  const fromTemplate = (i: RoutineTemplateItem, storeName: string): PlanItemDraft => ({
    source: "routine",
    refId: "",
    storeName,
    timeSlot: i.timeSlot || "",
    block: i.block || "",
    category: i.category || "기타",
    title: i.title,
    description: i.description || "",
    estMinutes: Math.max(0, Math.round(Number(i.estMinutes) || 0)),
    linkType: i.linkType || "none",
    photoRequired: !!i.photoRequired,
    sortOrder: 0,
  })

  const actionDrafts = selectActionsForPlan({
    actions: params.actions,
    role: params.role,
    employee: params.employee,
    dateYmd: params.dateYmd,
    routeStores: params.routeStores,
  }).map(
    ({ action, kind }): PlanItemDraft => ({
      source: "action",
      refId: String(action.id),
      storeName: action.store,
      timeSlot: "",
      block: "",
      category: "당일 과제",
      title: `${kind === "verify" ? "[재확인]" : "[개선]"} ${action.title}`,
      description: action.dueDate ? `due ${action.dueDate}` : "",
      estMinutes: kind === "verify" ? 10 : 20,
      linkType: "store_actions",
      photoRequired: false,
      sortOrder: 0,
    })
  )

  const hqDrafts = params.hqTasks
    .filter((h) => String(h.title || "").trim())
    .map(
      (h): PlanItemDraft => ({
        source: "hq_task",
        refId: "",
        storeName: String(h.storeName || "").trim(),
        timeSlot: String(h.timeSlot || "").trim(),
        block: "",
        category: h.category || "당일 과제",
        title: String(h.title).trim(),
        description: String(h.description || "").trim(),
        estMinutes: Math.max(0, Math.round(Number(h.estMinutes) || 30)),
        linkType: "none",
        photoRequired: false,
        sortOrder: 0,
      })
    )

  const carryDrafts = params.carry.map(
    (c): PlanItemDraft => ({
      source: "carry",
      refId: String(c.id),
      storeName: c.storeName,
      timeSlot: "",
      block: "",
      category: c.category || "당일 과제",
      title: c.title,
      description: c.description || "",
      estMinutes: Math.max(0, Math.round(Number(c.estMinutes) || 0)),
      linkType: c.linkType || "none",
      photoRequired: false,
      sortOrder: 0,
    })
  )

  const generalTasks = [...hqDrafts, ...carryDrafts, ...actionDrafts].filter(
    (d) => !d.storeName || !storeSet.has(norm(d.storeName)) || stores.length <= 1
  )
  const storeTasks = (store: string) =>
    stores.length <= 1
      ? []
      : [...hqDrafts, ...carryDrafts, ...actionDrafts].filter((d) => norm(d.storeName) === norm(store))

  const ordered: PlanItemDraft[] = []
  for (const i of head) ordered.push(fromTemplate(i, params.homeStore))
  ordered.push(...generalTasks)
  for (const store of stores) {
    if (params.role === "supervisor" && params.routeStores.length > 0) {
      ordered.push({
        source: "visit",
        refId: "",
        storeName: store,
        timeSlot: "",
        block: "",
        category: "당일 과제",
        title: store,
        description: "",
        estMinutes: 0,
        linkType: "store_visit",
        photoRequired: false,
        sortOrder: 0,
      })
    }
    for (const i of perStoreItems) ordered.push(fromTemplate(i, store))
    ordered.push(...storeTasks(store))
  }
  for (const i of tail) ordered.push(fromTemplate(i, params.homeStore))

  const seen = new Set<string>()
  const out: PlanItemDraft[] = []
  for (const d of ordered) {
    const k = draftKey(d)
    if (seen.has(k)) continue
    seen.add(k)
    out.push({ ...d, sortOrder: (out.length + 1) * 10 })
  }
  return out
}

export type PlanItemLite = {
  source: string
  status: string
  title: string
  storeName: string
  estMinutes: number
  actualMinutes: number | null
  skipReason: string
}

export type PlanSummary = {
  total: number
  done: number
  skipped: number
  /** 매니저 취소. 완료율 분모와 못 함 비율에서 제외 */
  cancelled: number
  open: number
  estTotal: number
  actualTotal: number
  doneRate: number
}

/** 방문(체류) 항목은 시간 합계에서 제외. awaiting_verify·done 만 진행률 완료 (delegated=피위임자 대기). cancelled 는 분모에서 제외 */
export function summarizePlanItems(items: PlanItemLite[]): PlanSummary {
  const work = items.filter((i) => i.source !== "visit")
  const cancelled = work.filter((i) => i.status === "cancelled")
  const active = work.filter((i) => i.status !== "cancelled")
  const done = active.filter((i) => isDailyPlanProgressDone(i.status))
  const skipped = active.filter((i) => i.status === "skipped")
  const estTotal = active.reduce((s, i) => s + (Number(i.estMinutes) || 0), 0)
  const actualTotal = active
    .filter((i) => i.status === "done" || i.status === "awaiting_verify")
    .reduce((s, i) => s + (Number(i.actualMinutes ?? i.estMinutes) || 0), 0)
  return {
    total: active.length,
    done: done.length,
    skipped: skipped.length,
    cancelled: cancelled.length,
    open: active.length - done.length - skipped.length,
    estTotal,
    actualTotal,
    doneRate: active.length > 0 ? Math.round((done.length / active.length) * 100) : 0,
  }
}

/** 시작~완료 분. 시작 기록이 없으면 예상 분 */
export function computeActualMinutes(startedAt: string | null | undefined, finishedAtMs: number, est: number): number {
  const s = startedAt ? new Date(startedAt).getTime() : NaN
  if (!Number.isFinite(s) || finishedAtMs < s) return Math.max(0, Math.round(est || 0))
  return Math.max(1, Math.round((finishedAtMs - s) / 60000))
}

/** 업무일지 요약 문구 */
export function buildDailyPlanWorkLogContent(params: {
  dateYmd: string
  items: PlanItemLite[]
  auto?: boolean
}): string {
  const s = summarizePlanItems(params.items)
  const lines = [
    `[일일 일정표 · ตารางงาน ${params.dateYmd}] 완료 · เสร็จ ${s.done}/${s.total} (${s.doneRate}%)${params.auto ? " · 자동 마감 · ปิดอัตโนมัติ" : ""}`,
    `예상 · ประมาณ ${s.estTotal}분(นาที) / 실제 · จริง ${s.actualTotal}분(นาที)`,
  ]
  if (s.cancelled > 0) lines.push(`취소 · ยกเลิก ${s.cancelled}`)
  const pending = params.items.filter(
    (i) => i.source !== "visit" && i.status !== "cancelled" && !isDailyPlanProgressDone(i.status)
  )
  if (pending.length > 0) {
    lines.push("미완료 · ยังไม่เสร็จ:")
    for (const i of pending.slice(0, 20)) {
      const where = i.storeName ? `${i.storeName} · ` : ""
      const why = i.status === "skipped" && i.skipReason ? ` (사유 · เหตุผล: ${i.skipReason})` : ""
      const wait = i.status === "delegated" ? " (위임 대기 · รอผู้รับมอบหมาย)" : ""
      lines.push(`- ${where}${dailyPlanItemTitle(i.title, koThText)}${why}${wait}`)
    }
  }
  const toVerify = params.items.filter((i) => i.source !== "visit" && i.status === "awaiting_verify")
  if (toVerify.length > 0) {
    lines.push("확인 대기 · รอตรวจยืนยัน:")
    for (const i of toVerify.slice(0, 20)) {
      const where = i.storeName ? `${i.storeName} · ` : ""
      lines.push(`- ${where}${dailyPlanItemTitle(i.title, koThText)}`)
    }
  }
  return lines.join("\n")
}

/** 다음 날로 넘길 항목 — 본사 과제·이월 과제 중 미완료(건너뜀 제외) */
export function selectCarryItems<T extends { source: string; status: string }>(items: T[]): T[] {
  return items.filter(
    (i) => (i.source === "hq_task" || i.source === "carry") && (i.status === "todo" || i.status === "doing")
  )
}

/**
 * 마감 취소 시 내일 표에서 지울 수 있는 이월 항목.
 * 손대지 않은(todo) carry만 — 이미 시작·완료한 건 남긴다.
 */
export function selectRemovableCarriedForwardItems<
  T extends { id: number; source: string; status: string; refId?: string; ref_id?: string },
>(tomorrowItems: T[], sourceItemIds: Array<number | string>): T[] {
  const keys = new Set(sourceItemIds.map((id) => String(id)))
  return tomorrowItems.filter((i) => {
    if (i.source !== "carry" || i.status !== "todo") return false
    const ref = String(i.refId ?? i.ref_id ?? "").trim()
    return !!ref && keys.has(ref)
  })
}
