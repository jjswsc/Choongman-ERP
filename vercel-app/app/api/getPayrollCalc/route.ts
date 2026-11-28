import { NextRequest, NextResponse } from 'next/server'
import {
  supabaseSelectFilter,
  supabaseSelectFilterAllPages,
} from '@/lib/supabase-server'
import {
  ATTENDANCE_LOG_PAYROLL_COLS,
  ATTENDANCE_LOG_PAYROLL_COLS_NO_CODE,
} from '@/lib/postgrest-narrow-select'
import { requireAuth } from '@/lib/verify-auth'
import { forbidUnlessAdminPayroll } from '@/lib/payroll-admin-gate'
import {
  breakdownPayrollPnd1Withholding,
  clockOutCountsForPayroll,
  calcSSO,
  grossWageBeforeSSO,
  isEmployeePayrollEligibleForMonth,
  isEmployeeSsoExemptFlag,
  resolvePayrollWithholdingTax,
  ssoContributableWageBaht,
  ssoContributionBaseWage,
  OT_PAYROLL_MIN_MINUTES,
  otMinutesForPayroll,
} from '@/lib/payroll-utils'
import {
  clampNonNegativeMinutes,
  computeDayEarlyMinutes,
  resolveEarlyExplicitForPayroll,
} from '@/lib/attendance-adjustment-utils'
import { hasOneYearTenureAsOf } from '@/lib/annual-leave'
import { isAccountingRole, isOfficeRole, isOfficeStore } from '@/lib/permissions'
import { isOfficePayrollStoreFilter } from '@/lib/office-payroll-access'
import { resolveCanManageOfficePayrollAuth } from '@/lib/office-payroll-auth-server'
import { storesMatchForGradeLookup } from '@/lib/grade-store-key-variants'
import {
  addDayBangkok,
  attendanceOvernightOutFetchEndExclusiveUtcIso,
  bangkokDateRangeToUtc,
  getDayOfWeekBangkok,
  isAttendanceOvernightClockOut,
  isAttendanceOvernightClockOutAfterRangeEnd,
  iterBangkokYmdInclusive,
  netWorkMinutesFromSpan,
  plannedBreakMinutesFromPlans,
  plannedWorkMinutesFromPlans,
  resolveScheduleForEmployeeDay,
  scheduleDateKey,
  shouldAttachClockOutToOpenPreviousShift,
  toDateStrBangkok,
} from '@/lib/attendance-utils'
import { resolvePayrollPeriodForMonth } from '@/lib/payroll-cycle-settings'
import { normalizeEmployeeNameForGradeMatch } from '@/lib/employee-display-name'
import { employeeMeetsMinEvalLetterGrade, hazAllowEligibleWithEvalGrade } from '@/lib/payroll-haz-eval-grade'
import { loadPayrollHazEvalGradeRules } from '@/lib/payroll-haz-eval-grade-settings'
import { loadPayrollDutyScoreRules } from '@/lib/payroll-duty-score-settings'
import { loadDailyPlanScoresByEmployeeIds } from '@/lib/daily-plan-score-server'
import {
  dutyAllowAmount,
  dutyScorePassesDiligenceGate,
  type DailyPlanScoreGrade,
} from '@/lib/daily-plan-score'
import { EVAL_RESULTS_ORDER, postgrestEvalTypeInFilter } from '@/lib/evaluation-postgrest-filters'
import { isKitchenJobForPayroll } from '@/lib/employee-job-rules'
import {
  hasAllowanceExclusion,
  loadAllowanceExclusionKeysForMonth,
} from '@/lib/payroll-allowance-exclusions'
import { syncNoticeUnreadAllowanceExclusionsForMonth } from '@/lib/notice-unread-allowance-auto-sync'
import {
  appendSaasTenantFilter,
  isSaasTenantQueryBlocked,
  resolveSaasTenantScope,
  selectWithSaasTenantFallback,
} from '@/lib/saas-tenant-scope'
import { isSalesBonusExcusedLeaveType } from '@/lib/sales-bonus/absence-leave'
import {
  computePersonSalesBonus,
  defaultStoreSalesBonusSettings,
} from '@/lib/sales-bonus/compute-sales-bonus'
import {
  loadSalesBonusContextForPayroll,
  resolveSalesTotalForStore,
} from '@/lib/sales-bonus/calc-store-month-server'

const LATE_DED_HOURS_BASE = 208 // 지각/조퇴 공제 기준(기존 정책 유지)
const MONTHLY_OT_HOURS_BASE = 240 // 월급제 OT 기준: 월급 ÷ 30일 ÷ 8시간
const OT_MULTIPLIER = 1.5
// 매장 직원: 한 달에 10분 이상 지각 3번 이상 → 반차(0.5일) 급여 삭감
const LATE_HALF_DAY_MIN = 10
const LATE_HALF_DAY_COUNT = 3

/** 인사·휴가·공휴일 날짜: 순수 YYYY-MM-DD는 그대로, 그 외는 방콕 달력 기준(UTC slice 오차 방지) */
function toDateStr(val: unknown): string {
  if (val == null || val === '') return ''
  if (typeof val === 'string') {
    const s = val.trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
    return toDateStrBangkok(s)
  }
  return toDateStrBangkok(val as Date)
}

function fmtMoney(n: number): string {
  return Math.floor(Number(n) || 0).toLocaleString('en-US')
}

/** 급여 주기 start~end 예정 근무일수(공휴일·매장/오피스 주말, 입사 이후만). resignCapInclusive 있으면 해당일까지(포함). */
function countExpectedWorkDaysInRange(
  startStr: string,
  endStr: string,
  holidaySet: Set<string>,
  store: string,
  joinDateStr: string,
  resignCapInclusive: string | null
): number {
  let n = 0
  for (const dateStr of iterBangkokYmdInclusive(startStr, endStr)) {
    const dayOfWeek = getDayOfWeekBangkok(dateStr)
    if (joinDateStr && dateStr < joinDateStr) continue
    if (resignCapInclusive && dateStr > resignCapInclusive) continue
    if (holidaySet.has(dateStr)) continue
    if (isOfficeStore(store)) {
      if (dayOfWeek !== 0 && dayOfWeek !== 6) n++
    } else {
      if (dayOfWeek !== 0) n++
    }
  }
  return n
}

const DEFAULT_HOLIDAYS: { date: string; name: string }[] = [
  { date: '-01-01', name: "New Year's Day" },
  { date: '-04-06', name: 'Chakri Day' },
  { date: '-04-13', name: 'Songkran' },
  { date: '-05-01', name: "Labour Day" },
  { date: '-05-04', name: 'Coronation Day' },
  { date: '-08-12', name: "Queen's Birthday" },
  { date: '-10-13', name: "King Memorial Day" },
  { date: '-12-05', name: "King's Birthday" },
  { date: '-12-10', name: 'Constitution Day' },
]

type AttSummary = {
  lateMin: number
  lateDaysOver10: number
  earlyMin: number
  otMin: number
  workMin: number
  workDays: number
  workDates: Set<string>
  checkInDates: Set<string>
  /** 방콕 달력일 기준 출근이 있는 날(퇴근 미기록·미승인 포함) — 스케줄 대비 결석 판정용 */
  clockInDates: Set<string>
}

/** 일별 근태 → 급여 산출 근거 표시용 */
export type AttendanceDayLines = {
  late: { date: string; minutes: number }[]
  early: { date: string; minutes: number }[]
  ot: { date: string; rawMin: number; countedMin: number }[]
}

/** 급여 계산 항목별 산출 내역 (클라이언트 다이얼로그) */
export type PayrollExplainEntry = {
  date?: string
  reason: string
  detail?: string
  amount?: number
  minutes?: number
}

export type PayrollCalcExplain = {
  salary: PayrollExplainEntry[]
  posAllow: PayrollExplainEntry[]
  hazAllow: PayrollExplainEntry[]
  diligenceAllow: PayrollExplainEntry[]
  birthBonus: PayrollExplainEntry[]
  holidayPay: PayrollExplainEntry[]
  splBonus: PayrollExplainEntry[]
  salesBonus: PayrollExplainEntry[]
  dutyPerformanceAllow: PayrollExplainEntry[]
  ot: PayrollExplainEntry[]
  lateEarly: PayrollExplainEntry[]
  sso: PayrollExplainEntry[]
  tax: PayrollExplainEntry[]
  otherDed: PayrollExplainEntry[]
}

function normalizeNameForSchedule(name: string): string {
  return normalizeEmployeeNameForGradeMatch(name)
}

function payrollEmployeeKey(store: string, name: string, employeeId?: number | null): string {
  const sid =
    employeeId != null && Number.isFinite(Number(employeeId)) ? Math.floor(Number(employeeId)) : 0
  if (sid > 0) return `${store}_#${sid}`
  return `${store}_${name}`
}

type EvalGradeType = 'kitchen' | 'service' | 'manager'
type EvalGradeEntry = { grade: string; dateVal: Date | null }
type EvalGradeMap = Record<string, Partial<Record<EvalGradeType, EvalGradeEntry>>>

function evalGradeLookupKeys(store: string, name: string): string[] {
  const s = String(store || '').trim().replace(/\s+/g, ' ')
  const n = String(name || '').trim().replace(/\s+/g, ' ')
  if (!s || !n) return []
  const nNorm = normalizeEmployeeNameForGradeMatch(n) || n
  const out = new Set<string>()
  const add = (a: string, b: string) => {
    if (!a || !b) return
    out.add(`${a}|${b}`)
    out.add(`${a.toLowerCase()}|${b.toLowerCase()}`)
  }
  add(s, n)
  add(s, nNorm)
  return Array.from(out)
}

function mergeEvalGrade(
  map: EvalGradeMap,
  store: string,
  name: string,
  type: EvalGradeType,
  grade: string,
  dateVal: Date | null
) {
  const g = String(grade || '').trim()
  if (!g) return
  for (const k of evalGradeLookupKeys(store, name)) {
    const bucket = map[k] || {}
    const prev = bucket[type]
    if (!prev || (dateVal && (!prev.dateVal || dateVal > prev.dateVal))) {
      bucket[type] = { grade: g, dateVal }
    }
    map[k] = bucket
  }
}

function pickEvalGradeBundle(map: EvalGradeMap, store: string, name: string, nick: string) {
  const keys = new Set<string>([
    ...evalGradeLookupKeys(store, name),
    ...evalGradeLookupKeys(store, normalizeEmployeeNameForGradeMatch(name)),
  ])
  const nickTrim = String(nick || '').trim()
  if (nickTrim && nickTrim !== name) {
    for (const k of evalGradeLookupKeys(store, nickTrim)) keys.add(k)
  }
  const pick = (type: EvalGradeType): string => {
    let best: EvalGradeEntry | null = null
    for (const k of keys) {
      const hit = map[k]?.[type]
      if (!hit) continue
      if (!best) {
        best = hit
        continue
      }
      const bestT = best.dateVal && !isNaN(best.dateVal.getTime()) ? best.dateVal.getTime() : 0
      const hitT = hit.dateVal && !isNaN(hit.dateVal.getTime()) ? hit.dateVal.getTime() : 0
      if (hitT >= bestT) best = hit
    }
    return best?.grade || ''
  }
  return {
    kitchenGrade: pick('kitchen'),
    serviceGrade: pick('service'),
    managerGrade: pick('manager'),
  }
}

/** store+name / store+정규화이름 양쪽 키에 걸린 승인 휴가를 한 직원 기준으로 합침(근면·결석 연동 누락 방지) */
function mergeLeaveEventsForEmployee<T extends { date: string; type: string; days: number; kind: string }>(
  byKey: Record<string, T[]>,
  store: string,
  name: string,
  employeeId?: number | null
): T[] {
  const keys = new Set<string>([payrollEmployeeKey(store, name, employeeId)])
  const sid = employeeId != null && Number.isFinite(Number(employeeId)) ? Math.floor(Number(employeeId)) : 0
  if (sid > 0) keys.add(`${store}_#${sid}`)
  keys.add(`${store}_${name}`)
  const nn = normalizeNameForSchedule(name)
  if (nn && nn !== name) keys.add(`${store}_${nn}`)
  const seen = new Set<string>()
  const out: T[] = []
  for (const k of keys) {
    for (const ev of byKey[k] || []) {
      const id = `${ev.date}|${ev.type}|${ev.days}|${ev.kind}`
      if (seen.has(id)) continue
      seen.add(id)
      out.push(ev)
    }
  }
  return out
}

/** 직원 ID → 퇴사일(인사). 근태 store_name ≠ employees.store 여도 퇴직일 이후 집계 제외 */
function buildResignByEmpId(
  empRows: { id?: number; resign_date?: unknown }[] | null
): Record<number, string> {
  const m: Record<number, string> = {}
  for (const e of empRows || []) {
    const eid = e.id != null && Number.isFinite(Number(e.id)) ? Math.floor(Number(e.id)) : 0
    if (eid <= 0) continue
    const rs = toDateStr(e.resign_date)
    if (!rs) continue
    m[eid] = rs
  }
  return m
}

/** 인사 기준 퇴사일(YYYY-MM-DD) → 근태 로그 store|name 키로 조회 */
function resignCutoffForRow(
  store: string,
  name: string,
  employeeId: number | null | undefined,
  resignByAttKey: Record<string, string>,
  resignByEmpId: Record<number, string>
): string | undefined {
  const sid =
    employeeId != null && Number.isFinite(Number(employeeId)) ? Math.floor(Number(employeeId)) : 0
  if (sid > 0) {
    if (resignByEmpId[sid]) return resignByEmpId[sid]
    const k0 = `${store}_#${sid}`
    if (resignByAttKey[k0]) return resignByAttKey[k0]
  }
  const k1 = `${store}_${name}`
  const k2 = `${store}_${normalizeNameForSchedule(name)}`
  return resignByAttKey[k1] || resignByAttKey[k2]
}

function buildResignByAttKey(
  empRows: { id?: number; store?: string; name?: string; resign_date?: unknown }[] | null
): Record<string, string> {
  const m: Record<string, string> = {}
  for (const e of empRows || []) {
    const store = String(e.store || '').trim()
    const name = String(e.name || '').trim()
    const rs = toDateStr(e.resign_date)
    if (!store || !name || !rs) continue
    const sid = e.id != null && Number.isFinite(Number(e.id)) ? Math.floor(Number(e.id)) : 0
    if (sid > 0) m[`${store}_#${sid}`] = rs
    m[`${store}_${name}`] = rs
    const nn = normalizeNameForSchedule(name)
    if (nn && nn !== name) m[`${store}_${nn}`] = rs
  }
  return m
}

/** getPayrollPreview 근태 집계와 동일: 방콕 날짜, 자정 넘김 병합, 완료 근무일만 지각·근무 반영 */
function buildAttendanceSummary(
  startStr: string,
  endStr: string,
  attRows: {
    id?: number | null
    log_at?: string
    store_name?: string
    name?: string
    employee_id?: number | null
    log_type?: string
    late_min?: number
    early_min?: number
    ot_min?: number
    break_min?: number
    status?: string
    approved?: string
  }[],
  scheduleMap: Record<string, { plan_in?: string; plan_out?: string; break_start?: string; break_end?: string; plan_in_prev_day?: boolean }>,
  resignByAttKey: Record<string, string> = {},
  resignByEmpId: Record<number, string> = {},
  adjustedEarlyLogIds: Set<number> = new Set()
): { summary: Record<string, AttSummary>; dayLines: Record<string, AttendanceDayLines> } {
  const map: Record<string, AttSummary> = {}
  const dayLines: Record<string, AttendanceDayLines> = {}
  type DayV = {
    attKey: string
    store: string
    name: string
    employeeId: number
    inMs: number | null
    outMs: number | null
    breakMin: number
    outApproved: boolean
    /** 직전 반영 퇴근 로그 status (정상(승인) + early_min 조정 판별) */
    outStatus: string
    lateMin: number
    otMin: number
    /** 퇴근 로그 ot_min null=미입력(스케줄 차이로 산정), 숫자=승인 조정값 */
    otMinExplicit: number | null
    /** 퇴근 로그 early_min: 급여 집계 시 정상(승인)이면 조퇴 면제·감액에 사용 */
    earlyMinExplicit: number | null
    /** 직전 반영 퇴근 로그 id (조퇴 0 면제의 "명시적 조정 여부" 판별용) */
    outLogId: number | null
    breakSeen: Set<string>
  }
  const byDay: Record<string, DayV> = {}

  const dayBucketKey = (dateStr: string, store: string, name: string, employeeId: number | null | undefined) => {
    const eid = employeeId != null && Number.isFinite(Number(employeeId)) ? Math.floor(Number(employeeId)) : 0
    return eid > 0 ? `${dateStr}|${store}|#${eid}` : `${dateStr}|${store}|${name}`
  }

  function addCalendarDay(dateStr: string, delta: number): string {
    const d = new Date(dateStr + 'T12:00:00')
    d.setDate(d.getDate() + delta)
    return d.toISOString().slice(0, 10)
  }

  for (const r of attRows || []) {
    const rowDate = toDateStrBangkok(r.log_at)
    const type = String(r.log_type || '').trim()
    const logAt = r.log_at || ''
    if (!rowDate) continue
    // 기간 시작일 08:59 이전 퇴근 = 직전 주기 야간근무. 새 주기에 넣으면 출근 없이 퇴근만 잡힘.
    if (rowDate === startStr && type === '퇴근' && isAttendanceOvernightClockOut(logAt)) continue
    if (rowDate < startStr) continue
    if (rowDate > endStr) {
      if (!isAttendanceOvernightClockOutAfterRangeEnd(type, logAt, rowDate, endStr)) continue
    }

    const store = String(r.store_name || '').trim()
    const name = String(r.name || '').trim()
    if (!store || !name) continue
    const employeeId =
      r.employee_id != null && Number.isFinite(Number(r.employee_id)) ? Math.floor(Number(r.employee_id)) : 0
    const attKey = payrollEmployeeKey(store, name, employeeId)
    if (!map[attKey]) {
      map[attKey] = {
        lateMin: 0,
        lateDaysOver10: 0,
        earlyMin: 0,
        otMin: 0,
        workMin: 0,
        workDays: 0,
        workDates: new Set(),
        checkInDates: new Set(),
        clockInDates: new Set(),
      }
    }

    const dayKey = dayBucketKey(rowDate, store, name, employeeId)
    if (!byDay[dayKey]) {
      byDay[dayKey] = {
        attKey,
        store,
        name,
        employeeId,
        inMs: null,
        outMs: null,
        breakMin: 0,
        outApproved: false,
        outStatus: '',
        lateMin: 0,
        otMin: 0,
        otMinExplicit: null,
        earlyMinExplicit: null,
        outLogId: null,
        breakSeen: new Set<string>(),
      }
    }
    const v = byDay[dayKey]
    const approval = String(r.approved || '').trim()
    const status = String(r.status || '').trim()
    const isApproved = approval === '승인' || approval === '승인완료'
    const needsApproval = /위치미확인|승인대기/.test(status)
    const dt = r.log_at ? new Date(r.log_at).getTime() : 0

    if (type === '출근') {
      const lateMinRow = Number(r.late_min) || 0
      const lateWaived = status === '정상(승인)'
      if (!v.inMs || dt < v.inMs) {
        v.inMs = dt
        if ((!needsApproval || isApproved) && !lateWaived) {
          v.lateMin = lateMinRow
        } else {
          v.lateMin = 0
        }
      }
    } else if (type === '퇴근') {
      const logAtStr = r.log_at || ''
      const prevDayKey = dayBucketKey(addCalendarDay(rowDate, -1), store, name, employeeId)
      const prev = byDay[prevDayKey]
      const applyClockOut = (target: (typeof byDay)[string]) => {
        if (!target.outMs || dt > target.outMs) {
          target.outMs = dt
          // break_min은 휴식종료 누적만 반영(근태 getAttendanceRecordsAdmin과 동일). 퇴근 행 값으로 덮으면 휴식 합(예: 85분)이 사라져 조퇴·OT가 틀어짐.
          target.outApproved = clockOutCountsForPayroll(r.approved, r.status)
          const stOut = String(r.status || '').trim()
          target.outStatus = stOut
          target.outLogId =
            (r as { id?: unknown }).id != null && Number.isFinite(Number((r as { id?: unknown }).id))
              ? Math.floor(Number((r as { id?: unknown }).id))
              : null
          const rawOt = (r as { ot_min?: unknown }).ot_min
          target.otMin = Number(rawOt) || 0
          const otParsed =
            rawOt != null &&
            (typeof rawOt !== 'string' || rawOt.trim() !== '') &&
            Number.isFinite(Number(rawOt))
              ? Number(rawOt)
              : null
          target.otMinExplicit = otParsed
          const rawEarly = (r as { early_min?: unknown }).early_min
          const rawEarlyNum =
            rawEarly != null &&
            (typeof rawEarly !== 'string' || rawEarly.trim() !== '') &&
            Number.isFinite(Number(rawEarly))
              ? clampNonNegativeMinutes(Number(rawEarly))
              : null
          const hasEarlyAdjustment =
            target.outLogId != null &&
            target.outLogId > 0 &&
            adjustedEarlyLogIds.has(target.outLogId)
          target.earlyMinExplicit = resolveEarlyExplicitForPayroll({
            outApproved: target.outApproved,
            outStatus: stOut,
            rawEarlyNum,
            hasEarlyAdjustment,
          })
        }
      }
      if (
        shouldAttachClockOutToOpenPreviousShift({
          clockOutIso: logAtStr,
          todayInIso: v.inMs != null ? new Date(v.inMs).toISOString() : null,
          prevInIso: prev?.inMs != null ? new Date(prev.inMs).toISOString() : null,
          prevOutIso: prev?.outMs != null ? new Date(prev.outMs).toISOString() : null,
        }) &&
        prev
      ) {
        applyClockOut(prev)
      } else {
        applyClockOut(v)
      }
    } else if (type === '휴식종료') {
      const prevDayKeyBr = dayBucketKey(addCalendarDay(rowDate, -1), store, name, employeeId)
      const prevBr = byDay[prevDayKeyBr]
      const breakTarget =
        shouldAttachClockOutToOpenPreviousShift({
          clockOutIso: logAt,
          todayInIso: v.inMs != null ? new Date(v.inMs).toISOString() : null,
          prevInIso: prevBr?.inMs != null ? new Date(prevBr.inMs).toISOString() : null,
          prevOutIso: prevBr?.outMs != null ? new Date(prevBr.outMs).toISOString() : null,
        }) && prevBr
          ? prevBr
          : v
      const breakLogKey = `${String(logAt).slice(0, 19)}|${Number(r.break_min) || 0}`
      if (!breakTarget.breakSeen.has(breakLogKey)) {
        breakTarget.breakSeen.add(breakLogKey)
        breakTarget.breakMin += Number(r.break_min) || 0
      }
    }
  }

  for (const [dayKey, v] of Object.entries(byDay).sort(([a], [b]) => a.localeCompare(b))) {
    const shouldCarryOutToPrev =
      v.outMs != null && (v.inMs == null || (v.inMs != null && v.outMs < v.inMs))
    if (shouldCarryOutToPrev) {
      const parts = dayKey.split('|')
      const rowDate = parts[0]
      const prevKey = dayBucketKey(addCalendarDay(rowDate, -1), v.store, v.name, v.employeeId)
      const prev = byDay[prevKey]
      if (prev && prev.inMs != null && prev.outMs == null) {
        prev.outMs = v.outMs
        prev.breakMin += v.breakMin
        prev.outApproved = v.outApproved
        prev.outStatus = v.outStatus
        prev.otMin = v.otMin
        prev.otMinExplicit = v.otMinExplicit
        prev.earlyMinExplicit = v.earlyMinExplicit
        prev.outLogId = v.outLogId
        v.outMs = null
        v.breakMin = 0
        v.outApproved = false
        v.outStatus = ''
        v.otMin = 0
        v.otMinExplicit = null
        v.earlyMinExplicit = null
        v.outLogId = null
      }
    }
  }

  // 스케줄 대비 '출석' 판정: 완료 근무일뿐 아니라 출근만 찍힌 날도 결석에서 제외(퇴근 승인 대기 등)
  for (const [dayKey, v] of Object.entries(byDay)) {
    const parts = dayKey.split('|')
    const rowDate = parts[0]
    const attKey = v.attKey
    if (!rowDate || rowDate < startStr || rowDate > endStr) continue
    const resignEnd = resignCutoffForRow(v.store, v.name, v.employeeId, resignByAttKey, resignByEmpId)
    if (resignEnd && rowDate > resignEnd) continue
    if (v.inMs == null) continue
    if (!map[attKey]) {
      map[attKey] = {
        lateMin: 0,
        lateDaysOver10: 0,
        earlyMin: 0,
        otMin: 0,
        workMin: 0,
        workDays: 0,
        workDates: new Set(),
        checkInDates: new Set(),
        clockInDates: new Set(),
      }
    }
    map[attKey].clockInDates.add(rowDate)
  }

  for (const [dayKey, v] of Object.entries(byDay)) {
    const parts = dayKey.split('|')
    const rowDate = parts[0]
    const attKey = v.attKey
    if (!rowDate || rowDate < startStr || rowDate > endStr) continue
    const resignEnd = resignCutoffForRow(v.store, v.name, v.employeeId, resignByAttKey, resignByEmpId)
    if (resignEnd && rowDate > resignEnd) continue

    const complete = v.inMs != null && v.outMs != null && v.outApproved && v.outMs > v.inMs
    if (!complete) continue

    if (!map[attKey]) {
      map[attKey] = {
        lateMin: 0,
        lateDaysOver10: 0,
        earlyMin: 0,
        otMin: 0,
        workMin: 0,
        workDays: 0,
        workDates: new Set(),
        checkInDates: new Set(),
        clockInDates: new Set(),
      }
    }
    if (v.inMs != null) {
      map[attKey].checkInDates!.add(rowDate)
    }
    if (!dayLines[attKey]) {
      dayLines[attKey] = { late: [], early: [], ot: [] }
    }

    const spanWork = Math.max(0, Math.floor((v.outMs! - v.inMs!) / 60000) - v.breakMin)
    const sch = resolveScheduleForEmployeeDay(rowDate, v.store, v.employeeId, v.name, scheduleMap, spanWork, 'payroll')
    const plannedWorkMin = sch
      ? plannedWorkMinutesFromPlans(
          String(sch.plan_in || ''),
          String(sch.plan_out || ''),
          String(sch.break_start || ''),
          String(sch.break_end || ''),
          !!sch.plan_in_prev_day
        )
      : 0
    const plannedBreakMin = sch
      ? plannedBreakMinutesFromPlans(String(sch.break_start || ''), String(sch.break_end || ''))
      : 0
    const minWork = netWorkMinutesFromSpan({
      inMs: v.inMs!,
      outMs: v.outMs!,
      clockedBreakMin: v.breakMin,
      plannedBreakMin,
    })
    map[attKey].workMin += minWork
    const diffMin = plannedWorkMin > 0 ? Math.round(minWork - plannedWorkMin) : 0
    // 출근 지각 분은 일일 순근무 차이(diff)와 무관하게 집계(연장과 상쇄하지 않음)
    const dayLateMin = v.lateMin || 0
    map[attKey].lateMin += dayLateMin
    if (dayLateMin >= LATE_HALF_DAY_MIN) {
      map[attKey].lateDaysOver10 = (map[attKey].lateDaysOver10 || 0) + 1
    }
    // 조퇴: 스케줄 대비 부족분. 퇴근이 정상(승인)이고 DB early_min이 있으면 근태 조정 반영(0이면 면제, 상한은 산정 부족분).
    const dayEarlyMin = computeDayEarlyMinutes({
      plannedWorkMin,
      diffMin,
      outApproved: v.outApproved,
      outStatus: String(v.outStatus || ''),
      earlyMinExplicit: v.earlyMinExplicit,
    })
    const diffBasedOt = Math.max(0, diffMin)
    const otRaw =
      plannedWorkMin > 0
        ? diffMin < 0
          ? 0
          : diffBasedOt
        : v.otMinExplicit != null
          ? Math.max(0, v.otMinExplicit)
          : Number(v.otMin) || 0
    const otCounted = otMinutesForPayroll(otRaw)
    map[attKey].otMin += otCounted
    map[attKey].earlyMin += dayEarlyMin
    map[attKey].workDays += 1
    map[attKey].workDates!.add(rowDate)

    if (dayLateMin > 0) dayLines[attKey].late.push({ date: rowDate, minutes: dayLateMin })
    const earlyM = dayEarlyMin
    if (earlyM > 0) dayLines[attKey].early.push({ date: rowDate, minutes: earlyM })
    if (otRaw > 0 || otCounted > 0) {
      dayLines[attKey].ot.push({ date: rowDate, rawMin: otRaw, countedMin: otCounted })
    }
  }

  return { summary: map, dayLines }
}

export interface PayrollCalcRow {
  id: string
  month: string
  store: string
  name: string
  employeeId?: number
  employeeCode?: string
  dept: string
  role: string
  kitchenGrade?: string
  serviceGrade?: string
  managerGrade?: string
  salary: number
  posAllow: number
  hazAllow: number
  diligenceAllow: number
  birthBonus: number
  holidayPay: number
  holidayWorkDays: number
  splBonus: number
  /** 매장 매출 구간 보너스 (자동) */
  salesBonus: number
  /** 일정표 성과수당 (연동 ON일 때만 금액 반영) */
  dutyPerformanceAllow: number
  /** 연동 OFF일 때 참고용 계산액 */
  dutyPerformanceWouldPay?: number
  dutyScore?: number
  dutyGrade?: string
  ot15: number
  ot20: number
  ot30: number
  otAmt: number
  lateMin: number
  lateDed: number
  earlyMin: number
  earlyDed: number
  sso: number
  /** SSO 산정 기준 임금(기본급·시급제 월 환산) */
  ssoBase?: number
  /** 당월 총지급(수당·OT·지각공제 등 반영) — ค่าจ้างที่จ่ายจริง 후보 */
  ssoGrossWage?: number
  /** 1,650·연도 상한 적용 후 5% 산정 기준 */
  ssoContributableWage?: number
  /** 인사 마스터 SSO 공제 제외 */
  ssoExempt?: boolean
  /** 인사 id_number (신분증 번호, 엑셀 citizen_id 등에 사용) */
  idNumber?: string
  /** 인사 name_title (คำนำหน้า) */
  nameTitle?: string
  /** 인사 sso_number — SSO 가입자/증 번호(공식 양식 ประจำตัวผู้ประกันตน) */
  ssoMemberNo?: string
  /** 생년월일 YYYY-MM-DD */
  dateOfBirth?: string
  /** 입사일 YYYY-MM-DD */
  joinDate?: string
  /** 퇴사일 YYYY-MM-DD */
  resignDate?: string
  /** 태국 ม.33 일반: 고용주 부담금 = 본인 부담금(각 5%) */
  employerSso?: number
  tax: number
  otherDed: number
  netPay: number
  status: string
  /** 급여 계산 직후 산출 근거 (DB 저장 없음) */
  calcExplain?: PayrollCalcExplain
}

export async function GET(request: NextRequest) {
  const headers = new Headers()
  headers.set('Access-Control-Allow-Origin', '*')
  const authResult = await requireAuth(request, 'manager')
  if (authResult.errorResponse) {
    authResult.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
    return authResult.errorResponse
  }
  const { auth } = authResult
  const payrollGate = forbidUnlessAdminPayroll(auth, headers)
  if (payrollGate) return payrollGate
  const tenantScope = await resolveSaasTenantScope({ auth })
  if (isSaasTenantQueryBlocked(tenantScope, 'employees')) {
    return NextResponse.json({ success: true, list: [] }, { headers })
  }

  const { searchParams } = new URL(request.url)
  const monthStr = String(searchParams.get('month') || searchParams.get('monthStr') || '').trim()
  let storeFilter = String(searchParams.get('storeFilter') || searchParams.get('store') || '').trim()
  const userStore = (auth.store || '').trim()
  const userRole = (auth.role || '').toLowerCase()
  const allowedStores =
    (Array.isArray(auth.allowedStores) ? auth.allowedStores : [])
      .map((s) => String(s || '').trim())
      .filter(Boolean)
      .concat(userStore)
  const isScopedRole =
    !isOfficeRole(userRole) && !isAccountingRole(userRole) &&
    (userRole.includes('manager') || userRole.includes('franchisee'))
  if (isScopedRole) {
    if (storeFilter && storeFilter !== 'All' && storeFilter !== '전체') {
      const allowed = allowedStores.some((s) => storesMatchForGradeLookup(s, storeFilter))
      if (!allowed) {
        return NextResponse.json(
          { success: false, msg: '허용되지 않은 매장 접근입니다.' },
          { status: 403, headers }
        )
      }
    } else {
      const fallbackStore = String(allowedStores[0] || '').trim()
      if (!fallbackStore) {
        return NextResponse.json({ success: false, msg: '매장 접근 권한이 없습니다.' }, { status: 403, headers })
      }
      storeFilter = fallbackStore
    }
  }

  if (!monthStr || monthStr.length < 7) {
    return NextResponse.json(
      { success: false, msg: '조회할 월(yyyy-MM)을 선택해주세요.' },
      { status: 400, headers }
    )
  }

  const normMonth = monthStr.slice(0, 7)
  const isAll = !storeFilter || storeFilter === 'All' || storeFilter === '전체'
  const isOffice = isOfficePayrollStoreFilter(storeFilter)
  const payrollAuth = await resolveCanManageOfficePayrollAuth(auth)
  const canSeeOffice = payrollAuth.canManageOfficePayroll === true

  if (isOffice && !canSeeOffice) {
    return NextResponse.json({ success: true, list: [] }, { headers })
  }

  try {
    const cyclePeriod = await resolvePayrollPeriodForMonth(normMonth, tenantScope)
    const startStr = cyclePeriod.start || `${normMonth}-01`
    const endStr = cyclePeriod.end || startStr
    const { startISO } = bangkokDateRangeToUtc(startStr, endStr)
    const logEndISOExclusive = attendanceOvernightOutFetchEndExclusiveUtcIso(endStr)

    // attendance_allowance·sso_exempt 미적용 DB는 후보 순으로 내려가며 조회 (42703 등)
    const empPayrollSelectCandidatesBase = [
      // name_title·sso_number 포함 (미배포 DB는 아래 블록으로 폴백)
      'id,store,name,job,role,grade,sal_type,sal_amt,position_allowance,haz_allow,attendance_allowance,birth,join_date,resign_date,id_number,name_title,sso_number,sso_exempt',
      'id,store,name,job,role,grade,sal_type,sal_amt,position_allowance,haz_allow,attendance_allowance,birth,join_date,resign_date,id_number,name_title,sso_number',
      'id,store,name,job,role,grade,sal_type,sal_amt,position_allowance,haz_allow,birth,join_date,resign_date,id_number,name_title,sso_number,sso_exempt',
      'id,store,name,job,role,grade,sal_type,sal_amt,position_allowance,haz_allow,birth,join_date,resign_date,id_number,name_title,sso_number',
      'id,store,name,job,role,sal_type,sal_amt,position_allowance,haz_allow,attendance_allowance,birth,join_date,resign_date,id_number,name_title,sso_number,sso_exempt',
      'id,store,name,job,role,sal_type,sal_amt,position_allowance,haz_allow,attendance_allowance,birth,join_date,resign_date,id_number,name_title,sso_number',
      'id,store,name,job,role,sal_type,sal_amt,position_allowance,haz_allow,birth,join_date,resign_date,id_number,name_title,sso_number,sso_exempt',
      'id,store,name,job,role,sal_type,sal_amt,position_allowance,haz_allow,birth,join_date,resign_date,id_number,name_title,sso_number',
      'id,store,name,job,role,grade,sal_type,sal_amt,position_allowance,haz_allow,attendance_allowance,birth,join_date,resign_date,name_title,sso_number,sso_exempt',
      'id,store,name,job,role,grade,sal_type,sal_amt,position_allowance,haz_allow,attendance_allowance,birth,join_date,resign_date,name_title,sso_number',
      'id,store,name,job,role,grade,sal_type,sal_amt,position_allowance,haz_allow,birth,join_date,resign_date,name_title,sso_number,sso_exempt',
      'id,store,name,job,role,grade,sal_type,sal_amt,position_allowance,haz_allow,birth,join_date,resign_date,name_title,sso_number',
      'id,store,name,job,role,sal_type,sal_amt,position_allowance,haz_allow,attendance_allowance,birth,join_date,resign_date,name_title,sso_number,sso_exempt',
      'id,store,name,job,role,sal_type,sal_amt,position_allowance,haz_allow,attendance_allowance,birth,join_date,resign_date,name_title,sso_number',
      'id,store,name,job,role,sal_type,sal_amt,position_allowance,haz_allow,birth,join_date,resign_date,name_title,sso_number,sso_exempt',
      'id,store,name,job,role,sal_type,sal_amt,position_allowance,haz_allow,birth,join_date,resign_date,name_title,sso_number',
      // id_number·name_title·sso_number 미배포 DB
      'id,store,name,job,role,grade,sal_type,sal_amt,position_allowance,haz_allow,attendance_allowance,birth,join_date,resign_date,id_number,sso_exempt',
      'id,store,name,job,role,grade,sal_type,sal_amt,position_allowance,haz_allow,attendance_allowance,birth,join_date,resign_date,id_number',
      'id,store,name,job,role,grade,sal_type,sal_amt,position_allowance,haz_allow,birth,join_date,resign_date,id_number,sso_exempt',
      'id,store,name,job,role,grade,sal_type,sal_amt,position_allowance,haz_allow,birth,join_date,resign_date,id_number',
      'id,store,name,job,role,sal_type,sal_amt,position_allowance,haz_allow,attendance_allowance,birth,join_date,resign_date,id_number,sso_exempt',
      'id,store,name,job,role,sal_type,sal_amt,position_allowance,haz_allow,attendance_allowance,birth,join_date,resign_date,id_number',
      'id,store,name,job,role,sal_type,sal_amt,position_allowance,haz_allow,birth,join_date,resign_date,id_number,sso_exempt',
      'id,store,name,job,role,sal_type,sal_amt,position_allowance,haz_allow,birth,join_date,resign_date,id_number',
      'id,store,name,job,role,grade,sal_type,sal_amt,position_allowance,haz_allow,attendance_allowance,birth,join_date,resign_date,sso_exempt',
      'id,store,name,job,role,grade,sal_type,sal_amt,position_allowance,haz_allow,attendance_allowance,birth,join_date,resign_date',
      'id,store,name,job,role,grade,sal_type,sal_amt,position_allowance,haz_allow,birth,join_date,resign_date,sso_exempt',
      'id,store,name,job,role,grade,sal_type,sal_amt,position_allowance,haz_allow,birth,join_date,resign_date',
      'id,store,name,job,role,sal_type,sal_amt,position_allowance,haz_allow,attendance_allowance,birth,join_date,resign_date,sso_exempt',
      'id,store,name,job,role,sal_type,sal_amt,position_allowance,haz_allow,attendance_allowance,birth,join_date,resign_date',
      'id,store,name,job,role,sal_type,sal_amt,position_allowance,haz_allow,birth,join_date,resign_date,sso_exempt',
      'id,store,name,job,role,sal_type,sal_amt,position_allowance,haz_allow,birth,join_date,resign_date',
    ]
    const empPayrollSelectCandidates = [
      ...empPayrollSelectCandidatesBase.map((s) => s.replace(/^id,/, 'id,employee_code,')),
      ...empPayrollSelectCandidatesBase,
    ]
    type EmpRowPayroll = {
      id?: number
      employee_code?: string | null
      store?: string
      name?: string
      job?: string
      role?: string
      grade?: string
      sal_type?: string
      sal_amt?: number
      position_allowance?: number
      haz_allow?: number
      attendance_allowance?: number | null
      birth?: string
      join_date?: string
      resign_date?: string
      sso_exempt?: boolean | null
      id_number?: string | null
      name_title?: string | null
      sso_number?: string | null
    }
    let empRows: EmpRowPayroll[] | null = null
    let empLoadErr: unknown = null
    for (const sel of empPayrollSelectCandidates) {
      try {
        empRows = (await supabaseSelectFilter('employees', appendSaasTenantFilter('id=gt.0', tenantScope, 'employees'), {
          order: 'id.asc',
          select: sel,
        })) as EmpRowPayroll[] | null
        empLoadErr = null
        break
      } catch (e) {
        empLoadErr = e
      }
    }
    if (empLoadErr) throw empLoadErr

    const hazEvalRules = await loadPayrollHazEvalGradeRules()
    const dutyScoreRules = await loadPayrollDutyScoreRules()
    const empIdsForDuty = (empRows || [])
      .map((e) => (e.id != null && Number.isFinite(Number(e.id)) ? Math.floor(Number(e.id)) : 0))
      .filter((id) => id > 0)
    let dutyScoresByEmp = new Map<
      number,
      Awaited<ReturnType<typeof loadDailyPlanScoresByEmployeeIds>> extends Map<number, infer V> ? V : never
    >()
    try {
      dutyScoresByEmp = await loadDailyPlanScoresByEmployeeIds({
        start: startStr,
        end: endStr,
        employeeIds: empIdsForDuty,
        auth: authResult.auth,
      })
    } catch (dutyErr) {
      console.warn(
        'getPayrollCalc duty scores:',
        dutyErr instanceof Error ? dutyErr.message : dutyErr
      )
    }
    const evalGradeMap: EvalGradeMap = {}
    for (const evalType of ['kitchen', 'service', 'manager'] as const) {
      const evalRows = (await supabaseSelectFilterAllPages(
        'evaluation_results',
        postgrestEvalTypeInFilter(evalType),
        {
          order: EVAL_RESULTS_ORDER,
          select: 'store_name,employee_name,final_grade,eval_date',
          pageSize: 8000,
          maxRows: 40_000,
        }
      )) as { store_name?: string; employee_name?: string; final_grade?: string; eval_date?: string }[]
      for (const row of evalRows || []) {
        const st = String(row.store_name || '').trim().replace(/\s+/g, ' ')
        const nm = String(row.employee_name || '').trim().replace(/\s+/g, ' ')
        const gr = String(row.final_grade || '').trim()
        if (!st || !nm || !gr) continue
        const d = row.eval_date ? new Date(row.eval_date) : null
        mergeEvalGrade(evalGradeMap, st, nm, evalType, gr, d && !isNaN(d.getTime()) ? d : null)
      }
    }

    const attLogBase = `log_at=gte.${encodeURIComponent(startISO)}&log_at=lt.${encodeURIComponent(logEndISOExclusive)}`
    const pullAtt = (select: string) =>
      selectWithSaasTenantFallback('attendance_logs', tenantScope, attLogBase, (scoped) =>
        supabaseSelectFilterAllPages('attendance_logs', scoped, {
          order: 'log_at.asc',
          select,
          pageSize: 2500,
          maxRows: 120000,
        })
      )
    const loadAttRows = async () => {
      try {
        return (await pullAtt(ATTENDANCE_LOG_PAYROLL_COLS)) as {
          id?: number | null
          log_at?: string
          store_name?: string
          name?: string
          employee_id?: number | null
          log_type?: string
          late_min?: number
          early_min?: number
          ot_min?: number
          break_min?: number
          status?: string
          approved?: string
        }[]
      } catch (e) {
        const em = e instanceof Error ? e.message : String(e)
        if (!/employee_id|employee_code|42703|column/i.test(em)) throw e
        return (await pullAtt(ATTENDANCE_LOG_PAYROLL_COLS_NO_CODE)) as {
          id?: number | null
          log_at?: string
          store_name?: string
          name?: string
          employee_id?: number | null
          log_type?: string
          late_min?: number
          early_min?: number
          ot_min?: number
          break_min?: number
          status?: string
          approved?: string
        }[]
      }
    }
    const schBase = `schedule_date=gte.${startStr}&schedule_date=lte.${endStr}`
    const pullSch = (select: string) =>
      selectWithSaasTenantFallback('schedules', tenantScope, schBase, (scoped) =>
        supabaseSelectFilterAllPages('schedules', scoped, {
          order: 'schedule_date.asc',
          select,
          pageSize: 2500,
          maxRows: 120000,
        })
      )
    const loadScheduleRows = async () => {
      try {
        return (await pullSch(
          'schedule_date,store_name,name,employee_id,plan_in,plan_out,break_start,break_end,plan_in_prev_day'
        )) as {
          schedule_date?: string
          store_name?: string
          name?: string
          employee_id?: number | null
          plan_in?: string
          plan_out?: string
          break_start?: string
          break_end?: string
          plan_in_prev_day?: boolean
        }[]
      } catch (e) {
        const em = e instanceof Error ? e.message : String(e)
        if (!/employee_id|42703|column/i.test(em)) throw e
        return (await pullSch(
          'schedule_date,store_name,name,plan_in,plan_out,break_start,break_end,plan_in_prev_day'
        )) as {
          schedule_date?: string
          store_name?: string
          name?: string
          employee_id?: number | null
          plan_in?: string
          plan_out?: string
          break_start?: string
          break_end?: string
          plan_in_prev_day?: boolean
        }[]
      }
    }
    const leaveBase = `leave_date=gte.${startStr}&leave_date=lte.${endStr}`
    const pullLeave = (select: string) =>
      selectWithSaasTenantFallback('leave_requests', tenantScope, leaveBase, (scoped) =>
        supabaseSelectFilter('leave_requests', scoped, {
          order: 'leave_date.asc',
          limit: 1000,
          select,
        })
      )
    const loadLeaveRows = async () => {
      try {
        return (await pullLeave('store,name,leave_date,type,status,employee_id')) as {
          store?: string
          name?: string
          leave_date?: string
          type?: string
          status?: string
          employee_id?: number | null
        }[] | null
      } catch (e) {
        const em = e instanceof Error ? e.message : String(e)
        if (!/employee_id|42703|column/i.test(em)) throw e
        return (await pullLeave('store,name,leave_date,type,status')) as {
          store?: string
          name?: string
          leave_date?: string
          type?: string
          status?: string
          employee_id?: number | null
        }[] | null
      }
    }

    const holidayYears = [...new Set([
      parseInt(startStr.slice(0, 4), 10),
      parseInt(endStr.slice(0, 4), 10),
    ])].filter((y) => Number.isFinite(y) && y > 0)
    const holidayYearFilter =
      holidayYears.length <= 1
        ? `year=eq.${holidayYears[0] || parseInt(normMonth.slice(0, 4), 10)}`
        : `year=in.(${holidayYears.join(',')})`

    const [attRows, phRows, leaveRows, scheduleRows] = await Promise.all([
      loadAttRows(),
      supabaseSelectFilter('public_holidays', holidayYearFilter, { order: 'date.asc' }) as Promise<{ date?: string }[] | null>,
      loadLeaveRows(),
      loadScheduleRows(),
    ])
    const adjustedEarlyLogIds = new Set<number>()
    const attLogIds = Array.from(
      new Set(
        (attRows || [])
          .map((r) => (r.id != null && Number.isFinite(Number(r.id)) ? Math.floor(Number(r.id)) : 0))
          .filter((n) => n > 0)
      )
    )
    if (attLogIds.length > 0) {
      const chunkSize = 180
      for (let i = 0; i < attLogIds.length; i += chunkSize) {
        const chunk = attLogIds.slice(i, i + chunkSize)
        try {
          const rows = (await supabaseSelectFilter('attendance_log_adjustments', `attendance_log_id=in.(${chunk.join(',')})&metric=eq.early_min`, {
            select: 'attendance_log_id',
            limit: 5000,
          })) as { attendance_log_id?: number | null }[]
          for (const row of rows || []) {
            const lid =
              row.attendance_log_id != null && Number.isFinite(Number(row.attendance_log_id))
                ? Math.floor(Number(row.attendance_log_id))
                : 0
            if (lid > 0) adjustedEarlyLogIds.add(lid)
          }
        } catch (e) {
          const em = e instanceof Error ? e.message : String(e)
          // 운영 전환 중(테이블 미생성)에는 조용히 폴백
          if (!/attendance_log_adjustments|42P01|relation/i.test(em)) throw e
          break
        }
      }
    }
    const scheduleMap: Record<string, { plan_in?: string; plan_out?: string; break_start?: string; break_end?: string; plan_in_prev_day?: boolean }> = {}
    for (const s of scheduleRows || []) {
      const d = scheduleDateKey(s.schedule_date as string | Date)
      const store = String(s.store_name || '').trim()
      const nm = String(s.name || '').trim()
      if (!d || !store || !nm) continue
      const sid = s.employee_id != null && Number.isFinite(Number(s.employee_id)) ? Math.floor(Number(s.employee_id)) : 0
      if (sid > 0) {
        scheduleMap[`${d}|${store}|#${sid}`] = s
      }
      scheduleMap[`${d}|${store}|${nm}`] = s
      const nmNorm = normalizeNameForSchedule(nm)
      if (nmNorm && nmNorm !== nm) {
        scheduleMap[`${d}|${store}|${nmNorm}`] = s
      }
    }

    const resignByAttKey = buildResignByAttKey(empRows)
    const resignByEmpId = buildResignByEmpId(empRows)
    const { summary: attSummary, dayLines: attDayLines } = buildAttendanceSummary(
      startStr,
      endStr,
      attRows || [],
      scheduleMap,
      resignByAttKey,
      resignByEmpId,
      adjustedEarlyLogIds
    )
    const firstDay = new Date(normMonth + '-01')
    const targetMonth = firstDay.getMonth()
    const year = firstDay.getFullYear()

    // 휴가 집계: 무급휴가 일수, 유급휴가(연차/병가) 일수 (store_name별)
    const empMap: Record<string, { join_date?: string }> = {}
    const empById: Record<number, { store?: string; name?: string; join_date?: string }> = {}
    for (const e of empRows || []) {
      const s = String(e.store || '').trim()
      const n = String(e.name || '').trim()
      if (s && n) empMap[s + '_' + n] = e
      const eid = e.id != null && Number.isFinite(Number(e.id)) ? Math.floor(Number(e.id)) : 0
      if (eid > 0) {
        empById[eid] = e
        empMap[`${s}_#${eid}`] = e
      }
    }
    const unpaidLeaveDaysMap: Record<string, number> = {}
    const paidLeaveDaysMap: Record<string, number> = {}
    type LeaveEvt = { date: string; type: string; days: number; note: string; kind: 'paid' | 'unpaid' }
    const leaveEventsByKey: Record<string, LeaveEvt[]> = {}
    for (const lr of leaveRows || []) {
      if (String(lr.status || '').trim() !== '승인') continue
      let store = String(lr.store || '').trim()
      let name = String(lr.name || '').trim()
      const leaveEmpId =
        lr.employee_id != null && Number.isFinite(Number(lr.employee_id)) ? Math.floor(Number(lr.employee_id)) : 0
      if (leaveEmpId > 0 && empById[leaveEmpId]) {
        store = String(empById[leaveEmpId].store || '').trim() || store
        name = String(empById[leaveEmpId].name || '').trim() || name
      }
      const type = String(lr.type || '').trim()
      const dateStr = toDateStr(lr.leave_date)
      if (!store || !name || !dateStr || dateStr < startStr || dateStr > endStr) continue
      const key = payrollEmployeeKey(store, name, leaveEmpId)
      const days = /반차|half/i.test(type) ? 0.5 : 1
      const emp = leaveEmpId > 0 ? empById[leaveEmpId] ?? empMap[key] ?? null : empMap[key] ?? null
      const isAnnualType = /연차|반차|annual|half/i.test(type)
      const underOneYear = isAnnualType && !hasOneYearTenureAsOf(emp, dateStr)

      const note = underOneYear ? '입사 1년 미만 연차·반차 → 무급 처리' : ''
      const isUnpaid = /무급|unpaid/i.test(type) || underOneYear
      const evt: LeaveEvt = { date: dateStr, type, days, note, kind: isUnpaid ? 'unpaid' : 'paid' }
      const leaveKeys = new Set<string>([key, `${store}_${name}`])
      if (leaveEmpId > 0) leaveKeys.add(`${store}_#${leaveEmpId}`)
      const nameNorm = normalizeNameForSchedule(name)
      if (nameNorm && nameNorm !== name) leaveKeys.add(`${store}_${nameNorm}`)
      for (const lk of leaveKeys) {
        if (!leaveEventsByKey[lk]) leaveEventsByKey[lk] = []
        leaveEventsByKey[lk].push(evt)
      }

      if (isUnpaid) {
        unpaidLeaveDaysMap[key] = (unpaidLeaveDaysMap[key] || 0) + days
      } else if (/연차|반차|병가|annual|half|sick|ลากิจ|lakij/i.test(type)) {
        paidLeaveDaysMap[key] = (paidLeaveDaysMap[key] || 0) + days
      }
    }

    // 해당 주기 평일 수 (공휴일 제외) - 결석 산정용
    const holidaySet = new Set<string>()
    if (phRows && phRows.length > 0) {
      for (const r of phRows) {
        const d = toDateStr(r.date)
        if (d && d >= startStr && d <= endStr) holidaySet.add(d)
      }
    } else {
      for (const y of holidayYears) {
        for (const h of DEFAULT_HOLIDAYS) {
          const d = `${y}${h.date}`
          if (d >= startStr && d <= endStr) holidaySet.add(d)
        }
      }
    }

    const scheduleWorkDatesByKey: Record<string, Set<string>> = {}
    for (const s of scheduleRows || []) {
      const d = scheduleDateKey(s.schedule_date as string | Date)
      const store = String(s.store_name || '').trim()
      const name = String(s.name || '').trim()
      const pIn = String(s.plan_in || '').trim()
      const pOut = String(s.plan_out || '').trim()
      if (!d || !store || !name) continue
      if (!pIn || !pOut) continue
      const sid = s.employee_id != null && Number.isFinite(Number(s.employee_id)) ? Math.floor(Number(s.employee_id)) : 0
      const nameNorm = normalizeNameForSchedule(name)
      const keys = new Set<string>([`${store}_${name}`])
      if (sid > 0) keys.add(`${store}_#${sid}`)
      if (nameNorm && nameNorm !== name) keys.add(`${store}_${nameNorm}`)
      for (const key of keys) {
        if (!scheduleWorkDatesByKey[key]) scheduleWorkDatesByKey[key] = new Set<string>()
        scheduleWorkDatesByKey[key].add(d)
      }
    }

    const empYmd = (v: unknown): string => {
      if (v == null || v === '') return ''
      const s = typeof v === 'string' ? v.trim() : String(v).trim()
      return s ? s.slice(0, 10) : ''
    }

    const list: PayrollCalcRow[] = []
    try {
      await syncNoticeUnreadAllowanceExclusionsForMonth(normMonth)
    } catch (syncErr) {
      console.warn(
        'notice unread allowance auto-sync skipped:',
        syncErr instanceof Error ? syncErr.message : String(syncErr)
      )
    }
    const allowanceExclusionKeys = await loadAllowanceExclusionKeysForMonth(normMonth)

    const storeCodesForBonus = Array.from(
      new Set(
        (empRows || [])
          .map((e) => String(e.store || '').trim())
          .filter((s) => s && !isOfficeStore(s))
      )
    )
    let salesBonusSettingsByStore = new Map<
      string,
      import('@/lib/sales-bonus/types').StoreSalesBonusSettings
    >()
    let salesBonusSalesByStore = new Map<string, number>()
    try {
      // 매출 보너스: 급여 주기(26~25)가 아니라 달력월 전체 집계 (지급일은 설정/급여일 연동)
      const { resolveSalesBonusCalendarPeriod } = await import('@/lib/sales-bonus/period')
      const bonusPeriod = resolveSalesBonusCalendarPeriod(normMonth, 0)
      const bonusCtx = await loadSalesBonusContextForPayroll({
        startStr: bonusPeriod.start || startStr,
        endStr: bonusPeriod.end || endStr,
        storeCodes: storeCodesForBonus,
        request,
        tenantScope,
      })
      salesBonusSettingsByStore = bonusCtx.settingsByStore
      salesBonusSalesByStore = bonusCtx.salesByStore
    } catch (bonusErr) {
      console.warn(
        'getPayrollCalc sales bonus context:',
        bonusErr instanceof Error ? bonusErr.message : bonusErr
      )
    }

    for (const e of empRows || []) {
      const store = String(e.store || '').trim()
      const name = String(e.name || '').trim()
      if (!name) continue
      const employeeId = e.id != null && Number.isFinite(Number(e.id)) ? Math.floor(Number(e.id)) : 0
      const employeeCodeRaw = String(e.employee_code || '').trim().toUpperCase()
      const employeeCode = employeeCodeRaw.replace(/[^A-Z0-9]/g, '').slice(0, 5)

      let include = false
      if (isAll) {
        if (canSeeOffice) include = true
        else if (!isOfficeStore(store)) include = true
      } else {
        if (isOffice) include = isOfficeStore(store)
        else include = store === storeFilter
      }
      if (!include) continue

      const dept = String(e.job || '').trim()
      const role = String(e.role || '').trim()
      const gradeBundle = pickEvalGradeBundle(evalGradeMap, store, name, String((e as { nick?: string }).nick || ''))
      const kitchenGrade = gradeBundle.kitchenGrade
      const serviceGrade = gradeBundle.serviceGrade
      const managerGrade = gradeBundle.managerGrade
      const isDirectorRole = role.toLowerCase().includes('director')
      const salType = String(e.sal_type || 'Monthly').trim().toLowerCase()
      const isHourly = /시급|hourly|hour|part-time|part time/.test(salType)
      const salAmt = Number(e.sal_amt) || 0
      const posAllow = e.position_allowance != null ? Number(e.position_allowance) : 0
      let posAllowAmount = posAllow
      const hazAllowPerDay = e.haz_allow != null ? Number(e.haz_allow) : 0
      const joinDate = e.join_date ? new Date(e.join_date) : new Date()
      const birth = e.birth ? new Date(e.birth) : null
      const workYears = (firstDay.getTime() - joinDate.getTime()) / (1000 * 60 * 60 * 24 * 365)
      const birthBonus = birth && birth.getMonth() === targetMonth && workYears >= 1 ? 500 : 0
      const joinDateStr = toDateStr(e.join_date)
      const resignDateStr = toDateStr((e as { resign_date?: unknown }).resign_date)

      const empId = e.id != null && Number.isFinite(Number(e.id)) ? Math.floor(Number(e.id)) : 0
      const attKey = payrollEmployeeKey(store, name, empId)
      const scheduleExpectedDates = new Set<string>()
      const scheduleLookupKeys = new Set<string>([attKey, `${store}_${normalizeNameForSchedule(name)}`])
      if (empId > 0) scheduleLookupKeys.add(`${store}_#${empId}`)
      let hasScheduleInPayrollMonth = false
      for (const lk of scheduleLookupKeys) {
        const raw = scheduleWorkDatesByKey[lk]
        if (!raw || raw.size === 0) continue
        for (const ds of raw) {
          if (ds >= startStr && ds <= endStr) {
            if (!joinDateStr || ds >= joinDateStr) {
              if (!resignDateStr || ds <= resignDateStr) hasScheduleInPayrollMonth = true
            }
          }
          if (joinDateStr && ds < joinDateStr) continue
          if (resignDateStr && ds > resignDateStr) continue
          scheduleExpectedDates.add(ds)
        }
      }
      const attForEligibility = attSummary[attKey]
      const hasAttendanceInPayrollMonth = Boolean(
        attForEligibility &&
          ((attForEligibility.workDays ?? 0) > 0 ||
            (attForEligibility.workDates?.size ?? 0) > 0 ||
            (attForEligibility.checkInDates?.size ?? 0) > 0 ||
            (attForEligibility.clockInDates?.size ?? 0) > 0)
      )
      if (
        !isEmployeePayrollEligibleForMonth({
          joinYmd: joinDateStr,
          resignYmd: resignDateStr,
          periodStart: startStr,
          periodEnd: endStr,
          hasAttendanceInMonth: hasAttendanceInPayrollMonth,
          hasScheduleInMonth: hasScheduleInPayrollMonth,
        })
      ) {
        continue
      }
      const hasScheduleBasis = scheduleExpectedDates.size > 0
      let expectedWorkDaysForEmp = 0
      if (hasScheduleBasis) {
        expectedWorkDaysForEmp = scheduleExpectedDates.size
      } else {
        for (const dateStr of iterBangkokYmdInclusive(startStr, endStr)) {
          const dayOfWeek = getDayOfWeekBangkok(dateStr)
          if (joinDateStr && dateStr < joinDateStr) continue
          if (resignDateStr && dateStr > resignDateStr) continue
          if (holidaySet.has(dateStr)) continue
          if (isOfficeStore(store)) {
            if (dayOfWeek !== 0 && dayOfWeek !== 6) expectedWorkDaysForEmp++
          } else {
            if (dayOfWeek !== 0) expectedWorkDaysForEmp++
          }
        }
      }
      const calendarWorkDaysFullMonth = countExpectedWorkDaysInRange(
        startStr,
        endStr,
        holidaySet,
        store,
        joinDateStr,
        null
      )
      const calendarWorkDaysThroughResign =
        resignDateStr && resignDateStr >= startStr && resignDateStr <= endStr
          ? countExpectedWorkDaysInRange(
              startStr,
              endStr,
              holidaySet,
              store,
              joinDateStr,
              resignDateStr
            )
          : calendarWorkDaysFullMonth
      const inMonthResign =
        !!resignDateStr && resignDateStr >= startStr && resignDateStr <= endStr
      /** 월급제: 퇴사일 이후는 달력상 예정근무에서 제외한 일수로만 기본급·일당 분모 통일(스케줄 유무와 무관) */
      const effectiveExpectedWorkDays =
        !isHourly && inMonthResign && calendarWorkDaysFullMonth > 0
          ? calendarWorkDaysThroughResign
          : expectedWorkDaysForEmp

      const att = attSummary[attKey] || {
        lateMin: 0,
        lateDaysOver10: 0,
        earlyMin: 0,
        otMin: 0,
        workMin: 0,
        workDays: 0,
        workDates: new Set<string>(),
        checkInDates: new Set<string>(),
        clockInDates: new Set<string>(),
      }
      const lateMin = att.lateMin
      const lateDaysOver10 = att.lateDaysOver10 || 0
      const earlyMin = att.earlyMin || 0
      const otMin = att.otMin
      const workMin = att.workMin
      const workDays = att.workDays
      const workDates = att.workDates || new Set<string>()
      const checkInDates = att.checkInDates || new Set<string>()
      const clockInDatesSet = att.clockInDates || new Set<string>()
      const presentDates = new Set<string>([...workDates, ...checkInDates, ...clockInDatesSet])

      const otLinesForEmp = attDayLines[attKey]?.ot || []
      const lateLinesForEmp = attDayLines[attKey]?.late || []
      const earlyLinesForEmp = attDayLines[attKey]?.early || []
      let salary: number
      let lateDed: number
      let earlyDed: number
      let otAmt: number
      if (isHourly) {
        salary = salAmt > 0 && workMin > 0 ? Math.floor((workMin / 60) * salAmt) : 0
        lateDed = 0
        earlyDed = 0
        if (salAmt > 0) {
          for (const l of lateLinesForEmp) {
            if (l.minutes > 0) lateDed += Math.floor((l.minutes / 60) * salAmt)
          }
          for (const el of earlyLinesForEmp) {
            if (el.minutes > 0) earlyDed += Math.floor((el.minutes / 60) * salAmt)
          }
        }
        otAmt = 0
        if (salAmt > 0) {
          for (const ol of otLinesForEmp) {
            if (ol.countedMin > 0) {
              otAmt += Math.floor((ol.countedMin / 60) * salAmt * OT_MULTIPLIER)
            }
          }
        }
      } else {
        // 월급제: 급여월 내 퇴사 시 항상 달력 예정근무 비율로 기본급·직책수당 일할(퇴사일 당일까지 포함, 이후 제외)
        let salaryMonthly = salAmt
        posAllowAmount = posAllow
        if (salAmt > 0 && inMonthResign && calendarWorkDaysFullMonth > 0) {
          if (calendarWorkDaysThroughResign > 0) {
            const ratio = calendarWorkDaysThroughResign / calendarWorkDaysFullMonth
            salaryMonthly = Math.floor(salAmt * ratio)
            posAllowAmount = Math.floor(posAllow * ratio)
          } else {
            salaryMonthly = 0
            posAllowAmount = 0
          }
        }
        salary = salaryMonthly
        const hourlyLateEarly = LATE_DED_HOURS_BASE > 0 && salary ? salary / LATE_DED_HOURS_BASE : 0
        lateDed = 0
        earlyDed = 0
        if (hourlyLateEarly > 0) {
          for (const l of lateLinesForEmp) {
            if (l.minutes > 0) lateDed += Math.floor((l.minutes / 60) * hourlyLateEarly)
          }
          for (const el of earlyLinesForEmp) {
            if (el.minutes > 0) earlyDed += Math.floor((el.minutes / 60) * hourlyLateEarly)
          }
        }
        const hourlyForOt = MONTHLY_OT_HOURS_BASE > 0 && salary ? salary / MONTHLY_OT_HOURS_BASE : 0
        otAmt = 0
        if (hourlyForOt > 0) {
          for (const ol of otLinesForEmp) {
            if (ol.countedMin > 0) {
              otAmt += Math.floor((ol.countedMin / 60) * hourlyForOt * OT_MULTIPLIER)
            }
          }
        }
      }
      // 매장 직원: 10분 이상 지각 3번 이상 → 반차(0.5일) 급여 삭감
      const expectedWorkDaysForDed = effectiveExpectedWorkDays
      if (!isOfficeStore(store) && lateDaysOver10 >= LATE_HALF_DAY_COUNT && salary > 0 && expectedWorkDaysForDed > 0) {
        const dailyRate = salary / expectedWorkDaysForDed
        lateDed += Math.floor(dailyRate * 0.5)
      }

      let holidayWorkDays = 0
      for (const d of workDates) {
        if (holidaySet.has(d)) holidayWorkDays++
      }

      const isKitchen = isKitchenJobForPayroll(dept)
      const empGrade = String((e as EmpRowPayroll).grade || '').trim()
      const evalGradeForHaz = kitchenGrade || empGrade
      const hazAllow = hazAllowEligibleWithEvalGrade(
        isKitchen,
        hazAllowPerDay,
        workDays,
        evalGradeForHaz,
        hazEvalRules
      )
        ? Math.floor(workDays * hazAllowPerDay)
        : 0

      // 월 기본급·시급 근무시간에 해당 일의 통상 임금이 이미 포함되므로, 공휴일 가산은 일당(또는 8h분) 1회분만
      let holidayPay = 0
      if (holidayWorkDays > 0) {
        if (isHourly && salAmt > 0) holidayPay = Math.floor(holidayWorkDays * 8 * salAmt)
        else if (salary > 0) holidayPay = Math.floor((salary / 30) * holidayWorkDays)
      }

      // 무급 휴가 + 결석 공제 (월급제만, 시급제는 미근무일 이미 급여 없음)
      const leaveEventsRaw = mergeLeaveEventsForEmployee(leaveEventsByKey, store, name, empId)
      const leaveEvents =
        resignDateStr && resignDateStr >= startStr && resignDateStr <= endStr
          ? leaveEventsRaw.filter((x) => x.date <= resignDateStr)
          : leaveEventsRaw
      const unpaidLeaveDays = leaveEvents.filter((x) => x.kind === 'unpaid').reduce((s, x) => s + x.days, 0)
      const paidLeaveDaysFromEvents = leaveEvents.filter((x) => x.kind === 'paid').reduce((s, x) => s + x.days, 0)
      const paidLeaveDateSet = new Set(leaveEvents.filter((x) => x.kind === 'paid').map((x) => x.date))
      const unpaidLeaveDateSet = new Set(leaveEvents.filter((x) => x.kind === 'unpaid').map((x) => x.date))
      // 매출 보너스: 병가·연차/휴가·ลากิจ만 결근 면제 (무급·무단은 패널티)
      const salesBonusExcusedLeaveDateSet = new Set(
        leaveEvents.filter((x) => isSalesBonusExcusedLeaveType(x.type)).map((x) => x.date)
      )
      const expectedWorkDays = effectiveExpectedWorkDays
      const absenceDateList: string[] = []
      if (hasScheduleBasis) {
        for (const ds of Array.from(scheduleExpectedDates).sort()) {
          if (presentDates.has(ds)) continue
          if (paidLeaveDateSet.has(ds) || unpaidLeaveDateSet.has(ds)) continue
          absenceDateList.push(ds)
        }
      } else {
        const rawAbsenceDays = Math.max(0, expectedWorkDays - workDays - paidLeaveDaysFromEvents)
        if (rawAbsenceDays > 0) {
          for (const ds of iterBangkokYmdInclusive(startStr, endStr)) {
            const dow = getDayOfWeekBangkok(ds)
            if (joinDateStr && ds < joinDateStr) continue
            if (resignDateStr && ds > resignDateStr) continue
            if (holidaySet.has(ds)) continue
            if (isOfficeStore(store)) {
              if (dow === 0 || dow === 6) continue
            } else {
              if (dow === 0) continue
            }
            if (presentDates.has(ds)) continue
            if (paidLeaveDateSet.has(ds) || unpaidLeaveDateSet.has(ds)) continue
            absenceDateList.push(ds)
          }
        }
      }
      // 출퇴근 0건이면 집계 미연동·키 불일치와 무근무를 구분할 수 없어 자동 '결석' 공제는 하지 않음(무급휴가는 leave만)
      const absenceDays = workDays === 0 ? 0 : absenceDateList.length
      // 매출 보너스 패널티: 병가·연차/휴가·ลากิจ 제외, 주휴(스케줄 없음) 제외, 무급·노쇼 차감. 출근 0건이면 0
      let salesBonusAbsenceDays = 0
      if (workDays > 0 && hasScheduleBasis) {
        for (const ds of Array.from(scheduleExpectedDates).sort()) {
          if (presentDates.has(ds)) continue
          if (salesBonusExcusedLeaveDateSet.has(ds)) continue
          salesBonusAbsenceDays += 1
        }
      } else if (workDays > 0) {
        // 스케줄 키 불일치 시: 급여 결석 + 무급일 (면제휴가는 absenceDateList에 이미 없음)
        salesBonusAbsenceDays = absenceDays + Math.floor(unpaidLeaveDays)
      }
      const salesBonusSettings =
        salesBonusSettingsByStore.get(store) || defaultStoreSalesBonusSettings(store)
      const storeSalesTotal = resolveSalesTotalForStore(salesBonusSalesByStore, store)
      const salesBonusResult = isOfficeStore(store)
        ? null
        : computePersonSalesBonus({
            enabled: salesBonusSettings.enabled,
            salesTotal: storeSalesTotal,
            tiers: salesBonusSettings.tiers,
            employeeId,
            doubleBonusEmployeeId: salesBonusSettings.doubleBonusEmployeeId,
            managerMultiplier: salesBonusSettings.managerMultiplier,
            staffMultiplier: salesBonusSettings.staffMultiplier,
            absenceDays: salesBonusAbsenceDays,
            absencePenaltyPctPerDay: salesBonusSettings.absencePenaltyPctPerDay,
          })
      const salesBonusRaw = salesBonusResult?.finalAmount ?? 0
      // 태국 관행: 일급 = 월급 ÷ 당월 근무일수. 금액은 상세(일별·휴가 건별 floor) 합과 표시 일치
      const dailyRate = expectedWorkDays > 0 ? salary / expectedWorkDays : 0
      let unpaidAbsenceDed = 0
      if (!isHourly && salary > 0 && expectedWorkDays > 0 && dailyRate > 0) {
        const unpaidEvts = leaveEvents.filter((x) => x.kind === 'unpaid')
        for (const lv of unpaidEvts) {
          unpaidAbsenceDed += Math.floor(dailyRate * lv.days)
        }
        if (workDays > 0 && absenceDateList.length > 0) {
          unpaidAbsenceDed += Math.floor(dailyRate) * absenceDateList.length
        }
      }

      const rawDiligenceCfg = (e as { attendance_allowance?: unknown }).attendance_allowance
      const diligenceCfg =
        rawDiligenceCfg == null || rawDiligenceCfg === ''
          ? 500
          : Math.max(0, Math.floor(Number(rawDiligenceCfg)))
      const diligentEligible =
        !isDirectorRole &&
        diligenceCfg > 0 &&
        workDays > 0 &&
        leaveEvents.length === 0 &&
        absenceDays === 0 &&
        unpaidLeaveDays === 0 &&
        lateMin === 0 &&
        earlyMin === 0 &&
        lateDaysOver10 < LATE_HALF_DAY_COUNT
      const diligenceAllowRaw = diligentEligible ? diligenceCfg : 0
      const noticeUnreadPenalty = hasAllowanceExclusion(
        allowanceExclusionKeys,
        store,
        name
      )

      const dutyScoreRow = employeeId > 0 ? dutyScoresByEmp.get(employeeId) : undefined
      const hasDutyPlans = !!(dutyScoreRow && dutyScoreRow.planDays > 0 && dutyScoreRow.eligible > 0)
      const dutyGrade = (dutyScoreRow?.grade || null) as DailyPlanScoreGrade | null
      const dutyWouldPay =
        hasDutyPlans && dutyGrade
          ? dutyAllowAmount(dutyScoreRules.allowBase, dutyGrade, dutyScoreRules.multipliers)
          : 0
      let dutyPerformanceAllow = 0
      if (dutyScoreRules.enabled && hasDutyPlans) {
        dutyPerformanceAllow = dutyWouldPay
      }
      let diligenceAllowAfterDuty = diligenceAllowRaw
      const dutyDiligenceBlocked =
        dutyScoreRules.enabled &&
        hasDutyPlans &&
        !dutyScorePassesDiligenceGate(
          true,
          dutyGrade,
          dutyScoreRules.diligenceMinGrade,
          dutyScoreRules.diligenceGate
        )
      if (dutyDiligenceBlocked) diligenceAllowAfterDuty = 0

      let posAllowFinal = posAllowAmount
      let hazAllowFinal = hazAllow
      let diligenceAllow = diligenceAllowAfterDuty
      let salesBonus = salesBonusRaw
      let birthBonusFinal = birthBonus
      if (noticeUnreadPenalty) {
        posAllowFinal = 0
        hazAllowFinal = 0
        diligenceAllow = 0
        salesBonus = 0
        birthBonusFinal = 0
        dutyPerformanceAllow = 0
      }

      const income =
        salary +
        posAllowFinal +
        hazAllowFinal +
        diligenceAllow +
        birthBonusFinal +
        holidayPay +
        salesBonus +
        dutyPerformanceAllow +
        otAmt
      const ssoExempt = isEmployeeSsoExemptFlag((e as EmpRowPayroll).sso_exempt)
      const ssoBase = ssoContributionBaseWage(isHourly, salAmt, salary)
      const ssoGrossWage = grossWageBeforeSSO({
        salary,
        posAllow: posAllowFinal,
        hazAllow: hazAllowFinal,
        diligenceAllow,
        birthBonus: birthBonusFinal,
        holidayPay,
        salesBonus,
        dutyPerformanceAllow,
        otAmt,
        lateDed,
        earlyDed,
        unpaidAbsenceDed,
      })
      const ssoContributableWage = ssoExempt ? 0 : ssoContributableWageBaht(ssoGrossWage, year)
      const sso = ssoExempt ? 0 : calcSSO(ssoGrossWage, year)
      const wht = resolvePayrollWithholdingTax({
        ssoExempt,
        monthlyGrossBeforeSso: ssoGrossWage,
        monthlySso: sso,
      })
      const tax = wht.tax
      const deduct = lateDed + earlyDed + sso + tax + unpaidAbsenceDed
      const netPay = Math.max(0, income - deduct)
      const ot15 = Math.round((otMin / 60) * 10) / 10
      const explain: PayrollCalcExplain = {
        salary: [],
        posAllow: [],
        hazAllow: [],
        diligenceAllow: [],
        birthBonus: [],
        holidayPay: [],
        splBonus: [],
        salesBonus: [],
        dutyPerformanceAllow: [],
        ot: [],
        lateEarly: [],
        sso: [],
        tax: [],
        otherDed: [],
      }
      if (noticeUnreadPenalty) {
        explain.salesBonus.push({
          reason: '매출 보너스 제외',
          detail: '공지 미확인 패널티(수당·보너스 제외)',
          amount: 0,
        })
      } else if (salesBonusResult) {
        for (const line of salesBonusResult.explain) {
          explain.salesBonus.push({
            reason: line.reason,
            detail: line.detail,
            amount: line.amount,
          })
        }
      }

      explain.salary.push({
        reason: isHourly ? '시급제 기본급' : '월급제 기본급',
        detail: isHourly
          ? `근무 ${Math.round((workMin / 60) * 10) / 10}시간 × 시급 ${Math.floor(salAmt)}`
          : (() => {
              const inR =
                resignDateStr &&
                resignDateStr >= startStr &&
                resignDateStr <= endStr &&
                salAmt > 0 &&
                calendarWorkDaysFullMonth > 0
              if (!inR) return `인사 등록 월급 ${Math.floor(salAmt)}`
              const pN = calendarWorkDaysThroughResign
              const pD = calendarWorkDaysFullMonth
              if (pN < pD)
                return `퇴사 ${resignDateStr} 반영 일할 (달력 예정근무 ${pN}/${pD}일, 등록 월급 ${Math.floor(salAmt)})`
              if (pN === 0)
                return `퇴사 ${resignDateStr} — 해당 월 달력 예정근무 0일 (등록 월급 ${Math.floor(salAmt)})`
              return `퇴사 ${resignDateStr} 해당월 만근에 해당 (달력 예정 ${pD}일, 등록 월급 ${Math.floor(salAmt)})`
            })(),
        amount: salary,
      })
      if (noticeUnreadPenalty) {
        explain.posAllow.push({
          reason: '직책수당 제외',
          detail: '공지 미확인 패널티(수당·보너스 제외)',
          amount: 0,
        })
        explain.hazAllow.push({
          reason: '위험수당 제외',
          detail: '공지 미확인 패널티(수당·보너스 제외)',
          amount: 0,
        })
        explain.diligenceAllow.push({
          reason: '근면수당 제외',
          detail: '공지 미확인 패널티(수당·보너스 제외)',
          amount: 0,
        })
        explain.birthBonus.push({
          reason: '생일 보너스 제외',
          detail: '공지 미확인 패널티(수당·보너스 제외)',
          amount: 0,
        })
      } else {
      if (posAllowAmount > 0) {
        explain.posAllow.push({
          reason: '직책수당',
          detail: '인사 정보의 월 고정 수당',
          amount: posAllowAmount,
        })
      }
      if (hazAllow > 0) {
        const sortedWorkDates = Array.from(workDates).sort()
        const hazDailyAmt = hazAllowPerDay > 0 ? Math.floor(hazAllowPerDay) : 0
        for (const d of sortedWorkDates) {
          explain.hazAllow.push({
            date: d,
            reason: '주방 위험수당',
            detail: '근무 1일분',
            amount: hazDailyAmt,
          })
        }
        explain.hazAllow.push({
          reason: '위험수당 합계',
          detail: `${workDays}일 × ${Math.floor(hazAllowPerDay)}`,
          amount: hazAllow,
        })
      } else if (
        isKitchen &&
        hazAllowPerDay > 0 &&
        workDays > 0 &&
        hazEvalRules.requireEvalGrade &&
        !employeeMeetsMinEvalLetterGrade(evalGradeForHaz, hazEvalRules.minEvalGrade)
      ) {
        explain.hazAllow.push({
          reason: '위험수당 미지급',
          detail: `평가등급 ${hazEvalRules.minEvalGrade} 이상 필요 (현재: ${evalGradeForHaz || '미등록'})`,
          amount: 0,
        })
      }

      if (diligenceAllowRaw > 0) {
        explain.diligenceAllow.push({
          reason: '근면수당',
          detail: '해당 월 휴가 미사용(유급·무급 승인 건 포함), 지각·조퇴·결석 없음',
          amount: diligenceAllowRaw,
        })
      } else if (diligenceCfg > 0 && !isDirectorRole && workDays > 0) {
        const missReason = leaveEvents.length > 0
          ? '승인 휴가 사용(유급·무급 포함)'
          : unpaidLeaveDays > 0 || absenceDays > 0
            ? '무급휴가 또는 결석'
            : lateMin > 0 || earlyMin > 0 || lateDaysOver10 >= LATE_HALF_DAY_COUNT
              ? '지각·조퇴 또는 반차 공제 대상'
              : '조건 미충족'
        explain.diligenceAllow.push({
          reason: '근면수당 미지급',
          detail: missReason,
          amount: 0,
        })
      }
      if (dutyDiligenceBlocked && diligenceAllowRaw > 0) {
        explain.diligenceAllow.push({
          reason: '근면수당 미지급',
          detail: `일정 등급 미달로 근면수당 제외 (일정 등급 ${dutyGrade} < 최소 ${dutyScoreRules.diligenceMinGrade})`,
          amount: 0,
        })
      }
      }

      if (noticeUnreadPenalty) {
        explain.dutyPerformanceAllow.push({
          reason: '일정 성과수당 제외',
          detail: '공지 미확인 패널티(일정 성과수당 제외)',
          amount: 0,
        })
      } else if (!dutyScoreRules.enabled) {
        explain.dutyPerformanceAllow.push({
          reason: '일정 성과 연동 꺼짐',
          detail: hasDutyPlans
            ? `급여 규칙에서 연동을 켠 뒤에만 지급됩니다. 참고 금액 ${dutyWouldPay} · 등급 ${dutyGrade || '-'} · 점수 ${dutyScoreRow?.score ?? 0}`
            : '해당 기간 일정표 없음 — 성과수당·근면 게이트 제외',
          amount: 0,
        })
      } else if (!hasDutyPlans) {
        explain.dutyPerformanceAllow.push({
          reason: '일정 성과수당 제외',
          detail: '해당 기간 일정표 없음 — 성과수당·근면 게이트 제외',
          amount: 0,
        })
      } else if (dutyPerformanceAllow > 0) {
        const pct = dutyScoreRules.multipliers[dutyGrade as DailyPlanScoreGrade] ?? 0
        explain.dutyPerformanceAllow.push({
          reason: '일정 성과수당',
          detail: `점수 ${dutyScoreRow?.score ?? 0} · 등급 ${dutyGrade} · 기준 ${dutyScoreRules.allowBase}×${pct}%`,
          amount: dutyPerformanceAllow,
        })
      } else {
        explain.dutyPerformanceAllow.push({
          reason: '일정 성과수당',
          detail: `점수 ${dutyScoreRow?.score ?? 0} · 등급 ${dutyGrade} · 배율 0%`,
          amount: 0,
        })
      }

      if (!noticeUnreadPenalty && birthBonusFinal > 0 && birth) {
        const mm = String(birth.getMonth() + 1).padStart(2, '0')
        const dd = String(birth.getDate()).padStart(2, '0')
        explain.birthBonus.push({
          date: `${year}-${mm}-${dd}`,
          reason: '생일 보너스',
          detail: '근속 1년 이상',
          amount: birthBonusFinal,
        })
      }

      const holidayWorkDates = Array.from(workDates).filter((d) => holidaySet.has(d)).sort()
      if (holidayPay > 0) {
        const perHoliday =
          isHourly && salAmt > 0
            ? Math.floor(8 * salAmt)
            : (salary > 0 ? Math.floor(salary / 30) : 0)
        for (const d of holidayWorkDates) {
          explain.holidayPay.push({
            date: d,
            reason: '공휴일 근무수당',
            detail: isHourly ? '시급제 8시간분' : '월급제 일당 1회분',
            amount: perHoliday,
          })
        }
        explain.holidayPay.push({
          reason: '공휴일 수당 합계',
          detail: `${holidayWorkDays}일`,
          amount: holidayPay,
        })
      }

      const otBaseHourly =
        isHourly
          ? salAmt
          : (MONTHLY_OT_HOURS_BASE > 0 && salary > 0 ? salary / MONTHLY_OT_HOURS_BASE : 0)
      const otLines = attDayLines[attKey]?.ot || []
      for (const otLine of otLines) {
        const dayAmt =
          otLine.countedMin > 0 && otBaseHourly > 0
            ? Math.floor((otLine.countedMin / 60) * otBaseHourly * OT_MULTIPLIER)
            : 0
        explain.ot.push({
          date: otLine.date,
          reason: otLine.countedMin > 0 ? '연장근무(1.5배)' : '연장근무 미인정',
          detail:
            otLine.countedMin > 0
              ? `${otLine.countedMin}분 (${(otLine.countedMin / 60).toFixed(2)}시간) 반영`
              : `${otLine.rawMin}분 (최소 ${OT_PAYROLL_MIN_MINUTES}분 미만)`,
          minutes: otLine.countedMin,
          amount: dayAmt,
        })
      }
      if (otAmt > 0 || otLines.length > 0) {
        explain.ot.push({
          reason: 'OT 합계',
          detail: `${otMin}분 (${(otMin / 60).toFixed(2)}시간)`,
          minutes: otMin,
          amount: otAmt,
        })
      }

      const lateEarlyHourly =
        isHourly
          ? salAmt
          : (LATE_DED_HOURS_BASE > 0 && salary > 0 ? salary / LATE_DED_HOURS_BASE : 0)
      const lateLines = attDayLines[attKey]?.late || []
      for (const l of lateLines) {
        explain.lateEarly.push({
          date: l.date,
          reason: '지각 공제',
          detail: `${l.minutes}분`,
          minutes: l.minutes,
          amount: lateEarlyHourly > 0 ? Math.floor((l.minutes / 60) * lateEarlyHourly) : 0,
        })
      }
      const earlyLines = attDayLines[attKey]?.early || []
      for (const eLine of earlyLines) {
        explain.lateEarly.push({
          date: eLine.date,
          reason: '조퇴 공제',
          detail: `${eLine.minutes}분`,
          minutes: eLine.minutes,
          amount: lateEarlyHourly > 0 ? Math.floor((eLine.minutes / 60) * lateEarlyHourly) : 0,
        })
      }
      if (!isOfficeStore(store) && lateDaysOver10 >= LATE_HALF_DAY_COUNT && salary > 0 && expectedWorkDaysForDed > 0) {
        explain.lateEarly.push({
          reason: '반차 공제',
          detail: `10분 이상 지각 ${lateDaysOver10}회`,
          amount: Math.floor((salary / expectedWorkDaysForDed) * 0.5),
        })
      }
      if (lateDed > 0 || earlyDed > 0) {
        explain.lateEarly.push({
          reason: '지각/조퇴 공제 합계',
          detail: `지각 ${lateMin}분, 조퇴 ${earlyMin}분`,
          amount: lateDed + earlyDed,
        })
      }

      const unpaidLeaves = leaveEvents.filter((x) => x.kind === 'unpaid')
      for (const lv of unpaidLeaves) {
        explain.otherDed.push({
          date: lv.date,
          reason: '무급휴가',
          detail: `${lv.type}${lv.note ? ` (${lv.note})` : ''}`,
          amount: dailyRate > 0 ? Math.floor(dailyRate * lv.days) : 0,
        })
      }
      if (!isHourly && absenceDays > 0) {
        for (const ad of absenceDateList) {
          explain.otherDed.push({
            date: ad,
            reason: '결석 공제',
            detail: '무급 결석 1일',
            amount: dailyRate > 0 ? Math.floor(dailyRate) : 0,
          })
        }
      }
      if (unpaidAbsenceDed > 0) {
        explain.otherDed.push({
          reason: '기타 공제 합계',
          detail: `무급휴가 ${unpaidLeaveDays}일 + 결석 ${absenceDays}일`,
          amount: unpaidAbsenceDed,
        })
      }

      explain.sso.push({
        reason: 'SSO(사회보험) 공제',
        detail: ssoExempt
          ? '인사 설정: SSO 공제 제외 (미가입 등)'
          : `총지급 ${fmtMoney(ssoGrossWage)} → 산정기준 ${fmtMoney(ssoContributableWage)} × 5% (1,650·상한·50สต. 반올림)`,
        amount: sso,
      })
      explain.tax.push({
        reason: wht.form === 'PND3' ? '원천징수세(3%)' : '원천징수세(PND1)',
        detail:
          wht.form === 'PND3'
            ? `SSO 제외 대상: 과세기준 ${fmtMoney(ssoGrossWage)} × 3%`
            : (() => {
                const b = breakdownPayrollPnd1Withholding(ssoGrossWage, sso)
                if (b.monthlyTax <= 0) {
                  return 'SSO 적용(PND1): 과세표준 미달 — 월 원천세 0'
                }
                return `SSO 적용(PND1): 총지급 ${fmtMoney(ssoGrossWage)} − SSO ${fmtMoney(sso)}, 연간 과세표준 ${fmtMoney(b.annualTaxableNet)} → 월 ${fmtMoney(b.monthlyTax)}`
              })(),
        amount: tax,
      })

      const idNumRaw = (e as EmpRowPayroll).id_number != null ? String((e as EmpRowPayroll).id_number).trim() : ''
      const idDigits = idNumRaw.replace(/\D/g, '')
      const nameTitle =
        (e as EmpRowPayroll).name_title != null ? String((e as EmpRowPayroll).name_title).trim() : ''
      const ssoMemRaw =
        (e as EmpRowPayroll).sso_number != null ? String((e as EmpRowPayroll).sso_number).trim() : ''

      list.push({
        id: employeeId > 0 ? `${normMonth}_${store}_${employeeId}` : normMonth + '_' + store + '_' + name,
        month: normMonth,
        store,
        name,
        ...(employeeId > 0 ? { employeeId } : {}),
        ...(employeeCode ? { employeeCode } : {}),
        dept,
        role,
        ...(kitchenGrade ? { kitchenGrade } : {}),
        ...(serviceGrade ? { serviceGrade } : {}),
        ...(managerGrade ? { managerGrade } : {}),
        salary,
        posAllow: posAllowFinal,
        hazAllow: hazAllowFinal,
        diligenceAllow,
        birthBonus: birthBonusFinal,
        holidayPay,
        holidayWorkDays,
        splBonus: 0,
        salesBonus,
        dutyPerformanceAllow,
        ...(!dutyScoreRules.enabled && dutyWouldPay > 0
          ? { dutyPerformanceWouldPay: dutyWouldPay }
          : {}),
        ...(hasDutyPlans
          ? { dutyScore: dutyScoreRow?.score, dutyGrade: dutyGrade || undefined }
          : {}),
        ot15,
        ot20: 0,
        ot30: 0,
        otAmt,
        lateMin,
        lateDed,
        earlyMin,
        earlyDed,
        sso,
        ssoBase,
        ssoGrossWage,
        ssoContributableWage,
        ssoExempt,
        ...(idDigits ? { idNumber: idDigits.length === 13 ? idDigits : idNumRaw } : {}),
        ...(nameTitle ? { nameTitle } : {}),
        ...(ssoMemRaw ? { ssoMemberNo: ssoMemRaw } : {}),
        dateOfBirth: empYmd((e as EmpRowPayroll).birth),
        joinDate: empYmd((e as EmpRowPayroll).join_date),
        resignDate: empYmd((e as EmpRowPayroll).resign_date),
        employerSso: ssoExempt ? 0 : sso,
        tax,
        otherDed: unpaidAbsenceDed,
        netPay,
        status: '대기',
        calcExplain: explain,
      })
    }

    list.sort((a, b) => (a.store !== b.store ? a.store.localeCompare(b.store) : a.name.localeCompare(b.name)))
    return NextResponse.json(
      {
        success: true,
        list,
        period: {
          start: startStr,
          end: endStr,
          payYmd: cyclePeriod.payYmd,
          isTransitionShort: cyclePeriod.isTransitionShort,
          isLegacy: cyclePeriod.isLegacy,
        },
      },
      { headers }
    )
  } catch (e) {
    const errMsg = e instanceof Error ? e.message : String(e)
    const errStack = e instanceof Error ? e.stack : ''
    console.error('getPayrollCalc:', errMsg, errStack)
    return NextResponse.json(
      { success: false, msg: '급여 계산 중 오류가 발생했습니다.', detail: errMsg },
      { status: 500, headers }
    )
  }
}
