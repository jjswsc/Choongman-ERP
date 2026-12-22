/** 근무표(schedules) 대비 실제 출근(attendance_logs) — 미출근·지각·근무표 없는 출근 집계 */

import { bangkokYmdHm } from "@/lib/ai/erp-attendance-summary"

export type ScheduleRowInput = {
  schedule_date?: string | null
  store_name?: string | null
  name?: string | null
  employee_id?: number | null
  plan_in?: string | null
  plan_in_prev_day?: boolean | null
}

export type ScheduleLogInput = {
  name?: string | null
  store_name?: string | null
  employee_id?: number | null
  log_at?: string | null
  log_type?: string | null
  late_min?: number | null
}

export type LeaveRowInput = {
  name?: string | null
  employee_id?: number | null
  leave_date?: string | null
  status?: string | null
}

export type ScheduleAttendanceStore = {
  store: string
  scheduled: number
  clockedIn: number
  absent: number
  late: number
  notYet: number
  onLeave: number
  unscheduled: number
}

export type ScheduleAttendanceSummary = {
  scheduledCount: number
  clockedInScheduled: number
  absentCount: number
  lateCount: number
  notYetCount: number
  onLeaveCount: number
  unscheduledCount: number
  absent: { date: string; store: string; name: string; planIn: string }[]
  late: { date: string; store: string; name: string; planIn: string; clockIn: string; lateMin: number }[]
  unscheduled: { date: string; store: string; name: string; clockIn: string }[]
  byStore: ScheduleAttendanceStore[]
  truncatedLists: boolean
  rule: string
}

const RULE =
  "scheduledCount=근무표 인원(직원×날짜). absent=근무표가 있는데 출근 기록·승인 휴가가 없음(오늘은 예정 시각이 지난 사람만). notYet=오늘 아직 예정 시각 전. late=출근 기록의 지각 분(late_min) 또는 예정 시각보다 늦은 출근. unscheduled=근무표 없이 출근."

function hm(raw: unknown): string {
  const m = String(raw ?? "").match(/(\d{1,2})\s*:\s*(\d{1,2})/)
  return m ? `${m[1].padStart(2, "0")}:${m[2].padStart(2, "0")}` : ""
}

function minutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number)
  return h * 60 + m
}

function idOf(v: unknown): number {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

function personKeys(date: string, name: string, employeeId: number): string[] {
  const keys = [`${date}|n:${name.trim().toLowerCase()}`]
  if (employeeId > 0) keys.unshift(`${date}|#${employeeId}`)
  return keys
}

export function summarizeScheduleVsAttendance(input: {
  schedules: ScheduleRowInput[]
  logs: ScheduleLogInput[]
  leaves: LeaveRowInput[]
  now: { ymd: string; hm: string }
  listLimit?: number
}): ScheduleAttendanceSummary {
  const listLimit = input.listLimit ?? 60

  const clockIns = new Map<string, { store: string; name: string; date: string; hm: string; lateMin: number | null }>()
  for (const l of input.logs) {
    if (String(l.log_type || "").trim() !== "출근") continue
    const name = String(l.name || "").trim()
    if (!name) continue
    const { ymd, hm: at } = bangkokYmdHm(String(l.log_at || ""))
    if (!ymd) continue
    const rec = {
      store: String(l.store_name || "").trim() || "?",
      name,
      date: ymd,
      hm: at,
      lateMin: l.late_min == null ? null : Number(l.late_min),
    }
    for (const k of personKeys(ymd, name, idOf(l.employee_id))) {
      const prev = clockIns.get(k)
      if (!prev || rec.hm < prev.hm) clockIns.set(k, rec)
    }
  }

  const leaveKeys = new Set<string>()
  for (const lv of input.leaves) {
    if (String(lv.status || "").trim() !== "승인") continue
    const date = String(lv.leave_date || "").slice(0, 10)
    const name = String(lv.name || "").trim()
    if (!date || !name) continue
    for (const k of personKeys(date, name, idOf(lv.employee_id))) leaveKeys.add(k)
  }

  const storeMap = new Map<string, ScheduleAttendanceStore>()
  const storeRow = (store: string) => {
    let row = storeMap.get(store)
    if (!row) {
      row = { store, scheduled: 0, clockedIn: 0, absent: 0, late: 0, notYet: 0, onLeave: 0, unscheduled: 0 }
      storeMap.set(store, row)
    }
    return row
  }

  const absent: ScheduleAttendanceSummary["absent"] = []
  const late: ScheduleAttendanceSummary["late"] = []
  const scheduledKeys = new Set<string>()
  const matchedClockIns = new Set<string>()
  let scheduledCount = 0
  let clockedInScheduled = 0
  let notYetCount = 0
  let onLeaveCount = 0

  for (const s of input.schedules) {
    const date = String(s.schedule_date || "").slice(0, 10)
    const name = String(s.name || "").trim()
    if (!date || !name) continue
    const keys = personKeys(date, name, idOf(s.employee_id))
    if (keys.some((k) => scheduledKeys.has(k))) continue
    keys.forEach((k) => scheduledKeys.add(k))

    const store = String(s.store_name || "").trim() || "?"
    const row = storeRow(store)
    const planIn = hm(s.plan_in)
    scheduledCount += 1
    row.scheduled += 1

    const hitKey = keys.find((k) => clockIns.has(k))
    if (hitKey) {
      const ci = clockIns.get(hitKey)!
      matchedClockIns.add(`${ci.date}|${ci.store}|${ci.name}`)
      clockedInScheduled += 1
      row.clockedIn += 1
      const computedLate =
        planIn && ci.hm && !s.plan_in_prev_day ? Math.max(0, minutes(ci.hm) - minutes(planIn)) : 0
      const lateMin = ci.lateMin != null && Number.isFinite(ci.lateMin) ? Math.max(0, ci.lateMin) : computedLate
      if (lateMin > 0) {
        row.late += 1
        late.push({ date, store, name, planIn, clockIn: ci.hm, lateMin: Math.round(lateMin) })
      }
      continue
    }
    if (keys.some((k) => leaveKeys.has(k))) {
      onLeaveCount += 1
      row.onLeave += 1
      continue
    }
    const future =
      date > input.now.ymd || (date === input.now.ymd && (!planIn || (!s.plan_in_prev_day && planIn > input.now.hm)))
    if (future) {
      notYetCount += 1
      row.notYet += 1
      continue
    }
    row.absent += 1
    absent.push({ date, store, name, planIn })
  }

  const unscheduled: ScheduleAttendanceSummary["unscheduled"] = []
  const seenUnscheduled = new Set<string>()
  for (const ci of clockIns.values()) {
    const id = `${ci.date}|${ci.store}|${ci.name}`
    if (matchedClockIns.has(id) || seenUnscheduled.has(id)) continue
    if (scheduledKeys.has(`${ci.date}|n:${ci.name.toLowerCase()}`)) continue
    seenUnscheduled.add(id)
    storeRow(ci.store).unscheduled += 1
    unscheduled.push({ date: ci.date, store: ci.store, name: ci.name, clockIn: ci.hm })
  }

  const byDateStoreName = <T extends { date: string; store: string; name: string }>(a: T, b: T) =>
    a.date.localeCompare(b.date) || a.store.localeCompare(b.store) || a.name.localeCompare(b.name)
  absent.sort(byDateStoreName)
  late.sort((a, b) => b.lateMin - a.lateMin)
  unscheduled.sort(byDateStoreName)

  return {
    scheduledCount,
    clockedInScheduled,
    absentCount: absent.length,
    lateCount: late.length,
    notYetCount,
    onLeaveCount,
    unscheduledCount: unscheduled.length,
    absent: absent.slice(0, listLimit),
    late: late.slice(0, listLimit),
    unscheduled: unscheduled.slice(0, listLimit),
    byStore: [...storeMap.values()].sort((a, b) => a.store.localeCompare(b.store)),
    truncatedLists: absent.length > listLimit || late.length > listLimit || unscheduled.length > listLimit,
    rule: RULE,
  }
}
