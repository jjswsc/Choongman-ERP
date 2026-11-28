/**
 * 일정표 이력 조회 — 기간·권한·매장으로 걸러 항목을 받은 뒤 순수 함수로 집계.
 * 출근 기록이 없으면 근무 밖 판정은 일정표 shift 로 떨어지고, 그것도 없으면 건너뛴다.
 */
import 'server-only'

import { addBangkokCalendarDays, getBangkokStartOfDayUtcIso } from '@/lib/bangkok-time'
import {
  DAILY_PLAN_HISTORY_MAX_PLANS,
  DAILY_PLAN_HISTORY_NEEDS_STORE_PLANS,
  buildDailyPlanHistory,
  pairAttendanceSessions,
  planMatchesStore,
  type AttendancePunch,
  type AttendanceSession,
  type HistoryBuild,
  type HistoryItemInput,
  type HistoryPlanInput,
  type HistorySummary,
} from '@/lib/daily-plan-history'
import {
  canViewDailyPlan,
  dailyPlanScopeFilter,
  loadTravelMinutesByTemplate,
  normalizePlanItemRow,
  normalizePlanRow,
  travelMinutesOfPlan,
  type DailyPlanScope,
} from '@/lib/daily-plan-server'
import { selectWithSaasTenantFallback, type SaasTenantScope } from '@/lib/saas-tenant-scope'
import { supabaseSelectFilterAllPages } from '@/lib/supabase-server'

const PLAN_SELECT =
  'id,plan_date,employee_id,employee_name,employee_store,role_scope,position,store_name,route_stores,shift_in,shift_out,status,template_id'
const ITEM_SELECT =
  'id,plan_id,source,status,title,store_name,est_minutes,actual_minutes,started_at,finished_at,time_slot,sort_order,delegated_to_employee_id'

const EMPTY_SUMMARY: HistorySummary = {
  assigned: 0,
  completed: 0,
  completionRate: 0,
  late: 0,
  missed: 0,
  suspicious: 0,
  actualMinutes: 0,
  estMinutes: 0,
}

export type DailyPlanHistoryQuery = {
  needsStore: boolean
  tooMany: boolean
  truncated: boolean
  attendanceAvailable: boolean
  skippedNoWindow: number
  storeOptions: string[]
  storeAvgRate: number
  summary: HistorySummary
  employees: HistoryBuild['employees']
  detail: HistoryBuild['detail']
}

function emptyQuery(storeOptions: string[] = []): DailyPlanHistoryQuery {
  return {
    needsStore: false,
    tooMany: false,
    truncated: false,
    attendanceAvailable: true,
    skippedNoWindow: 0,
    storeOptions,
    storeAvgRate: 0,
    summary: { ...EMPTY_SUMMARY },
    employees: [],
    detail: null,
  }
}

async function selectPages(
  table: string,
  filter: string,
  select: string,
  maxRows: number,
  tenant: SaasTenantScope | null
): Promise<Record<string, unknown>[]> {
  const run = (f: string) =>
    supabaseSelectFilterAllPages(table, f, {
      select,
      order: 'id.asc',
      pageSize: 4000,
      maxRows,
    }) as Promise<Record<string, unknown>[]>
  if (!tenant) return run(filter)
  return selectWithSaasTenantFallback(table, tenant, filter, run)
}

function collectStores(plans: HistoryPlanInput[]): string[] {
  const seen = new Map<string, string>()
  const add = (raw: string) => {
    const t = String(raw || '').trim()
    if (!t) return
    const key = t.toLowerCase()
    if (!seen.has(key)) seen.set(key, t)
  }
  for (const p of plans) {
    add(p.storeName)
    add(p.employeeStore)
    for (const s of p.routeStores) add(s)
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b))
}

function toItem(row: Record<string, unknown>): HistoryItemInput {
  const it = normalizePlanItemRow(row)
  return {
    id: it.id,
    source: it.source,
    status: it.status,
    title: it.title,
    estMinutes: it.est_minutes,
    actualMinutes: it.actual_minutes,
    startedAt: it.started_at,
    finishedAt: it.finished_at,
    timeSlot: it.time_slot,
    sortOrder: it.sort_order,
    delegatedToEmployeeId: it.delegated_to_employee_id,
    storeName: it.store_name,
  }
}

export async function loadAttendanceSessionsForEmployees(
  employeeIds: number[],
  startYmd: string,
  endYmd: string,
  tenant: SaasTenantScope
): Promise<{ sessions: AttendanceSession[]; available: boolean }> {
  const ids = [...new Set(employeeIds.filter((id) => id > 0))]
  if (ids.length === 0) return { sessions: [], available: true }
  const from = addBangkokCalendarDays(startYmd, -1)
  const to = addBangkokCalendarDays(endYmd, 2)
  const startISO = getBangkokStartOfDayUtcIso(from)
  const endISO = getBangkokStartOfDayUtcIso(to)
  const punches: AttendancePunch[] = []
  try {
    for (let i = 0; i < ids.length; i += 120) {
      const chunk = ids.slice(i, i + 120)
      const filter = [
        `employee_id=in.(${chunk.join(',')})`,
        `log_at=gte.${encodeURIComponent(startISO)}`,
        `log_at=lt.${encodeURIComponent(endISO)}`,
      ].join('&')
      const rows = await selectPages('attendance_logs', filter, 'id,employee_id,log_at,log_type', 80000, tenant)
      for (const row of rows) {
        const employeeId = Math.floor(Number(row.employee_id || 0))
        const atMs = row.log_at ? Date.parse(String(row.log_at)) : NaN
        const kindRaw = String(row.log_type || '').trim()
        const kind = kindRaw === '출근' ? 'in' : kindRaw === '퇴근' ? 'out' : null
        if (!employeeId || !kind || !Number.isFinite(atMs)) continue
        punches.push({ employeeId, atMs, kind })
      }
    }
  } catch (e) {
    console.warn('daily plan history attendance:', e instanceof Error ? e.message : e)
    return { sessions: [], available: false }
  }
  return { sessions: pairAttendanceSessions(punches), available: true }
}

export async function queryDailyPlanHistory(opts: {
  scope: DailyPlanScope
  tenant: SaasTenantScope
  start: string
  end: string
  today: string
  nowMs: number
  store: string
  employeeId: number | null
}): Promise<DailyPlanHistoryQuery> {
  const scopeFilter = dailyPlanScopeFilter(opts.scope)
  const parts = [`plan_date=gte.${opts.start}`, `plan_date=lte.${opts.end}`, 'status=neq.cancelled', scopeFilter].filter(Boolean)
  if (opts.employeeId && opts.employeeId > 0) parts.push(`employee_id=eq.${opts.employeeId}`)
  const headerMax = 40000
  let headerRows = await selectPages('daily_plans', parts.join('&'), PLAN_SELECT, headerMax, opts.tenant)
  if (!opts.scope.all && opts.scope.actorEmployeeId && !(opts.employeeId && opts.employeeId > 0)) {
    const ownFilter = [
      `plan_date=gte.${opts.start}`,
      `plan_date=lte.${opts.end}`,
      'status=neq.cancelled',
      `employee_id=eq.${opts.scope.actorEmployeeId}`,
    ].join('&')
    const own = await selectPages('daily_plans', ownFilter, PLAN_SELECT, 5000, opts.tenant)
    const seen = new Set(headerRows.map((r) => Number(r.id)))
    headerRows = headerRows.concat(own.filter((r) => !seen.has(Number(r.id))))
  }
  const truncated = headerRows.length >= headerMax

  const headerPlans: HistoryPlanInput[] = []
  for (const row of headerRows) {
    const p = normalizePlanRow(row)
    if (p.status === 'cancelled') continue
    if (!canViewDailyPlan(opts.scope, p)) continue
    headerPlans.push({
      id: p.id,
      planDate: p.plan_date,
      employeeId: p.employee_id,
      employeeName: p.employee_name,
      employeeStore: p.employee_store,
      roleScope: p.role_scope,
      position: p.position,
      storeName: p.store_name,
      routeStores: p.route_stores || [],
      shiftIn: p.shift_in,
      shiftOut: p.shift_out,
      status: p.status,
      travelMinutes: 0,
      items: [],
    })
  }
  const storeOptions = collectStores(headerPlans)
  const storeFiltered = opts.store ? headerPlans.filter((p) => planMatchesStore(p, opts.store)) : headerPlans

  if (!opts.employeeId && !opts.store && storeFiltered.length > DAILY_PLAN_HISTORY_NEEDS_STORE_PLANS) {
    return { ...emptyQuery(storeOptions), needsStore: true, truncated }
  }
  if (storeFiltered.length > DAILY_PLAN_HISTORY_MAX_PLANS) {
    return { ...emptyQuery(storeOptions), tooMany: true, truncated }
  }

  const itemsByPlan = new Map<number, HistoryItemInput[]>()
  const ids = storeFiltered.map((p) => p.id)
  for (let i = 0; i < ids.length; i += 120) {
    const chunk = ids.slice(i, i + 120)
    if (chunk.length === 0) continue
    const rows = await selectPages('daily_plan_items', `plan_id=in.(${chunk.join(',')})`, ITEM_SELECT, 60000, null)
    for (const row of rows) {
      const it = toItem(row)
      const planId = Number(row.plan_id || 0)
      const list = itemsByPlan.get(planId) || []
      list.push(it)
      itemsByPlan.set(planId, list)
    }
  }

  const templateOf = new Map<number, number | null>()
  for (const row of headerRows) {
    const n = Number(row.template_id || 0)
    templateOf.set(Number(row.id), n > 0 ? n : null)
  }
  const travel = await loadTravelMinutesByTemplate([...templateOf.values()])

  const plans = storeFiltered.map((p) => ({
    ...p,
    travelMinutes: travelMinutesOfPlan({ template_id: templateOf.get(p.id) ?? null }, travel),
    items: itemsByPlan.get(p.id) || [],
  }))

  const attendance = await loadAttendanceSessionsForEmployees(
    plans.map((p) => p.employeeId),
    opts.start,
    opts.end,
    opts.tenant
  )
  const built = buildDailyPlanHistory({
    plans,
    sessions: attendance.sessions,
    today: opts.today,
    nowMs: opts.nowMs,
    rangeStart: opts.start,
    rangeEnd: opts.end,
    detailEmployeeId: opts.employeeId,
  })

  if (opts.employeeId) {
    return {
      ...emptyQuery(storeOptions),
      truncated,
      attendanceAvailable: attendance.available,
      skippedNoWindow: built.skippedNoWindow,
      detail: built.detail,
    }
  }
  return {
    needsStore: false,
    tooMany: false,
    truncated,
    attendanceAvailable: attendance.available,
    skippedNoWindow: built.skippedNoWindow,
    storeOptions,
    storeAvgRate: built.storeAvgRate,
    summary: built.summary,
    employees: built.employees,
    detail: null,
  }
}
