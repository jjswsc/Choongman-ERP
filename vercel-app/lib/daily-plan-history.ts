/**
 * 직급별 일정표 이력·의심 완료 판정 (순수 함수, DB 없음).
 *
 * 기준은 방콕 달력. 완료 시각(started_at/finished_at)과 출근 로그는 timestamptz(UTC ISO)로 본다.
 * 근무 밖(OUTSIDE_SHIFT)은 그날 출근~퇴근이 있으면 그 구간을 쓰고, 없으면 일정표 shift_in/out.
 * 둘 다 없으면 그 완료 건은 OUTSIDE_SHIFT를 매기지 않는다.
 */
import { addBangkokCalendarDays } from "@/lib/bangkok-time"
import { isDailyPlanProgressDone } from "@/lib/daily-plan-generate"
import {
  DAILY_PLAN_LATE_GRACE_MINUTES,
  computePlanTimeline,
  hmToMin,
  lateMinutes,
  minToHm,
  timelineNowMin,
  type TimelineSlot,
} from "@/lib/daily-plan-timeline"

/** 조회 기간 상한 (시작·끝 포함) */
export const DAILY_PLAN_HISTORY_MAX_DAYS = 92
/** 매장 미선택이고 일정표가 이 건수를 넘으면 항목을 읽지 않고 매장 선택을 요구 */
export const DAILY_PLAN_HISTORY_NEEDS_STORE_PLANS = 2500
/** 매장을 골라도 이 건수를 넘으면 기간을 줄이라고 반환 */
export const DAILY_PLAN_HISTORY_MAX_PLANS = 8000

/** 완료 소요 < 예상의 이 비율 */
export const DAILY_PLAN_TOO_FAST_RATIO = 0.2
/** 같은 사람 완료가 이 시간 안에 이 건수 이상 */
export const DAILY_PLAN_BULK_MIN_COUNT = 3
export const DAILY_PLAN_BULK_WINDOW_MS = 60_000
/** 실제 > 예상 × 이 배수 (완료 버튼을 늦게 누른 것으로 봄) */
export const DAILY_PLAN_LEFT_OPEN_RATIO = 3
/** 출근/퇴근·근무 시각 앞뒤로 이 분까지는 근무 안으로 봄 */
export const DAILY_PLAN_OUTSIDE_SHIFT_GRACE_MINUTES = 15
/** 퇴근 없이 출근만 있으면 출근 시각부터 이 시간까지를 근무로 봄 */
export const DAILY_PLAN_OPEN_ATTENDANCE_CAP_MINUTES = 18 * 60

export const DAILY_PLAN_SUSPICION_FLAGS = ["TOO_FAST", "BULK", "OUTSIDE_SHIFT", "LEFT_OPEN"] as const
export type DailyPlanSuspicionFlag = (typeof DAILY_PLAN_SUSPICION_FLAGS)[number]

export type DailyPlanFlagCounts = Record<DailyPlanSuspicionFlag, number>

export function emptyFlagCounts(): DailyPlanFlagCounts {
  return { TOO_FAST: 0, BULK: 0, OUTSIDE_SHIFT: 0, LEFT_OPEN: 0 }
}

export type HistoryItemInput = {
  id: number
  source: string
  status: string
  title: string
  estMinutes: number
  actualMinutes: number | null
  startedAt: string | null
  finishedAt: string | null
  timeSlot: string
  sortOrder: number
  delegatedToEmployeeId: number | null
  storeName: string
}

export type HistoryPlanInput = {
  id: number
  planDate: string
  employeeId: number
  employeeName: string
  employeeStore: string
  roleScope: string
  position: string
  storeName: string
  routeStores: string[]
  shiftIn: string
  shiftOut: string
  status: string
  travelMinutes: number
  items: HistoryItemInput[]
}

export type AttendancePunch = {
  employeeId: number
  atMs: number
  kind: "in" | "out"
}

export type AttendanceSession = {
  employeeId: number
  startMs: number
  endMs: number
  /** 퇴근 없이 출근만 있어 상한으로 닫은 구간 */
  openEnded: boolean
}

export type HeatStatus = "green" | "yellow" | "red" | "grey"

export type HistoryDay = {
  date: string
  status: HeatStatus
  assigned: number
  completed: number
  late: number
  missed: number
  suspicious: number
}

export type HistoryTask = {
  id: number
  planId: number
  date: string
  title: string
  source: string
  status: string
  storeName: string
  estMinutes: number
  actualMinutes: number | null
  plannedStart: string
  plannedNextDay: boolean
  completedAt: string | null
  flags: DailyPlanSuspicionFlag[]
}

export type HistoryEmployee = {
  employeeId: number
  name: string
  roleScope: string
  position: string
  storeName: string
  employeeStore: string
  routeStores: string[]
  assigned: number
  completed: number
  completionRate: number
  late: number
  missed: number
  suspicious: number
  flagCounts: DailyPlanFlagCounts
  daysWorked: number
  missStreak: number
  actualMinutes: number
  estMinutes: number
  belowAverage: boolean
}

export type HistorySummary = {
  assigned: number
  completed: number
  completionRate: number
  late: number
  missed: number
  suspicious: number
  actualMinutes: number
  estMinutes: number
}

export type HistoryDetail = {
  employeeId: number
  days: HistoryDay[]
  tasks: HistoryTask[]
}

export type HistoryBuild = {
  employees: HistoryEmployee[]
  summary: HistorySummary
  storeAvgRate: number
  skippedNoWindow: number
  detail: HistoryDetail | null
}

const YMD = /^\d{4}-\d{2}-\d{2}$/

export function clampHistoryRange(
  startRaw: string,
  endRaw: string,
  today: string
): { start: string; end: string; capped: boolean } {
  const ok = (s: string) => YMD.test(s)
  let end = ok(endRaw) ? endRaw : today
  if (end > today) end = today
  const monthStart = `${today.slice(0, 8)}01`
  let start = ok(startRaw) ? startRaw : monthStart
  if (start > end) start = end
  const earliest = addBangkokCalendarDays(end, -(DAILY_PLAN_HISTORY_MAX_DAYS - 1))
  let capped = false
  if (start < earliest) {
    start = earliest
    capped = true
  }
  return { start, end, capped }
}

export function eachYmdInclusive(start: string, end: string): string[] {
  const out: string[] = []
  let cur = start
  let guard = 0
  while (cur <= end && guard++ < DAILY_PLAN_HISTORY_MAX_DAYS + 2) {
    out.push(cur)
    if (cur === end) break
    cur = addBangkokCalendarDays(cur, 1)
  }
  return out
}

/** timestamptz ISO. 타임존이 없으면 UTC로 본다(toISOString 저장). */
export function parseInstantMs(raw: string | null | undefined): number | null {
  const v = String(raw || "").trim()
  if (!v) return null
  const hasTz = /[zZ]$/.test(v) || /[+-]\d{2}:?\d{2}$/.test(v)
  const ms = Date.parse(hasTz ? v : `${v.replace(" ", "T")}Z`)
  return Number.isFinite(ms) ? ms : null
}

export function bangkokWall(ms: number): { ymd: string; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms))
  const get = (t: string) => parts.find((p) => p.type === t)?.value || ""
  let hour = Number(get("hour"))
  if (!Number.isFinite(hour) || hour === 24) hour = 0
  const minute = Number(get("minute") || 0)
  const month = get("month").padStart(2, "0")
  const day = get("day").padStart(2, "0")
  return { ymd: `${get("year")}-${month}-${day}`, minutes: hour * 60 + minute }
}

function ymdPlusMinutes(ymd: string, minutes: number): number {
  const extraDays = Math.floor(minutes / 1440)
  const min = ((minutes % 1440) + 1440) % 1440
  const base = Date.parse(`${ymd}T00:00:00+07:00`)
  return base + extraDays * 86400000 + min * 60000
}

/** 일정표에 적힌 근무 시작~종료. 자정을 넘기면 다음날로 이어 붙인다. */
export function shiftWindowMs(
  planDate: string,
  shiftIn: string,
  shiftOut: string
): { startMs: number; endMs: number } | null {
  const inn = hmToMin(shiftIn)
  const out = hmToMin(shiftOut)
  if (inn == null || out == null) return null
  const startMs = ymdPlusMinutes(planDate, inn)
  let endMs = ymdPlusMinutes(planDate, out)
  if (endMs <= startMs) endMs += 24 * 60 * 60000
  return { startMs, endMs }
}

/** 출근/퇴근을 사람별로 짝짓는다. 퇴근이 없으면 출근 + 상한으로 닫는다. */
export function pairAttendanceSessions(punches: AttendancePunch[]): AttendanceSession[] {
  const byEmp = new Map<number, AttendancePunch[]>()
  for (const p of punches) {
    if (!p.employeeId || !Number.isFinite(p.atMs)) continue
    const list = byEmp.get(p.employeeId) || []
    list.push(p)
    byEmp.set(p.employeeId, list)
  }
  const cap = DAILY_PLAN_OPEN_ATTENDANCE_CAP_MINUTES * 60000
  const out: AttendanceSession[] = []
  for (const [employeeId, list] of byEmp) {
    list.sort((a, b) => a.atMs - b.atMs)
    let open: number | null = null
    for (const p of list) {
      if (p.kind === "in") {
        if (open == null) open = p.atMs
        continue
      }
      if (open != null && p.atMs >= open) {
        out.push({ employeeId, startMs: open, endMs: p.atMs, openEnded: false })
        open = null
      }
    }
    if (open != null) {
      out.push({ employeeId, startMs: open, endMs: open + cap, openEnded: true })
    }
  }
  return out
}

export function completionDurationMinutes(item: Pick<HistoryItemInput, "startedAt" | "finishedAt" | "actualMinutes">): number | null {
  const start = parseInstantMs(item.startedAt)
  const end = parseInstantMs(item.finishedAt)
  if (start != null && end != null && end >= start) return Math.max(0, Math.round((end - start) / 60000))
  if (item.actualMinutes != null && Number.isFinite(Number(item.actualMinutes))) {
    return Math.max(0, Math.round(Number(item.actualMinutes)))
  }
  return null
}

function isWorkItem(item: HistoryItemInput): boolean {
  if (item.source === "visit") return false
  if (item.status === "cancelled") return false
  if (item.status === "delegated") return false
  if (item.delegatedToEmployeeId) return false
  return true
}

function isMissedItem(item: HistoryItemInput, plan: HistoryPlanInput, today: string): boolean {
  if (!isWorkItem(item)) return false
  if (isDailyPlanProgressDone(item.status)) return false
  if (item.status === "skipped") return true
  if (item.status !== "todo" && item.status !== "doing") return false
  if (plan.planDate < today) return true
  if (plan.status === "closed") return true
  return false
}

function dayDiff(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00+07:00`)
  const b = Date.parse(`${to}T00:00:00+07:00`)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0
  return Math.round((b - a) / 86400000)
}

function startedLate(plan: HistoryPlanInput, slot: TimelineSlot | undefined, startedAt: string | null): boolean {
  if (!slot || !startedAt) return false
  const ms = parseInstantMs(startedAt)
  if (ms == null) return false
  const wall = bangkokWall(ms)
  let min = wall.minutes
  if (wall.ymd !== plan.planDate) min += dayDiff(plan.planDate, wall.ymd) * 1440
  return min > slot.start + DAILY_PLAN_LATE_GRACE_MINUTES
}

function isLateItem(
  item: HistoryItemInput,
  plan: HistoryPlanInput,
  slot: TimelineSlot | undefined,
  today: string,
  nowMs: number
): boolean {
  if (!isWorkItem(item)) return false
  if (item.status === "skipped" || item.status === "cancelled" || item.status === "delegated") return false
  const started = startedLate(plan, slot, item.startedAt)
  if (isDailyPlanProgressDone(item.status)) return started
  if (item.status !== "todo" && item.status !== "doing") return false
  if (plan.planDate < today) return true
  if (started) return true
  if (plan.planDate === today && item.status === "todo") {
    const nowMin = timelineNowMin(plan.shiftIn, plan.shiftOut, bangkokWall(nowMs).minutes)
    return lateMinutes(slot, "todo", nowMin, DAILY_PLAN_LATE_GRACE_MINUTES) > 0
  }
  return false
}

type WindowSource = "attendance" | "shift" | "none"

function windowsForPlan(
  plan: HistoryPlanInput,
  sessions: AttendanceSession[]
): { windows: { startMs: number; endMs: number }[] | null; source: WindowSource } {
  const mine = sessions.filter(
    (s) => s.employeeId === plan.employeeId && bangkokWall(s.startMs).ymd === plan.planDate
  )
  if (mine.length) return { windows: mine, source: "attendance" }
  const shift = shiftWindowMs(plan.planDate, plan.shiftIn, plan.shiftOut)
  if (shift) return { windows: [shift], source: "shift" }
  return { windows: null, source: "none" }
}

function outsideShift(finishedAt: string | null, windows: { startMs: number; endMs: number }[] | null): boolean | null {
  if (!windows || windows.length === 0) return null
  const ms = parseInstantMs(finishedAt)
  if (ms == null) return null
  const g = DAILY_PLAN_OUTSIDE_SHIFT_GRACE_MINUTES * 60000
  const inside = windows.some((w) => ms >= w.startMs - g && ms <= w.endMs + g)
  return !inside
}

/** 같은 사람의 완료 시각이 60초 창 안에 3건 이상이면 그 창의 항목 전부 */
export function bulkFlaggedIds(stamps: { id: number; employeeId: number; finishedMs: number }[]): Set<number> {
  const byEmp = new Map<number, { id: number; finishedMs: number }[]>()
  for (const s of stamps) {
    const list = byEmp.get(s.employeeId) || []
    list.push({ id: s.id, finishedMs: s.finishedMs })
    byEmp.set(s.employeeId, list)
  }
  const flagged = new Set<number>()
  for (const list of byEmp.values()) {
    list.sort((a, b) => a.finishedMs - b.finishedMs || a.id - b.id)
    let i = 0
    for (let j = 0; j < list.length; j++) {
      while (list[j].finishedMs - list[i].finishedMs > DAILY_PLAN_BULK_WINDOW_MS) i++
      if (j - i + 1 >= DAILY_PLAN_BULK_MIN_COUNT) {
        for (let k = i; k <= j; k++) flagged.add(list[k].id)
      }
    }
  }
  return flagged
}

export function longestMissStreak(dates: string[]): number {
  const uniq = [...new Set(dates.filter((d) => YMD.test(d)))].sort()
  if (uniq.length === 0) return 0
  let best = 1
  let run = 1
  for (let i = 1; i < uniq.length; i++) {
    if (addBangkokCalendarDays(uniq[i - 1], 1) === uniq[i]) {
      run += 1
      if (run > best) best = run
    } else {
      run = 1
    }
  }
  return best
}

export function heatStatus(day: { assigned: number; completed: number; late: number; missed: number }): HeatStatus {
  if (day.assigned <= 0) return "grey"
  if (day.missed > 0) return "red"
  if (day.completed < day.assigned || day.late > 0) return "yellow"
  return "green"
}

function emptySummary(): HistorySummary {
  return {
    assigned: 0,
    completed: 0,
    completionRate: 0,
    late: 0,
    missed: 0,
    suspicious: 0,
    actualMinutes: 0,
    estMinutes: 0,
  }
}

function rateOf(completed: number, assigned: number): number {
  return assigned > 0 ? Math.round((completed / assigned) * 100) : 0
}

type AnalyzedItem = {
  item: HistoryItemInput
  plan: HistoryPlanInput
  work: boolean
  completed: boolean
  missed: boolean
  late: boolean
  duration: number | null
  flags: DailyPlanSuspicionFlag[]
  plannedStart: string
  plannedNextDay: boolean
  skippedNoWindow: boolean
}

function analyzePlanItems(
  plans: HistoryPlanInput[],
  sessions: AttendanceSession[],
  bulkIds: Set<number>,
  today: string,
  nowMs: number
): AnalyzedItem[] {
  const out: AnalyzedItem[] = []
  for (const plan of plans) {
    const ordered = [...plan.items]
      .filter((i) => i.status !== "cancelled")
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
    const { slots } = computePlanTimeline(
      ordered.map((i) => ({
        id: i.id,
        source: i.source,
        storeName: i.storeName,
        timeSlot: i.timeSlot,
        estMinutes: i.estMinutes,
      })),
      { shiftIn: plan.shiftIn, travelMinutes: plan.travelMinutes }
    )
    const win = windowsForPlan(plan, sessions)
    for (const item of plan.items) {
      if (item.status === "cancelled") continue
      const work = isWorkItem(item)
      const completed = work && isDailyPlanProgressDone(item.status)
      const missed = isMissedItem(item, plan, today)
      const slot = slots.get(item.id)
      const late = isLateItem(item, plan, slot, today, nowMs)
      const duration = completionDurationMinutes(item)
      const flags: DailyPlanSuspicionFlag[] = []
      let skippedNoWindow = false
      if (completed) {
        const est = Math.max(0, Math.round(Number(item.estMinutes) || 0))
        if (est > 0 && duration != null && duration < est * DAILY_PLAN_TOO_FAST_RATIO) flags.push("TOO_FAST")
        if (est > 0 && duration != null && duration > est * DAILY_PLAN_LEFT_OPEN_RATIO) flags.push("LEFT_OPEN")
        if (bulkIds.has(item.id)) flags.push("BULK")
        const outside = outsideShift(item.finishedAt, win.windows)
        if (outside == null) skippedNoWindow = true
        else if (outside) flags.push("OUTSIDE_SHIFT")
      }
      const startMin = slot ? slot.start : null
      out.push({
        item,
        plan,
        work,
        completed,
        missed,
        late,
        duration,
        flags,
        plannedStart: startMin == null ? "" : minToHm(startMin),
        plannedNextDay: startMin != null && startMin >= 1440,
        skippedNoWindow,
      })
    }
  }
  return out
}

function employeeKey(plan: HistoryPlanInput): string {
  return plan.employeeId > 0 ? `id:${plan.employeeId}` : `name:${plan.employeeName.trim().toLowerCase()}`
}

export function buildDailyPlanHistory(params: {
  plans: HistoryPlanInput[]
  sessions: AttendanceSession[]
  today: string
  nowMs: number
  rangeStart: string
  rangeEnd: string
  detailEmployeeId?: number | null
}): HistoryBuild {
  const groups = new Map<string, HistoryPlanInput[]>()
  for (const plan of params.plans) {
    if (plan.status === "cancelled") continue
    const key = employeeKey(plan)
    const list = groups.get(key) || []
    list.push(plan)
    groups.set(key, list)
  }

  const stamps: { id: number; employeeId: number; finishedMs: number }[] = []
  for (const plan of params.plans) {
    if (plan.status === "cancelled") continue
    for (const item of plan.items) {
      if (!isWorkItem(item) || !isDailyPlanProgressDone(item.status)) continue
      const ms = parseInstantMs(item.finishedAt)
      if (ms == null) continue
      const employeeId = plan.employeeId > 0 ? plan.employeeId : -Math.abs(hashName(plan.employeeName))
      stamps.push({ id: item.id, employeeId, finishedMs: ms })
    }
  }
  const bulkIds = bulkFlaggedIds(stamps)

  const rangeDays = eachYmdInclusive(params.rangeStart, params.rangeEnd)
  const employees: HistoryEmployee[] = []
  let skippedNoWindow = 0
  let detail: HistoryDetail | null = null

  for (const plans of groups.values()) {
    plans.sort((a, b) => a.planDate.localeCompare(b.planDate) || a.id - b.id)
    const latest = plans[plans.length - 1]
    const analyzed = analyzePlanItems(plans, params.sessions, bulkIds, params.today, params.nowMs)
    const flagCounts = emptyFlagCounts()
    let assigned = 0
    let completed = 0
    let late = 0
    let missed = 0
    let suspicious = 0
    let actualMinutes = 0
    let estMinutes = 0
    const missDates: string[] = []
    const worked = new Set<string>()
    const byDate = new Map<string, { assigned: number; completed: number; late: number; missed: number; suspicious: number }>()

    for (const row of analyzed) {
      if (row.skippedNoWindow) skippedNoWindow += 1
      if (!row.work) continue
      assigned += 1
      estMinutes += Math.max(0, Math.round(Number(row.item.estMinutes) || 0))
      worked.add(row.plan.planDate)
      const day = byDate.get(row.plan.planDate) || { assigned: 0, completed: 0, late: 0, missed: 0, suspicious: 0 }
      day.assigned += 1
      if (row.completed) {
        completed += 1
        day.completed += 1
        const est = Math.max(0, Math.round(Number(row.item.estMinutes) || 0))
        actualMinutes += row.item.actualMinutes != null ? Math.max(0, Math.round(Number(row.item.actualMinutes))) : est
      }
      if (row.late) {
        late += 1
        day.late += 1
      }
      if (row.missed) {
        missed += 1
        day.missed += 1
      }
      if (row.flags.length) {
        suspicious += 1
        day.suspicious += 1
        for (const f of row.flags) flagCounts[f] += 1
      }
      byDate.set(row.plan.planDate, day)
    }
    for (const [date, day] of byDate) {
      if (day.missed > 0) missDates.push(date)
    }
    if (assigned <= 0 && params.detailEmployeeId !== latest.employeeId) continue

    employees.push({
      employeeId: latest.employeeId,
      name: latest.employeeName,
      roleScope: latest.roleScope,
      position: latest.position,
      storeName: latest.storeName,
      employeeStore: latest.employeeStore,
      routeStores: latest.routeStores,
      assigned,
      completed,
      completionRate: rateOf(completed, assigned),
      late,
      missed,
      suspicious,
      flagCounts,
      daysWorked: worked.size,
      missStreak: longestMissStreak(missDates),
      actualMinutes,
      estMinutes,
      belowAverage: false,
    })

    if (params.detailEmployeeId != null && params.detailEmployeeId === latest.employeeId) {
      const tasks: HistoryTask[] = analyzed
        .filter((row) => row.item.status !== "cancelled")
        .sort((a, b) => a.plan.planDate.localeCompare(b.plan.planDate) || a.item.sortOrder - b.item.sortOrder || a.item.id - b.item.id)
        .map((row) => ({
          id: row.item.id,
          planId: row.plan.id,
          date: row.plan.planDate,
          title: row.item.title,
          source: row.item.source,
          status: row.item.status,
          storeName: row.item.storeName,
          estMinutes: Math.max(0, Math.round(Number(row.item.estMinutes) || 0)),
          actualMinutes: row.completed ? (row.item.actualMinutes != null ? Math.round(Number(row.item.actualMinutes)) : row.duration) : row.duration,
          plannedStart: row.plannedStart,
          plannedNextDay: row.plannedNextDay,
          completedAt: row.item.finishedAt,
          flags: row.work ? row.flags : [],
        }))
      const days: HistoryDay[] = rangeDays.map((date) => {
        const day = byDate.get(date) || { assigned: 0, completed: 0, late: 0, missed: 0, suspicious: 0 }
        return { date, status: heatStatus(day), ...day }
      })
      detail = { employeeId: latest.employeeId, days, tasks }
    }
  }

  employees.sort((a, b) => a.name.localeCompare(b.name) || a.employeeId - b.employeeId)
  const withWork = employees.filter((e) => e.assigned > 0)
  const summary = withWork.reduce((s, e) => {
    s.assigned += e.assigned
    s.completed += e.completed
    s.late += e.late
    s.missed += e.missed
    s.suspicious += e.suspicious
    s.actualMinutes += e.actualMinutes
    s.estMinutes += e.estMinutes
    return s
  }, emptySummary())
  summary.completionRate = rateOf(summary.completed, summary.assigned)
  const storeAvgRate = summary.completionRate
  for (const e of employees) {
    e.belowAverage = e.assigned > 0 && e.completionRate < storeAvgRate
  }
  return { employees, summary, storeAvgRate, skippedNoWindow, detail }
}

function hashName(name: string): number {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0
  return h === 0 ? 1 : Math.abs(h)
}

export function suspiciousSummaryForPlan(
  plan: HistoryPlanInput,
  sessions: AttendanceSession[],
  today: string,
  nowMs: number
): { flags: DailyPlanSuspicionFlag[]; counts: DailyPlanFlagCounts; count: number } {
  const built = buildDailyPlanHistory({
    plans: [plan],
    sessions,
    today,
    nowMs,
    rangeStart: plan.planDate,
    rangeEnd: plan.planDate,
    detailEmployeeId: plan.employeeId,
  })
  const emp = built.employees[0]
  if (!emp) return { flags: [], counts: emptyFlagCounts(), count: 0 }
  return {
    flags: DAILY_PLAN_SUSPICION_FLAGS.filter((f) => emp.flagCounts[f] > 0),
    counts: emp.flagCounts,
    count: emp.suspicious,
  }
}

export function planMatchesStore(plan: Pick<HistoryPlanInput, "storeName" | "employeeStore" | "routeStores">, store: string): boolean {
  const needle = store.trim().toLowerCase()
  if (!needle) return true
  if (plan.storeName.trim().toLowerCase() === needle) return true
  if (plan.employeeStore.trim().toLowerCase() === needle) return true
  return plan.routeStores.some((s) => s.trim().toLowerCase() === needle)
}
