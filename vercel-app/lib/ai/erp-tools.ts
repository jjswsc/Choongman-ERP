import "server-only"

import { supabaseRpc, supabaseSelectFilter } from "@/lib/supabase-server"
import {
  addBangkokCalendarDays,
  getBangkokEndOfDayUtcIso,
  getBangkokLocalTimeUtcIso,
  getBangkokNextDayStartUtcIso,
  getBangkokTodayDateString,
  parseBangkokHhmm,
} from "@/lib/bangkok-time"
import {
  tryFetchPosSalesAnalyticsAggIgnoreTimeout,
  type PosSalesAnalyticsAggMode,
  type PosSalesAnalyticsAggRow,
} from "@/lib/pos-sales-analytics-rpc-server"
import { appendStoreCodeFilterAsync } from "@/lib/pos-sales-store-filter"
import { selectWithSaasTenantFallback, type SaasTenantScope } from "@/lib/saas-tenant-scope"
import { attendanceStoreNamePostgrestFilterFragments, bangkokDateRangeToUtc } from "@/lib/attendance-utils"
import { getStockLocationPatterns } from "@/lib/stock-location-patterns"
import { appendInventoryTenantFilter, resolveInventoryTenantScope } from "@/lib/inventory-tenant-scope"
import { fetchErpStoresMaster, fetchErpStoresMasterForTenant } from "@/lib/erp-store-master"
import { erpStoreMasterIsBankOnly } from "@/lib/erp-store-master-shared"
import { isLegacyChoongmanErpSupabase } from "@/lib/erp-legacy-supabase"
import { computeKitchenTimes, type KitchenOrderRow } from "@/lib/ai/erp-kitchen-times"
import { buildStoreOpsInsight, type StoreOpsInsight } from "@/lib/ai/store-ops-advisor"
import { buildStaffingInsight } from "@/lib/ai/staffing-advisor"
import { getExternalContextSummary } from "@/lib/ai/external-context"
import { retrieveKnowledgeContext } from "@/lib/ai/knowledge"
import type { AiDataPolicy } from "@/lib/ai/policy"
import type { AiResponseLang } from "@/lib/ai/llm-locale"
import type { AiCitation, AiScopedAuth } from "@/lib/ai/types"

export type ErpToolName =
  | "get_pos_sales"
  | "get_kitchen_times"
  | "get_store_ops"
  | "get_staffing"
  | "get_attendance"
  | "get_store_stock"
  | "get_weather_holidays"
  | "search_erp_docs"

export type ErpStoreEntry = { code: string; names: string[] }

export type ErpToolContext = {
  scoped: AiScopedAuth
  policy: AiDataPolicy
  tenantScope: SaasTenantScope
  lang: AiResponseLang
  stores: ErpStoreEntry[]
}

export type ErpToolOutcome = {
  /** 모델에게 돌려줄 JSON 문자열 */
  content: string
  citations: AiCitation[]
  storeOps?: StoreOpsInsight
}

export type OpenAiToolDef = {
  type: "function"
  function: { name: ErpToolName; description: string; parameters: Record<string, unknown> }
}

const MAX_TOOL_CONTENT_CHARS = 9000

const TOOL_LABELS: Record<ErpToolName, Record<AiResponseLang, string>> = {
  get_pos_sales: { ko: "POS 매출 집계", en: "POS sales", th: "ยอดขาย POS" },
  get_kitchen_times: { ko: "조리·서빙 소요시간", en: "Kitchen / serve times", th: "เวลาทำอาหาร/เสิร์ฟ" },
  get_store_ops: { ko: "매출 대비 본사매입", en: "Sales vs HQ purchase", th: "ยอดขายเทียบซื้อจากสำนักงานใหญ่" },
  get_staffing: { ko: "인원 현황·적정인원", en: "Staffing vs target", th: "จำนวนพนักงานเทียบเป้า" },
  get_attendance: { ko: "근태 기록", en: "Attendance logs", th: "บันทึกเข้า-ออกงาน" },
  get_store_stock: { ko: "매장 재고", en: "Store stock", th: "สต็อกสาขา" },
  get_weather_holidays: { ko: "날씨·휴일", en: "Weather / holidays", th: "สภาพอากาศ/วันหยุด" },
  search_erp_docs: { ko: "내부 문서 검색", en: "Internal docs", th: "ค้นหาเอกสารภายใน" },
}

export function erpToolLabel(name: string, lang: AiResponseLang): string {
  const row = TOOL_LABELS[name as ErpToolName]
  return row ? row[lang] : name
}

const storeParam = {
  type: "string",
  description: "매장 코드(시스템 프롬프트의 매장 목록 code). 전 매장은 \"All\".",
}
const dateParam = (what: string) => ({ type: "string", description: `${what} (YYYY-MM-DD, 방콕)` })

const ALL_TOOLS: OpenAiToolDef[] = [
  {
    type: "function",
    function: {
      name: "get_pos_sales",
      description:
        "POS 완료 매출 집계. 매장/기간별 매출·주문수·객수. group_by로 매장별·일별·주별·월별·요일별·시간대별·채널별·결제수단별·배달앱별·메뉴별로 나눌 수 있다.",
      parameters: {
        type: "object",
        properties: {
          store: storeParam,
          start: dateParam("시작일"),
          end: dateParam("종료일"),
          group_by: {
            type: "string",
            enum: ["total", "store", "day", "week", "month", "dow", "hour", "channel", "payment", "delivery_platform", "menu"],
          },
          menu_keyword: { type: "string", description: "group_by=menu일 때 메뉴명 검색어(선택)" },
          limit: { type: "integer", description: "반환 행 수(기본 40, 최대 100)" },
        },
        required: ["group_by"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_kitchen_times",
      description:
        "특정 매장·날짜·시간대 주문의 조리/서빙 소요시간(분). 메뉴 줄이 주문에 들어온 시각부터 직원이 POS에서 서빙·포장 체크한 시각까지. 채널별·시간대별 통계와 가장 오래 걸린 주문 목록. 평소와 비교하려면 다른 날짜로 다시 호출한다.",
      parameters: {
        type: "object",
        properties: {
          store: storeParam,
          date: dateParam("날짜(기본 오늘)"),
          from_time: { type: "string", description: "시작 시각 HH:MM (기본 00:00)" },
          to_time: { type: "string", description: "종료 시각 HH:MM (기본 24:00)" },
        },
        required: ["store"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_store_ops",
      description: "매장 POS 매출 대비 본사 창고 출고(매입) 금액·비율. 전 매장이면 매장별 순위 포함.",
      parameters: {
        type: "object",
        properties: { store: storeParam, start: dateParam("시작일"), end: dateParam("종료일") },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_staffing",
      description: "현재 재직 인원(FTE)과 매장·직무별 적정 인원 목표 비교.",
      parameters: { type: "object", properties: { store: storeParam } },
    },
  },
  {
    type: "function",
    function: {
      name: "get_attendance",
      description: "매장 근태 기록(출근·퇴근). 직원별 출근일수·지각·조퇴·OT 분 합계, 하루만 조회하면 직원별 출퇴근 시각.",
      parameters: {
        type: "object",
        properties: {
          store: storeParam,
          start: dateParam("시작일(기본 오늘)"),
          end: dateParam("종료일(기본 시작일)"),
          employee: { type: "string", description: "직원 이름 일부(선택)" },
        },
        required: ["store"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_store_stock",
      description: "매장 현재 재고 수량(품목별). keyword로 품목명·코드 검색.",
      parameters: {
        type: "object",
        properties: {
          store: storeParam,
          keyword: { type: "string", description: "품목명 또는 코드 일부(선택)" },
          limit: { type: "integer", description: "반환 행 수(기본 50, 최대 150)" },
        },
        required: ["store"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_weather_holidays",
      description: "매장별 일자 날씨·강수확률·기온·공휴일·이벤트.",
      parameters: {
        type: "object",
        properties: { store: storeParam, start: dateParam("시작일"), end: dateParam("종료일") },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_erp_docs",
      description: "내부 문서·SOP·공지·시스템 사용법 검색. 수치 데이터가 아니라 절차·규정·사용법 질문일 때만 쓴다.",
      parameters: {
        type: "object",
        properties: { query: { type: "string" } },
        required: ["query"],
      },
    },
  },
]

export function erpToolsForPolicy(policy: AiDataPolicy): OpenAiToolDef[] {
  if (policy.roleTier === "other") {
    return ALL_TOOLS.filter((t) => t.function.name === "search_erp_docs" || t.function.name === "get_weather_holidays")
  }
  return ALL_TOOLS
}

export async function loadErpStoreDirectory(scoped: AiScopedAuth, policy: AiDataPolicy): Promise<ErpStoreEntry[]> {
  const tenantId = String(scoped.auth.tenantId || "").trim()
  const company = String(scoped.auth.company || "").trim()
  const masters = await (tenantId && !isLegacyChoongmanErpSupabase()
    ? fetchErpStoresMasterForTenant(tenantId, company)
    : fetchErpStoresMaster()
  ).catch(() => [])
  const entries = masters
    .filter((m) => m.is_active !== false && !erpStoreMasterIsBankOnly(m))
    .map((m) => ({
      code: String(m.store_code || "").trim(),
      names: [m.display_name, m.display_name_ko, m.display_name_en, m.display_name_th, ...(m.aliases || [])]
        .map((x) => String(x || "").trim())
        .filter((x, i, arr) => x && arr.indexOf(x) === i),
    }))
    .filter((e) => e.code)
  if (policy.storeScope === "own_store") {
    const own = String(scoped.store || "").trim()
    const hit = entries.filter((e) => e.code === own)
    return hit.length ? hit : own ? [{ code: own, names: [] }] : []
  }
  return entries
}

function normalizeYmd(v: unknown): string {
  const s = String(v ?? "").trim().slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ""
}

function resolveStore(ctx: ErpToolContext, raw: unknown): string {
  if (ctx.policy.storeScope === "own_store") return String(ctx.scoped.store || "").trim()
  const v = String(raw ?? "").trim()
  if (!v || v.toLowerCase() === "all") return "All"
  const lower = v.toLowerCase()
  const exact = ctx.stores.find((s) => s.code.toLowerCase() === lower || s.names.some((n) => n.toLowerCase() === lower))
  if (exact) return exact.code
  const partial = ctx.stores.find(
    (s) => s.code.toLowerCase().includes(lower) || s.names.some((n) => n.toLowerCase().includes(lower))
  )
  return partial ? partial.code : v
}

function resolveRange(ctx: ErpToolContext, startRaw: unknown, endRaw: unknown, defaultDays: number) {
  const today = getBangkokTodayDateString()
  let end = normalizeYmd(endRaw) || today
  if (end > today) end = today
  let start = normalizeYmd(startRaw) || addBangkokCalendarDays(end, -(defaultDays - 1))
  if (start > end) start = end
  const minStart = addBangkokCalendarDays(end, -(ctx.policy.maxDateRangeDays - 1))
  const clamped = start < minStart
  if (clamped) start = minStart
  return { start, end, clamped }
}

function num(v: unknown): number {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}

function clampInt(v: unknown, def: number, max: number): number {
  const n = Math.trunc(Number(v))
  if (!Number.isFinite(n) || n <= 0) return def
  return Math.min(n, max)
}

function outcome(data: unknown, citation: Omit<AiCitation, "id" | "source">, extra?: Partial<ErpToolOutcome>): ErpToolOutcome {
  const content = JSON.stringify(data)
  return {
    content: content.length > MAX_TOOL_CONTENT_CHARS ? `${content.slice(0, MAX_TOOL_CONTENT_CHARS)}…(truncated)` : content,
    citations: [{ id: `erp-${citation.title}-${Date.now()}`, source: "erp-data", ...citation }],
    ...extra,
  }
}

function errorOutcome(message: string): ErpToolOutcome {
  return { content: JSON.stringify({ error: message }), citations: [] }
}

const SALES_GROUPS: Record<string, { aggMode: PosSalesAnalyticsAggMode; periodGroup?: string }> = {
  total: { aggMode: "store" },
  store: { aggMode: "store" },
  day: { aggMode: "period", periodGroup: "day" },
  week: { aggMode: "period", periodGroup: "week" },
  month: { aggMode: "period", periodGroup: "month" },
  dow: { aggMode: "period", periodGroup: "dow" },
  hour: { aggMode: "period", periodGroup: "hour" },
  channel: { aggMode: "channel" },
  payment: { aggMode: "payment" },
  delivery_platform: { aggMode: "delivery_platform" },
  menu: { aggMode: "menu" },
}

const SALES_NUMERIC_FIELDS: (keyof PosSalesAnalyticsAggRow)[] = [
  "order_count",
  "total",
  "discount",
  "guest_sum",
  "menu_qty",
  "dine_in_order_count",
  "dine_in_total",
  "cash_sales",
  "credit_sales",
  "qr_sales",
  "other_sales",
  "delivery_app_sales",
]

function compactSalesRow(r: PosSalesAnalyticsAggRow): Record<string, string | number> {
  const out: Record<string, string | number> = { key: String(r.bucket_key ?? "") }
  if (r.bucket_key2) out.key2 = String(r.bucket_key2)
  if (r.payment_key) out.payment = String(r.payment_key)
  for (const f of SALES_NUMERIC_FIELDS) {
    const v = Math.round(num(r[f]))
    if (v) out[f] = v
  }
  return out
}

async function runPosSales(ctx: ErpToolContext, args: Record<string, unknown>): Promise<ErpToolOutcome> {
  const store = resolveStore(ctx, args.store)
  if (!store) return errorOutcome("매장 정보가 없어 조회할 수 없습니다.")
  const groupBy = String(args.group_by || "total")
  const group = SALES_GROUPS[groupBy] || SALES_GROUPS.total
  const { start, end, clamped } = resolveRange(ctx, args.start, args.end, 7)
  const keyword = String(args.menu_keyword || "").trim()
  const rows = await tryFetchPosSalesAnalyticsAggIgnoreTimeout({
    startStr: start,
    endStr: end,
    storeCodes: store === "All" ? undefined : [store],
    aggMode: group.aggMode,
    periodGroup: group.periodGroup,
    menuSearchTokens: groupBy === "menu" && keyword ? [keyword] : undefined,
    tenantScope: ctx.tenantScope,
  })
  if (rows == null) return errorOutcome("매출 집계가 시간 초과 또는 오류로 실패했습니다. 기간을 줄여 다시 시도하세요.")

  const totals = rows.reduce<{ orders: number; total: number; guests: number }>(
    (acc, r) => ({ orders: acc.orders + num(r.order_count), total: acc.total + num(r.total), guests: acc.guests + num(r.guest_sum) }),
    { orders: 0, total: 0, guests: 0 }
  )
  const isPeriod = group.aggMode === "period"
  const limit = clampInt(args.limit, 40, 100)
  const sorted = [...rows].sort((a, b) =>
    isPeriod ? String(a.bucket_key ?? "").localeCompare(String(b.bucket_key ?? "")) : num(b.total) - num(a.total)
  )
  const data = {
    store,
    start,
    end,
    group_by: groupBy,
    currency: "THB",
    rangeClampedByPolicy: clamped,
    totals:
      groupBy === "menu"
        ? { rows: rows.length }
        : { orders: Math.round(totals.orders), total: Math.round(totals.total), guests: Math.round(totals.guests) },
    rows: groupBy === "total" ? [] : sorted.slice(0, limit).map(compactSalesRow),
    rowCount: rows.length,
  }
  return outcome(data, {
    title: `${erpToolLabel("get_pos_sales", ctx.lang)} · ${store} · ${start}~${end} · ${groupBy}`,
    snippet:
      groupBy === "menu"
        ? `${rows.length} rows`
        : `orders ${Math.round(totals.orders)}, total ${Math.round(totals.total).toLocaleString("en-US")} THB`,
  })
}

const KITCHEN_SELECT = "id,store_code,order_type,status,created_at,items_json,memo,delivery_app_code"
const KITCHEN_ORDER_CAP = 3000

async function fetchReadyEvents(orderIds: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  for (let i = 0; i < orderIds.length; i += 150) {
    const chunk = orderIds.slice(i, i + 150)
    const rows = (await supabaseSelectFilter(
      "pos_order_events",
      `order_id=in.(${chunk.map(encodeURIComponent).join(",")})&after_json->>status=eq.ready`,
      { select: "order_id,event_at", order: "event_at.asc", limit: 5000 }
    ).catch(() => [])) as { order_id?: string | number; event_at?: string }[] | null
    for (const r of rows || []) {
      const id = String(r.order_id ?? "")
      if (id && r.event_at && !map.has(id)) map.set(id, r.event_at)
    }
  }
  return map
}

async function runKitchenTimes(ctx: ErpToolContext, args: Record<string, unknown>): Promise<ErpToolOutcome> {
  const store = resolveStore(ctx, args.store)
  if (!store || store === "All") return errorOutcome("조리시간은 매장 하나를 지정해야 합니다.")
  const today = getBangkokTodayDateString()
  const date = normalizeYmd(args.date) || today
  const fromHm = parseBangkokHhmm(String(args.from_time || "")) || "00:00"
  const toRaw = String(args.to_time || "").trim()
  const toHm = toRaw === "24:00" ? null : parseBangkokHhmm(toRaw)
  const startIso = getBangkokLocalTimeUtcIso(date, fromHm)
  const endIso = toHm ? getBangkokLocalTimeUtcIso(date, toHm) : getBangkokNextDayStartUtcIso(date)
  if (endIso <= startIso) return errorOutcome("종료 시각이 시작 시각보다 늦어야 합니다.")

  const base = await appendStoreCodeFilterAsync(
    `created_at=gte.${encodeURIComponent(startIso)}&created_at=lt.${encodeURIComponent(endIso)}`,
    [store]
  )
  const rows = ((await selectWithSaasTenantFallback("pos_orders", ctx.tenantScope, base, (filter) =>
    supabaseSelectFilter("pos_orders", filter, { select: KITCHEN_SELECT, order: "created_at.asc", limit: KITCHEN_ORDER_CAP })
  )) || []) as KitchenOrderRow[]
  const live = rows.filter((r) => {
    const st = String(r.status || "").trim().toLowerCase()
    if (["cancelled", "canceled", "refunded", "void"].includes(st)) return false
    return !/\[ORDER_MERGED\s/.test(String(r.memo || ""))
  })
  const readyMap = await fetchReadyEvents(live.map((r) => String(r.id ?? "")).filter(Boolean))
  const result = computeKitchenTimes(live, readyMap)
  const data = {
    store,
    date,
    window: `${fromHm}~${toHm || "24:00"}`,
    unit: "minutes",
    note: "lineMin = 메뉴 줄 주문시각→서빙/포장 체크. checkRatePct가 낮으면 직원이 체크를 안 눌러 표본이 적은 것이다. readyBtnMin = 주문 생성→「서빙 완료」 버튼.",
    truncated: rows.length >= KITCHEN_ORDER_CAP,
    ...result,
  }
  const o = result.overall
  return outcome(data, {
    title: `${erpToolLabel("get_kitchen_times", ctx.lang)} · ${store} · ${date} ${fromHm}~${toHm || "24:00"}`,
    snippet: `orders ${o.orders}, checked lines ${o.doneLines}/${o.lines}, avg ${o.avgLineMin ?? "-"} min, p90 ${o.p90LineMin ?? "-"} min`,
  })
}

async function runStoreOps(ctx: ErpToolContext, args: Record<string, unknown>): Promise<ErpToolOutcome> {
  const store = resolveStore(ctx, args.store)
  const { start, end } = resolveRange(ctx, args.start, args.end, 30)
  const insight = await buildStoreOpsInsight({
    scoped: ctx.scoped,
    requestedStore: store || "All",
    start,
    end,
    tenantId: ctx.scoped.auth.tenantId,
  })
  return outcome(
    { summary: insight.summary, lines: insight.lines, metrics: insight.metrics ?? null, storeBreakdown: insight.storeBreakdown ?? null },
    { title: `${erpToolLabel("get_store_ops", ctx.lang)} · ${store || "All"} · ${start}~${end}`, snippet: insight.summary },
    insight.hasData ? { storeOps: insight } : undefined
  )
}

async function runStaffing(ctx: ErpToolContext, args: Record<string, unknown>): Promise<ErpToolOutcome> {
  const store = resolveStore(ctx, args.store)
  const insight = await buildStaffingInsight({ scoped: ctx.scoped, requestedStore: store || "All" })
  return outcome(
    { summary: insight.summary, lines: insight.lines },
    { title: `${erpToolLabel("get_staffing", ctx.lang)} · ${store || "All"}`, snippet: insight.summary }
  )
}

type AttendanceRow = {
  id?: number
  name?: string | null
  log_at?: string | null
  log_type?: string | null
  status?: string | null
  late_min?: number | null
  early_min?: number | null
  ot_min?: number | null
}

function bangkokYmdHm(iso: string): { ymd: string; hm: string } {
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return { ymd: "", hm: "" }
  const s = new Date(ms + 7 * 3600_000).toISOString()
  return { ymd: s.slice(0, 10), hm: s.slice(11, 16) }
}

async function runAttendance(ctx: ErpToolContext, args: Record<string, unknown>): Promise<ErpToolOutcome> {
  const store = resolveStore(ctx, args.store)
  if (!store || store === "All") return errorOutcome("근태는 매장 하나를 지정해야 합니다.")
  const today = getBangkokTodayDateString()
  const startArg = normalizeYmd(args.start) || today
  const { start, end, clamped } = resolveRange(ctx, startArg, normalizeYmd(args.end) || startArg, 1)
  const { startISO, endISOExclusive } = bangkokDateRangeToUtc(start, end)
  const employee = String(args.employee || "").trim()
  const parts = [`log_at=gte.${encodeURIComponent(startISO)}`, `log_at=lt.${encodeURIComponent(endISOExclusive)}`]
  if (employee) parts.push(`name=ilike.${encodeURIComponent(`*${employee}*`)}`)
  const fragments = attendanceStoreNamePostgrestFilterFragments(store)
  const filters = (fragments.length ? fragments : [`store_name=eq.${encodeURIComponent(store)}`]).map((f) =>
    [f, ...parts].join("&")
  )
  const chunks = await Promise.all(
    filters.map((filter) =>
      selectWithSaasTenantFallback("attendance_logs", ctx.tenantScope, filter, (scopedFilter) =>
        supabaseSelectFilter("attendance_logs", scopedFilter, {
          select: "id,name,log_at,log_type,status,late_min,early_min,ot_min",
          order: "log_at.asc",
          limit: 5000,
        })
      ).catch(() => [])
    )
  )
  const seen = new Set<number>()
  const rows = (chunks.flat() as AttendanceRow[]).filter((r) => {
    if (r.id == null) return true
    if (seen.has(r.id)) return false
    seen.add(r.id)
    return true
  })

  type Agg = { name: string; days: Set<string>; late: number; lateMin: number; earlyMin: number; otMin: number; firstIn?: string; lastOut?: string }
  const byName = new Map<string, Agg>()
  for (const r of rows) {
    const name = String(r.name || "").trim() || "?"
    const a = byName.get(name) || { name, days: new Set<string>(), late: 0, lateMin: 0, earlyMin: 0, otMin: 0 }
    const { ymd, hm } = bangkokYmdHm(String(r.log_at || ""))
    const type = String(r.log_type || "").trim()
    if (type === "출근") {
      if (ymd) a.days.add(ymd)
      if (!a.firstIn) a.firstIn = hm
      if (num(r.late_min) > 0) {
        a.late += 1
        a.lateMin += num(r.late_min)
      }
    } else if (type === "퇴근") {
      a.lastOut = hm
      a.earlyMin += Math.max(0, num(r.early_min))
      a.otMin += Math.max(0, num(r.ot_min))
    }
    byName.set(name, a)
  }
  const singleDay = start === end
  const employees = [...byName.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 60)
    .map((a) => ({
      name: a.name,
      daysIn: a.days.size,
      lateCount: a.late,
      lateMin: Math.round(a.lateMin),
      earlyLeaveMin: Math.round(a.earlyMin),
      otMin: Math.round(a.otMin),
      ...(singleDay ? { clockIn: a.firstIn ?? null, clockOut: a.lastOut ?? null } : {}),
    }))
  return outcome(
    { store, start, end, rangeClampedByPolicy: clamped, logCount: rows.length, employees },
    {
      title: `${erpToolLabel("get_attendance", ctx.lang)} · ${store} · ${start}~${end}`,
      snippet: `${employees.length} employees, ${rows.length} logs`,
    }
  )
}

async function runStoreStock(ctx: ErpToolContext, args: Record<string, unknown>): Promise<ErpToolOutcome> {
  const store = resolveStore(ctx, args.store)
  if (!store || store === "All") return errorOutcome("재고는 매장 하나를 지정해야 합니다.")
  const patterns = getStockLocationPatterns(store)
  if (!patterns.length) return errorOutcome("재고 위치를 찾지 못했습니다.")
  const invScope = await resolveInventoryTenantScope({ auth: ctx.scoped.auth })
  const rpcParams: Record<string, unknown> = {
    p_location_patterns: patterns,
    p_as_of_date: getBangkokEndOfDayUtcIso(getBangkokTodayDateString()),
  }
  if (invScope.enforce && invScope.tenantId) rpcParams.p_tenant_id = invScope.tenantId
  const [stockRows, items] = await Promise.all([
    supabaseRpc<{ item_code?: string; total_qty?: number }[]>("get_store_stock", rpcParams).catch(() => null),
    supabaseSelectFilter("items", appendInventoryTenantFilter("", invScope), {
      select: "code,name,unit,category",
      order: "id.asc",
      limit: 20000,
    }).catch(() => []) as Promise<{ code?: string; name?: string; unit?: string; category?: string }[]>,
  ])
  if (stockRows == null) return errorOutcome("재고 집계(get_store_stock)를 불러오지 못했습니다.")
  const itemByCode = new Map((items || []).map((i) => [String(i.code || "").trim(), i]))
  const keyword = String(args.keyword || "").trim().toLowerCase()
  const list = stockRows
    .map((r) => {
      const code = String(r.item_code || "").trim()
      const it = itemByCode.get(code)
      return { code, name: String(it?.name || ""), unit: String(it?.unit || ""), category: String(it?.category || ""), qty: Math.round(num(r.total_qty) * 100) / 100 }
    })
    .filter((r) => r.code && (!keyword || r.code.toLowerCase().includes(keyword) || r.name.toLowerCase().includes(keyword)))
    .sort((a, b) => a.name.localeCompare(b.name))
  const limit = clampInt(args.limit, 50, 150)
  return outcome(
    { store, asOf: getBangkokTodayDateString(), itemCount: list.length, items: list.slice(0, limit) },
    { title: `${erpToolLabel("get_store_stock", ctx.lang)} · ${store}`, snippet: `${list.length} items${keyword ? ` (${keyword})` : ""}` }
  )
}

async function runWeather(ctx: ErpToolContext, args: Record<string, unknown>): Promise<ErpToolOutcome> {
  const store = resolveStore(ctx, args.store)
  const today = getBangkokTodayDateString()
  const start = normalizeYmd(args.start) || today
  const end = normalizeYmd(args.end) || start
  const ext = await getExternalContextSummary({ scoped: ctx.scoped, store: store || "All", start, end, limit: 31 })
  return outcome(
    { summary: ext.summaryText, signals: ext.signals.slice(0, 31) },
    { title: `${erpToolLabel("get_weather_holidays", ctx.lang)} · ${store || "All"} · ${start}~${end}`, snippet: ext.summaryText }
  )
}

async function runDocs(ctx: ErpToolContext, args: Record<string, unknown>): Promise<ErpToolOutcome> {
  const query = String(args.query || "").trim()
  if (!query) return errorOutcome("query is required")
  const { chunks, citations } = await retrieveKnowledgeContext(query, ctx.scoped, 5)
  return {
    content: JSON.stringify(
      chunks.map((c, i) => ({ ref: i + 1, title: c.title, source: c.source, content: c.content.slice(0, 1200) }))
    ).slice(0, MAX_TOOL_CONTENT_CHARS),
    citations,
  }
}

const RUNNERS: Record<ErpToolName, (ctx: ErpToolContext, args: Record<string, unknown>) => Promise<ErpToolOutcome>> = {
  get_pos_sales: runPosSales,
  get_kitchen_times: runKitchenTimes,
  get_store_ops: runStoreOps,
  get_staffing: runStaffing,
  get_attendance: runAttendance,
  get_store_stock: runStoreStock,
  get_weather_holidays: runWeather,
  search_erp_docs: runDocs,
}

export async function executeErpTool(ctx: ErpToolContext, name: string, rawArgs: string): Promise<ErpToolOutcome> {
  const allowed = erpToolsForPolicy(ctx.policy).some((t) => t.function.name === name)
  if (!allowed) return errorOutcome(`이 권한으로는 ${name} 도구를 쓸 수 없습니다.`)
  let args: Record<string, unknown> = {}
  try {
    args = rawArgs ? (JSON.parse(rawArgs) as Record<string, unknown>) : {}
  } catch {
    return errorOutcome("도구 인자 JSON 파싱 실패")
  }
  try {
    return await RUNNERS[name as ErpToolName](ctx, args)
  } catch (e) {
    return errorOutcome(e instanceof Error ? e.message : String(e))
  }
}
