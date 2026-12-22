import "server-only"

import { addBangkokCalendarDays, getBangkokTodayDateString } from "@/lib/bangkok-time"
import { attendanceStoreNamePostgrestFilterFragments } from "@/lib/attendance-utils"
import { selectWithSaasTenantFallback, type SaasTenantScope } from "@/lib/saas-tenant-scope"
import { supabaseSelectFilterAllPages } from "@/lib/supabase-server"
import type { AiFact, AiFactTone } from "@/lib/ai/ai-fact"
import type { AiDataPolicy } from "@/lib/ai/policy"
import type { AiResponseLang } from "@/lib/ai/llm-locale"
import type { StoreOpsInsight } from "@/lib/ai/store-ops-advisor"
import type { AiCitation, AiScopedAuth } from "@/lib/ai/types"

export type ErpToolName =
  | "get_pos_sales"
  | "get_kitchen_times"
  | "get_store_ops"
  | "get_staffing"
  | "get_attendance"
  | "get_schedule_attendance"
  | "get_store_stock"
  | "get_complaints"
  | "get_daily_close"
  | "get_store_orders"
  | "get_delivery_ops"
  | "get_menu_cost"
  | "get_weather_holidays"
  | "search_erp_docs"

export type ErpStoreEntry = { code: string; names: string[] }

export type ErpToolContext = {
  scoped: AiScopedAuth
  policy: AiDataPolicy
  tenantScope: SaasTenantScope
  lang: AiResponseLang
  stores: ErpStoreEntry[]
  /** 기존 API 핸들러를 같은 사용자 권한으로 재사용할 때 전달 (Authorization·Cookie) */
  authHeaders?: Record<string, string>
}

export type ErpToolOutcome = {
  /** 모델에게 돌려줄 JSON 문자열 */
  content: string
  citations: AiCitation[]
  facts?: AiFact[]
  storeOps?: StoreOpsInsight
}

export const MAX_TOOL_CONTENT_CHARS = 9000

const TOOL_LABELS: Record<ErpToolName, Record<AiResponseLang, string>> = {
  get_pos_sales: { ko: "POS 매출 집계", en: "POS sales", th: "ยอดขาย POS" },
  get_kitchen_times: { ko: "조리·서빙 소요시간", en: "Kitchen / serve times", th: "เวลาทำอาหาร/เสิร์ฟ" },
  get_store_ops: { ko: "매출 대비 본사매입", en: "Sales vs HQ purchase", th: "ยอดขายเทียบซื้อจากสำนักงานใหญ่" },
  get_staffing: { ko: "인원 현황·적정인원", en: "Staffing vs target", th: "จำนวนพนักงานเทียบเป้า" },
  get_attendance: { ko: "근태 기록", en: "Attendance logs", th: "บันทึกเข้า-ออกงาน" },
  get_schedule_attendance: { ko: "근무표 대비 출근", en: "Schedule vs attendance", th: "ตารางงานเทียบการเข้างาน" },
  get_store_stock: { ko: "매장 재고", en: "Store stock", th: "สต็อกสาขา" },
  get_complaints: { ko: "고객 불만", en: "Customer complaints", th: "ข้อร้องเรียนลูกค้า" },
  get_daily_close: { ko: "일마감·정산 차액", en: "Daily close / variance", th: "ปิดยอดรายวัน/ส่วนต่าง" },
  get_store_orders: { ko: "매장 발주", en: "Store purchase orders", th: "ใบสั่งของสาขา" },
  get_delivery_ops: { ko: "배달앱 운영", en: "Delivery apps", th: "แอปเดลิเวอรี" },
  get_menu_cost: { ko: "메뉴 원가율", en: "Menu cost ratio", th: "ต้นทุนเมนู" },
  get_weather_holidays: { ko: "날씨·휴일", en: "Weather / holidays", th: "สภาพอากาศ/วันหยุด" },
  search_erp_docs: { ko: "내부 문서 검색", en: "Internal docs", th: "ค้นหาเอกสารภายใน" },
}

export function erpToolLabel(name: string, lang: AiResponseLang): string {
  const row = TOOL_LABELS[name as ErpToolName]
  return row ? row[lang] : name
}

const FACT_LABELS: Record<string, Record<AiResponseLang, string>> = {
  sales_total: { ko: "매출", en: "Sales", th: "ยอดขาย" },
  orders: { ko: "주문 수", en: "Orders", th: "ออเดอร์" },
  guests: { ko: "객수", en: "Guests", th: "ลูกค้า" },
  clocked_in: { ko: "출근 인원", en: "Clocked in", th: "คนเข้างาน" },
  attendance_logs: { ko: "근태 기록 건수", en: "Attendance logs", th: "บันทึกเข้าออก" },
  scheduled: { ko: "근무 예정", en: "Scheduled", th: "ตามตาราง" },
  absent: { ko: "미출근", en: "No-show", th: "ไม่มาทำงาน" },
  late: { ko: "지각", en: "Late", th: "มาสาย" },
  not_yet: { ko: "출근 시각 전", en: "Not yet due", th: "ยังไม่ถึงเวลา" },
  on_leave: { ko: "휴가", en: "On leave", th: "ลา" },
  unscheduled: { ko: "근무표 없이 출근", en: "Unscheduled", th: "เข้างานนอกตาราง" },
  kitchen_avg: { ko: "평균 조리(분)", en: "Avg kitchen (min)", th: "เวลาทำเฉลี่ย (นาที)" },
  kitchen_p90: { ko: "느린 10% 조리(분)", en: "P90 kitchen (min)", th: "P90 เวลาทำ (นาที)" },
  stock_items: { ko: "재고 품목 수", en: "Stock items", th: "รายการสต็อก" },
  complaints: { ko: "불만 건수", en: "Complaints", th: "ข้อร้องเรียน" },
  complaints_open: { ko: "미처리 불만", en: "Open complaints", th: "ยังไม่ปิดเรื่อง" },
  close_records: { ko: "정산 대상", en: "Close checks", th: "รายการปิดยอด" },
  close_missing: { ko: "미마감", en: "Not closed", th: "ยังไม่ปิดยอด" },
  close_diff: { ko: "정산 차액 합계", en: "Close variance", th: "ส่วนต่างรวม" },
  store_orders: { ko: "발주 건수", en: "Orders to HQ", th: "ใบสั่งของ" },
  store_orders_pending: { ko: "승인 대기 발주", en: "Pending approval", th: "รออนุมัติ" },
  store_orders_amount: { ko: "발주 금액", en: "Order amount", th: "ยอดสั่งของ" },
  delivery_orders: { ko: "배달 주문", en: "Delivery orders", th: "ออเดอร์เดลิเวอรี" },
  delivery_cancels: { ko: "배달 취소", en: "Delivery cancels", th: "ยกเลิกเดลิเวอรี" },
  delivery_cancel_rate: { ko: "배달 취소율", en: "Cancel rate", th: "อัตรายกเลิก" },
  grab_status: { ko: "Grab 영업 상태", en: "Grab store status", th: "สถานะร้าน Grab" },
  menu_count: { ko: "분석 메뉴 수", en: "Menus analyzed", th: "จำนวนเมนู" },
  menu_cost_ratio_avg: { ko: "평균 원가율", en: "Avg cost ratio", th: "ต้นทุนเฉลี่ย" },
  menu_high_cost: { ko: "원가율 기준 초과 메뉴", en: "Over threshold", th: "เกินเกณฑ์" },
  menu_no_bom: { ko: "레시피 미등록", en: "No recipe", th: "ไม่มีสูตร" },
}

export function makeFact(
  ctx: Pick<ErpToolContext, "lang">,
  tool: ErpToolName,
  key: string,
  value: number | string,
  opts?: { unit?: string; context?: string; tone?: AiFactTone }
): AiFact {
  const label = FACT_LABELS[key]?.[ctx.lang] || key
  return { key, label, value, tool, ...opts }
}

export function normalizeYmd(v: unknown): string {
  const s = String(v ?? "").trim().slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ""
}

export function resolveStore(ctx: ErpToolContext, raw: unknown): string {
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

export function resolveRange(
  ctx: ErpToolContext,
  startRaw: unknown,
  endRaw: unknown,
  defaultDays: number,
  maxDays?: number
) {
  const today = getBangkokTodayDateString()
  let end = normalizeYmd(endRaw) || today
  if (end > today) end = today
  let start = normalizeYmd(startRaw) || addBangkokCalendarDays(end, -(defaultDays - 1))
  if (start > end) start = end
  const limitDays = Math.min(ctx.policy.maxDateRangeDays, maxDays ?? ctx.policy.maxDateRangeDays)
  const minStart = addBangkokCalendarDays(end, -(limitDays - 1))
  const clamped = start < minStart
  if (clamped) start = minStart
  return { start, end, clamped }
}

export function num(v: unknown): number {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}

export function clampInt(v: unknown, def: number, max: number): number {
  const n = Math.trunc(Number(v))
  if (!Number.isFinite(n) || n <= 0) return def
  return Math.min(n, max)
}

export function outcome(
  data: unknown,
  citation: Omit<AiCitation, "id" | "source">,
  extra?: Partial<ErpToolOutcome>
): ErpToolOutcome {
  const content = JSON.stringify(data)
  return {
    content: content.length > MAX_TOOL_CONTENT_CHARS ? `${content.slice(0, MAX_TOOL_CONTENT_CHARS)}…(truncated)` : content,
    citations: [{ id: `erp-${citation.title}-${Date.now()}`, source: "erp-data", ...citation }],
    ...extra,
  }
}

export function errorOutcome(message: string): ErpToolOutcome {
  return { content: JSON.stringify({ error: message }), citations: [] }
}

/**
 * store_name 컬럼 테이블(근태·근무표·불만·발주)을 매장 표기 변형(CM Silom / Silom)까지 포함해 조회.
 * 전 매장이면 매장 필터 없이 한 번만 조회한다. id 기준 중복 제거.
 */
export async function selectByStoreNameVariants<T extends { id?: number | string | null }>(input: {
  ctx: ErpToolContext
  table: string
  store: string
  parts: string[]
  select: string
  /** 컬럼 미배포 DB(예: employee_id 없음)에서 재시도할 select */
  fallbackSelect?: string
  order: string
  maxRows: number
}): Promise<T[]> {
  const isAll = input.store === "All"
  const fragments = isAll ? [""] : attendanceStoreNamePostgrestFilterFragments(input.store)
  const storeFilters = fragments.length ? fragments : [`store_name=eq.${encodeURIComponent(input.store)}`]
  const pull = (base: string, select: string) =>
    selectWithSaasTenantFallback(input.table, input.ctx.tenantScope, base, (filter) =>
      supabaseSelectFilterAllPages(input.table, filter, { select, order: input.order, maxRows: input.maxRows })
    )
  const chunks = await Promise.all(
    storeFilters.map(async (f) => {
      const base = [f, ...input.parts].filter(Boolean).join("&")
      try {
        return await pull(base, input.select)
      } catch {
        if (!input.fallbackSelect) return []
        return pull(base, input.fallbackSelect).catch(() => [])
      }
    })
  )
  const seen = new Set<string>()
  return (chunks.flat() as T[]).filter((r) => {
    if (r.id == null) return true
    const k = String(r.id)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

/** 동시 실행 수 제한 map */
export async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  })
  await Promise.all(workers)
  return out
}
