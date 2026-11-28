/**
 * 일정표 기간 점수 집계 (서버) — Admin API · 급여 계산 공용
 */
import { getBangkokDateTimeString, getBangkokTodayDateString } from "@/lib/bangkok-time"
import {
  computeDailyPlanPersonScore,
  type DailyPlanPersonScore,
  type DailyPlanScorePlanInput,
} from "@/lib/daily-plan-score"
import type { JwtPayload } from "@/lib/jwt-auth"
import {
  canViewDailyPlan,
  dailyPlanScopeFilter,
  loadTravelMinutesByTemplate,
  normalizePlanItemRow,
  normalizePlanRow,
  resolveDailyPlanScope,
  resolveDailyPlanTenantScope,
  travelMinutesOfPlan,
  type DailyPlanItemRow,
  type DailyPlanRow,
  type DailyPlanScope,
  type SaasTenantScope,
} from "@/lib/daily-plan-server"
import { selectWithSaasTenantFallback } from "@/lib/saas-tenant-scope"
import { supabaseSelectFilter } from "@/lib/supabase-server"

export type DailyPlanScorePersonRow = DailyPlanPersonScore & {
  employeeId: number
  employeeName: string
  storeName: string
  roleScope: string
  position: string
  planDays: number
  belowStoreAvg: boolean
}

export type DailyPlanScoreSummaryResult = {
  start: string
  end: string
  today: string
  people: DailyPlanScorePersonRow[]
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
  }
}

function bangkokMonthStart(todayYmd: string): string {
  return `${todayYmd.slice(0, 7)}-01`
}

export function defaultDailyPlanScoreRange(todayYmd = getBangkokTodayDateString()): {
  start: string
  end: string
} {
  return { start: bangkokMonthStart(todayYmd), end: todayYmd }
}

async function loadPlansInRange(
  start: string,
  end: string,
  scope: DailyPlanScope,
  tenantScope: SaasTenantScope
): Promise<DailyPlanRow[]> {
  const sf = dailyPlanScopeFilter(scope)
  const baseFilter = [`plan_date=gte.${start}`, `plan_date=lte.${end}`, `status=neq.cancelled`, sf]
    .filter(Boolean)
    .join("&")
  const planRows = ((await selectWithSaasTenantFallback("daily_plans", tenantScope, baseFilter, (filter) =>
    supabaseSelectFilter("daily_plans", filter, {
      order: "plan_date.asc,employee_name.asc",
      limit: 20000,
    })
  )) || []) as Record<string, unknown>[]
  return planRows.map(normalizePlanRow).filter((p) => canViewDailyPlan(scope, p))
}

async function loadItemsByPlanIds(ids: number[]): Promise<Map<number, DailyPlanItemRow[]>> {
  const itemsByPlan = new Map<number, DailyPlanItemRow[]>()
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200)
    if (chunk.length === 0) continue
    const rows = ((await supabaseSelectFilter("daily_plan_items", `plan_id=in.(${chunk.join(",")})`, {
      order: "sort_order.asc,id.asc",
      limit: 50000,
    })) || []) as Record<string, unknown>[]
    for (const r of rows) {
      const it = normalizePlanItemRow(r)
      const list = itemsByPlan.get(it.plan_id) || []
      list.push(it)
      itemsByPlan.set(it.plan_id, list)
    }
  }
  return itemsByPlan
}

export async function buildDailyPlanScoreSummary(opts: {
  start: string
  end: string
  auth: JwtPayload
}): Promise<DailyPlanScoreSummaryResult> {
  const today = getBangkokTodayDateString()
  const nowHm = getBangkokDateTimeString().slice(11, 16)
  const scope = resolveDailyPlanScope(opts.auth)
  const tenantScope = await resolveDailyPlanTenantScope(opts.auth)
  const plans = await loadPlansInRange(opts.start, opts.end, scope, tenantScope)
  const itemsByPlan = await loadItemsByPlanIds(plans.map((p) => p.id))
  const travel = await loadTravelMinutesByTemplate(plans.map((p) => p.template_id))

  type Acc = {
    meta: {
      employeeId: number
      employeeName: string
      storeName: string
      roleScope: string
      position: string
    }
    plans: DailyPlanScorePlanInput[]
    estMinutes: number
    actualMinutes: number
  }
  const byEmp = new Map<number, Acc>()

  for (const p of plans) {
    const items = itemsByPlan.get(p.id) || []
    const work = items.filter((i) => i.source !== "visit" && i.status !== "cancelled")
    const doneItems = work.filter((i) => i.status === "done" || i.status === "awaiting_verify")
    const planInput: DailyPlanScorePlanInput = {
      planDate: p.plan_date,
      planStatus: p.status,
      shiftIn: p.shift_in,
      travelMinutes: travelMinutesOfPlan(p, travel),
      items: items.map((i) => ({
        id: i.id,
        source: i.source,
        status: i.status,
        timeSlot: i.time_slot,
        storeName: i.store_name,
        estMinutes: i.est_minutes,
      })),
    }
    const cur = byEmp.get(p.employee_id) || {
      meta: {
        employeeId: p.employee_id,
        employeeName: p.employee_name,
        storeName: p.store_name || p.employee_store,
        roleScope: p.role_scope,
        position: p.position,
      },
      plans: [],
      estMinutes: 0,
      actualMinutes: 0,
    }
    cur.plans.push(planInput)
    cur.estMinutes += work.reduce((s, i) => s + (Number(i.est_minutes) || 0), 0)
    cur.actualMinutes += doneItems.reduce((s, i) => s + (Number(i.actual_minutes ?? i.est_minutes) || 0), 0)
    if (p.store_name) cur.meta.storeName = p.store_name
    byEmp.set(p.employee_id, cur)
  }

  const peopleRaw: Omit<DailyPlanScorePersonRow, "belowStoreAvg">[] = []
  for (const acc of byEmp.values()) {
    const score = computeDailyPlanPersonScore({
      plans: acc.plans,
      todayYmd: today,
      nowHm,
    })
    if (score.eligible <= 0 && acc.plans.length === 0) continue
    peopleRaw.push({
      ...score,
      employeeId: acc.meta.employeeId,
      employeeName: acc.meta.employeeName,
      storeName: acc.meta.storeName,
      roleScope: acc.meta.roleScope,
      position: acc.meta.position,
      planDays: acc.plans.length,
    })
  }

  const storeSums = new Map<string, { rateSum: number; n: number }>()
  for (const p of peopleRaw) {
    if (p.eligible <= 0) continue
    const k = p.storeName || ""
    const cur = storeSums.get(k) || { rateSum: 0, n: 0 }
    cur.rateSum += p.doneRate
    cur.n += 1
    storeSums.set(k, cur)
  }
  const storeAvgDoneRate: Record<string, number> = {}
  for (const [k, v] of storeSums) {
    storeAvgDoneRate[k] = v.n > 0 ? Math.round(v.rateSum / v.n) : 0
  }

  const people: DailyPlanScorePersonRow[] = peopleRaw
    .map((p) => ({
      ...p,
      belowStoreAvg: p.eligible > 0 && p.doneRate < (storeAvgDoneRate[p.storeName] ?? 0),
    }))
    .sort(
      (a, b) =>
        a.score - b.score ||
        a.storeName.localeCompare(b.storeName) ||
        a.employeeName.localeCompare(b.employeeName)
    )

  const withWork = people.filter((p) => p.eligible > 0)
  const assigned = withWork.reduce((s, p) => s + p.eligible, 0)
  const done = withWork.reduce((s, p) => s + p.done, 0)
  const kpi = {
    people: people.length,
    assigned,
    doneRate: assigned > 0 ? Math.round((done / assigned) * 100) : 0,
    late: withWork.reduce((s, p) => s + p.late, 0),
    notDone: withWork.reduce((s, p) => s + p.notDone, 0),
    suspicious: withWork.reduce((s, p) => s + p.suspicious, 0),
    avgScore:
      withWork.length > 0 ? Math.round(withWork.reduce((s, p) => s + p.score, 0) / withWork.length) : 0,
    estMinutes: [...byEmp.values()].reduce((s, a) => s + a.estMinutes, 0),
    actualMinutes: [...byEmp.values()].reduce((s, a) => s + a.actualMinutes, 0),
  }

  return {
    start: opts.start,
    end: opts.end,
    today,
    people,
    storeAvgDoneRate,
    kpi,
  }
}

/** 급여 기간용 — employeeId → 점수 (일정 없는 직원은 Map에 없음) */
export async function loadDailyPlanScoresByEmployeeIds(opts: {
  start: string
  end: string
  employeeIds: number[]
  auth?: JwtPayload | null
}): Promise<Map<number, DailyPlanPersonScore & { planDays: number }>> {
  const ids = [...new Set(opts.employeeIds.filter((id) => Number(id) > 0))]
  const out = new Map<number, DailyPlanPersonScore & { planDays: number }>()
  if (ids.length === 0) return out

  const today = getBangkokTodayDateString()
  const nowHm = getBangkokDateTimeString().slice(11, 16)
  const tenantScope = await resolveDailyPlanTenantScope(opts.auth || null)
  const baseFilter = [
    `plan_date=gte.${opts.start}`,
    `plan_date=lte.${opts.end}`,
    `status=neq.cancelled`,
    `employee_id=in.(${ids.join(",")})`,
  ].join("&")
  const planRows = ((await selectWithSaasTenantFallback("daily_plans", tenantScope, baseFilter, (filter) =>
    supabaseSelectFilter("daily_plans", filter, { limit: 20000 })
  )) || []) as Record<string, unknown>[]
  const plans = planRows.map(normalizePlanRow)
  const itemsByPlan = await loadItemsByPlanIds(plans.map((p) => p.id))
  const travel = await loadTravelMinutesByTemplate(plans.map((p) => p.template_id))

  const byEmp = new Map<number, DailyPlanScorePlanInput[]>()
  for (const p of plans) {
    const items = itemsByPlan.get(p.id) || []
    const list = byEmp.get(p.employee_id) || []
    list.push({
      planDate: p.plan_date,
      planStatus: p.status,
      shiftIn: p.shift_in,
      travelMinutes: travelMinutesOfPlan(p, travel),
      items: items.map((i) => ({
        id: i.id,
        source: i.source,
        status: i.status,
        timeSlot: i.time_slot,
        storeName: i.store_name,
        estMinutes: i.est_minutes,
      })),
    })
    byEmp.set(p.employee_id, list)
  }

  for (const [empId, empPlans] of byEmp) {
    const score = computeDailyPlanPersonScore({ plans: empPlans, todayYmd: today, nowHm })
    out.set(empId, { ...score, planDays: empPlans.length })
  }
  return out
}
