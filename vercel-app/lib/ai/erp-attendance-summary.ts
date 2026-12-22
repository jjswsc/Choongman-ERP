/** 근태 로그 → 출근 인원 집계. logCount(기록 건수)와 clockedInCount(출근 인원)를 분리한다. */

export type AttendanceLogInput = {
  id?: number
  name?: string | null
  store_name?: string | null
  log_at?: string | null
  log_type?: string | null
  late_min?: number | null
  early_min?: number | null
  ot_min?: number | null
}

export type AttendanceEmployeeSummary = {
  name: string
  store?: string
  daysIn: number
  lateCount: number
  lateMin: number
  earlyLeaveMin: number
  otMin: number
  clockIn?: string | null
  clockOut?: string | null
}

export type AttendanceStoreSummary = {
  store: string
  clockedInCount: number
  logCount: number
}

export type AttendanceSummary = {
  logCount: number
  clockedInCount: number
  clockedInNames: string[]
  employees: AttendanceEmployeeSummary[]
  byStore?: AttendanceStoreSummary[]
  truncatedEmployees: boolean
  headcountRule: string
}

const HEADCOUNT_RULE =
  "clockedInCount = 출근 기록이 있는 고유 직원 수(인원). logCount = 출근·퇴근·휴식 등 기록 건수이며 인원이 아니다. 목록에 없는 인원을 지어내지 말 것."

function num(v: unknown): number {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}

export function bangkokYmdHm(iso: string): { ymd: string; hm: string } {
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return { ymd: "", hm: "" }
  const s = new Date(ms + 7 * 3600_000).toISOString()
  return { ymd: s.slice(0, 10), hm: s.slice(11, 16) }
}

type Agg = {
  name: string
  store: string
  days: Set<string>
  late: number
  lateMin: number
  earlyMin: number
  otMin: number
  firstIn?: string
  lastOut?: string
}

function employeeKey(store: string, name: string, splitByStore: boolean): string {
  return splitByStore ? `${store}\t${name}` : name
}

export function summarizeAttendanceLogs(
  rows: AttendanceLogInput[],
  opts: { singleDay: boolean; splitByStore: boolean; employeeLimit?: number }
): AttendanceSummary {
  const employeeLimit = opts.employeeLimit ?? 80
  const byKey = new Map<string, Agg>()
  const storeLogs = new Map<string, number>()
  const storeClocked = new Map<string, Set<string>>()

  for (const r of rows) {
    const name = String(r.name || "").trim() || "?"
    const store = String(r.store_name || "").trim() || "?"
    storeLogs.set(store, (storeLogs.get(store) || 0) + 1)
    const key = employeeKey(store, name, opts.splitByStore)
    const a = byKey.get(key) || {
      name,
      store,
      days: new Set<string>(),
      late: 0,
      lateMin: 0,
      earlyMin: 0,
      otMin: 0,
    }
    const { ymd, hm } = bangkokYmdHm(String(r.log_at || ""))
    const type = String(r.log_type || "").trim()
    if (type === "출근") {
      if (ymd) a.days.add(ymd)
      if (!a.firstIn) a.firstIn = hm
      if (num(r.late_min) > 0) {
        a.late += 1
        a.lateMin += num(r.late_min)
      }
      const set = storeClocked.get(store) || new Set<string>()
      set.add(name)
      storeClocked.set(store, set)
    } else if (type === "퇴근") {
      a.lastOut = hm
      a.earlyMin += Math.max(0, num(r.early_min))
      a.otMin += Math.max(0, num(r.ot_min))
    }
    byKey.set(key, a)
  }

  const clocked = [...byKey.values()].filter((a) => a.days.size > 0)
  const employees = clocked
    .sort((a, b) => a.store.localeCompare(b.store) || a.name.localeCompare(b.name))
    .slice(0, employeeLimit)
    .map((a) => ({
      name: a.name,
      ...(opts.splitByStore ? { store: a.store } : {}),
      daysIn: a.days.size,
      lateCount: a.late,
      lateMin: Math.round(a.lateMin),
      earlyLeaveMin: Math.round(a.earlyMin),
      otMin: Math.round(a.otMin),
      ...(opts.singleDay ? { clockIn: a.firstIn ?? null, clockOut: a.lastOut ?? null } : {}),
    }))

  const byStore = opts.splitByStore
    ? [...storeLogs.keys()]
        .sort((a, b) => a.localeCompare(b))
        .map((store) => ({
          store,
          clockedInCount: storeClocked.get(store)?.size || 0,
          logCount: storeLogs.get(store) || 0,
        }))
    : undefined

  return {
    logCount: rows.length,
    clockedInCount: clocked.length,
    clockedInNames: clocked
      .map((a) => (opts.splitByStore ? `${a.store}:${a.name}` : a.name))
      .sort((a, b) => a.localeCompare(b)),
    employees,
    ...(byStore ? { byStore } : {}),
    truncatedEmployees: clocked.length > employeeLimit,
    headcountRule: HEADCOUNT_RULE,
  }
}
