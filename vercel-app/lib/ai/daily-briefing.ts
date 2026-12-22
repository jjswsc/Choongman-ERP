import "server-only"

import { addBangkokCalendarDays, getBangkokDateTimeString, getBangkokTodayDateString } from "@/lib/bangkok-time"
import { resolveSaasTenantScope } from "@/lib/saas-tenant-scope"
import { supabaseSelectFilter, supabaseUpsert } from "@/lib/supabase-server"
import { tryFetchPosSalesAnalyticsAggIgnoreTimeout } from "@/lib/pos-sales-analytics-rpc-server"
import { computePosCloseSnapshot } from "@/lib/pos-close-engine/snapshot"
import { buildAiDataPolicy } from "@/lib/ai/policy"
import { loadErpStoreDirectory } from "@/lib/ai/erp-tools"
import { loadScheduleAttendanceRows } from "@/lib/ai/erp-tools-ops"
import { summarizeScheduleVsAttendance } from "@/lib/ai/erp-schedule-attendance"
import { COMPLAINT_OPEN_STATUSES } from "@/lib/ai/erp-ops-summaries"
import {
  mapWithConcurrency,
  num,
  selectByStoreNameVariants,
  type ErpStoreEntry,
  type ErpToolContext,
} from "@/lib/ai/erp-tool-helpers"
import {
  detectBriefingAnomalies,
  formatBriefingText,
  salesChangePct,
  sameWeekdayBaseline,
  type BriefingLang,
  type BriefingStoreRow,
  type DailyBriefing,
} from "@/lib/ai/daily-briefing-core"
import type { AiScopedAuth } from "@/lib/ai/types"

const BRIEFING_TABLE = "ai_daily_briefings"

function norm(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, " ")
}

/** 근태·불만의 store_name(예: "CM Silom", "Silom")을 매장 코드로 맞춘다 */
export function matchStoreCode(raw: string, stores: ErpStoreEntry[]): string {
  const name = norm(raw)
  if (!name) return raw
  const tokens = (e: ErpStoreEntry) => [e.code, ...e.names].map(norm).filter(Boolean)
  const exact = stores.find((e) => tokens(e).includes(name))
  if (exact) return exact.code
  const stripped = name.replace(/^cm\s+/, "")
  const loose = stores.find((e) => tokens(e).some((t) => t === stripped || t.replace(/^cm\s+/, "") === stripped))
  if (loose) return loose.code
  const partial = stores.find((e) => tokens(e).some((t) => t.length >= 3 && (name.includes(t) || t.includes(stripped))))
  return partial ? partial.code : raw.trim()
}

export function toBriefingLang(raw: unknown): BriefingLang {
  const v = String(raw || "").toLowerCase()
  return v === "en" || v === "th" ? v : "ko"
}

export async function buildDailyBriefing(input: {
  scoped: AiScopedAuth
  scopeStore: string
  date?: string
  lang: BriefingLang
}): Promise<DailyBriefing> {
  const policy = buildAiDataPolicy({ scoped: input.scoped, intent: "reporting", requestedStore: input.scopeStore })
  const scopeStore = policy.resolvedStore || "All"
  const [tenantScope, stores] = await Promise.all([
    resolveSaasTenantScope({ auth: input.scoped.auth }),
    loadErpStoreDirectory(input.scoped, policy),
  ])
  const ctx: ErpToolContext = { scoped: input.scoped, policy, tenantScope, lang: input.lang, stores }
  const date = input.date || addBangkokCalendarDays(getBangkokTodayDateString(), -1)
  const isAll = scopeStore === "All"
  const scopeCode = isAll ? "All" : matchStoreCode(scopeStore, stores)

  const [salesRows, attendance, openComplaintRows] = await Promise.all([
    tryFetchPosSalesAnalyticsAggIgnoreTimeout({
      startStr: addBangkokCalendarDays(date, -28),
      endStr: date,
      storeCodes: isAll ? undefined : [scopeCode],
      aggMode: "period_by_store",
      periodGroup: "day",
      tenantScope,
    }).catch(() => null),
    loadScheduleAttendanceRows(ctx, scopeStore, date, date).catch(() => ({ schedules: [], logs: [], leaves: [] })),
    selectByStoreNameVariants<{ id?: number; store_name?: string | null }>({
      ctx,
      table: "complaint_logs",
      store: scopeStore,
      parts: [
        `log_date=gte.${addBangkokCalendarDays(date, -60)}`,
        `status=in.(${COMPLAINT_OPEN_STATUSES.map((s) => encodeURIComponent(s)).join(",")})`,
      ],
      select: "id,store_name",
      order: "id.desc",
      maxRows: 5000,
    }),
  ])

  const daily = new Map<string, Record<string, number>>()
  const ordersOnDate = new Map<string, number>()
  for (const r of salesRows || []) {
    const code = matchStoreCode(String(r.bucket_key2 ?? ""), stores)
    const day = String(r.bucket_key ?? "").slice(0, 10)
    if (!code || !day) continue
    const m = daily.get(code) || {}
    m[day] = (m[day] || 0) + num(r.total)
    daily.set(code, m)
    if (day === date) ordersOnDate.set(code, (ordersOnDate.get(code) || 0) + num(r.order_count))
  }

  const nowStr = getBangkokDateTimeString()
  const sched = summarizeScheduleVsAttendance({
    ...attendance,
    now: { ymd: nowStr.slice(0, 10), hm: nowStr.slice(11, 16) },
    listLimit: 0,
  })
  const schedByCode = new Map<string, { scheduled: number; clockedIn: number; absent: number; late: number }>()
  for (const s of sched.byStore) {
    const code = matchStoreCode(s.store, stores)
    const cur = schedByCode.get(code) || { scheduled: 0, clockedIn: 0, absent: 0, late: 0 }
    cur.scheduled += s.scheduled
    cur.clockedIn += s.clockedIn + s.unscheduled
    cur.absent += s.absent
    cur.late += s.late
    schedByCode.set(code, cur)
  }

  const complaintsByCode = new Map<string, number>()
  for (const c of openComplaintRows) {
    const code = matchStoreCode(String(c.store_name || ""), stores)
    complaintsByCode.set(code, (complaintsByCode.get(code) || 0) + 1)
  }

  const codes = new Set<string>(isAll ? stores.map((s) => s.code) : [scopeCode])
  for (const k of [...daily.keys(), ...schedByCode.keys(), ...complaintsByCode.keys()]) {
    if (isAll || k === scopeCode) codes.add(k)
  }

  const salesOn = (code: string) => daily.get(code)?.[date] || 0
  const closeTargets = [...codes].filter((c) => salesOn(c) > 0)
  const closeSnaps = await mapWithConcurrency(closeTargets, 6, (code) =>
    computePosCloseSnapshot({ storeCode: code, businessDate: date, tenantScope }).catch(() => null)
  )
  const closeByCode = new Map(closeSnaps.filter((s): s is NonNullable<typeof s> => s != null).map((s) => [s.storeCode, s]))

  const rows: BriefingStoreRow[] = [...codes]
    .map((code) => {
      const sales = Math.round(salesOn(code))
      const baseline = sameWeekdayBaseline(daily.get(code) || {}, date, addBangkokCalendarDays)
      const sa = schedByCode.get(code)
      const close = closeByCode.get(code)
      return {
        store: code,
        sales,
        orders: Math.round(ordersOnDate.get(code) || 0),
        baselineSales: baseline,
        changePct: salesChangePct(sales, baseline),
        scheduled: sa?.scheduled || 0,
        clockedIn: sa?.clockedIn || 0,
        absent: sa?.absent || 0,
        late: sa?.late || 0,
        openComplaints: complaintsByCode.get(code) || 0,
        closeMissing: !!close && !close.hasSettlement && close.systemTotal > 0,
        closeDiff: close?.hasSettlement ? Math.round(close.diffTotal) : null,
      }
    })
    .filter((r) => r.sales > 0 || r.baselineSales != null || r.scheduled > 0 || r.clockedIn > 0 || r.openComplaints > 0)
    .sort((a, b) => b.sales - a.sales || a.store.localeCompare(b.store))

  const sum = (f: (r: BriefingStoreRow) => number) => rows.reduce((s, r) => s + f(r), 0)
  const totalSales = sum((r) => r.sales)
  const baselineRows = rows.filter((r) => r.baselineSales != null)
  const baselineSales = baselineRows.length ? sum((r) => r.baselineSales || 0) : null
  const totals = {
    sales: totalSales,
    orders: sum((r) => r.orders),
    baselineSales,
    changePct: baselineSales ? salesChangePct(sum((r) => (r.baselineSales != null ? r.sales : 0)), baselineSales) : null,
    scheduled: sum((r) => r.scheduled),
    clockedIn: sum((r) => r.clockedIn),
    absent: sum((r) => r.absent),
    late: sum((r) => r.late),
    openComplaints: sum((r) => r.openComplaints),
    closeMissing: rows.filter((r) => r.closeMissing).length,
  }
  const anomalies = detectBriefingAnomalies(rows)
  return {
    date,
    scopeStore,
    generatedAt: nowStr,
    lang: input.lang,
    totals,
    stores: rows,
    anomalies,
    text: formatBriefingText({ date, totals, stores: rows, anomalies }, input.lang),
  }
}

function tenantKey(scoped: AiScopedAuth): string {
  return String(scoped.auth.tenantId || "").trim()
}

export async function loadSavedDailyBriefing(input: {
  scoped: AiScopedAuth
  scopeStore: string
  date: string
  lang: BriefingLang
}): Promise<DailyBriefing | null> {
  const filter = [
    `tenant_id=eq.${encodeURIComponent(tenantKey(input.scoped))}`,
    `scope_store=eq.${encodeURIComponent(input.scopeStore)}`,
    `briefing_date=eq.${input.date}`,
    `lang=eq.${input.lang}`,
  ].join("&")
  const rows = (await supabaseSelectFilter(BRIEFING_TABLE, filter, { limit: 1, select: "data_json" }).catch(() => [])) as
    | { data_json?: DailyBriefing }[]
    | null
  const data = rows?.[0]?.data_json
  return data && typeof data === "object" && Array.isArray(data.stores) ? data : null
}

export async function saveDailyBriefing(scoped: AiScopedAuth, b: DailyBriefing, sent?: Record<string, unknown>): Promise<void> {
  const now = getBangkokDateTimeString()
  await supabaseUpsert(
    BRIEFING_TABLE,
    [
      {
        tenant_id: tenantKey(scoped),
        scope_store: b.scopeStore,
        briefing_date: b.date,
        lang: b.lang,
        content: b.text,
        data_json: b,
        anomaly_count: b.anomalies.length,
        ...(sent ? { sent_json: sent } : {}),
        updated_at: now,
      },
    ],
    "tenant_id,scope_store,briefing_date,lang"
  ).catch((e) => console.warn("saveDailyBriefing:", e instanceof Error ? e.message : e))
}

export async function getOrBuildDailyBriefing(input: {
  scoped: AiScopedAuth
  scopeStore: string
  date?: string
  lang: BriefingLang
  refresh?: boolean
}): Promise<{ briefing: DailyBriefing; cached: boolean }> {
  const policy = buildAiDataPolicy({ scoped: input.scoped, intent: "reporting", requestedStore: input.scopeStore })
  const scopeStore = policy.resolvedStore || "All"
  const date = input.date || addBangkokCalendarDays(getBangkokTodayDateString(), -1)
  if (!input.refresh) {
    const saved = await loadSavedDailyBriefing({ scoped: input.scoped, scopeStore, date, lang: input.lang })
    if (saved) return { briefing: saved, cached: true }
  }
  const briefing = await buildDailyBriefing({ scoped: input.scoped, scopeStore, date, lang: input.lang })
  await saveDailyBriefing(input.scoped, briefing)
  return { briefing, cached: false }
}
