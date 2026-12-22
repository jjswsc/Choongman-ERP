import "server-only"

import { NextRequest } from "next/server"
import { addBangkokCalendarDays, getBangkokDateTimeString, getBangkokTodayDateString } from "@/lib/bangkok-time"
import { bangkokDateRangeToUtc } from "@/lib/attendance-utils"
import { supabaseSelectFilter, supabaseSelectFilterAllPages } from "@/lib/supabase-server"
import { selectWithSaasTenantFallback } from "@/lib/saas-tenant-scope"
import { computePosCloseSnapshot } from "@/lib/pos-close-engine/snapshot"
import { tryFetchPosSalesAnalyticsAggIgnoreTimeout } from "@/lib/pos-sales-analytics-rpc-server"
import { appendStoreCodeFilterAsync } from "@/lib/pos-sales-store-filter"
import { resolveGrabMenuNotificationMerchantIDsForStore } from "@/lib/grab-resolve-menu-notification-merchants"
import { grabGetStoreStatus } from "@/lib/grab-partner-api"
import {
  summarizeScheduleVsAttendance,
  type LeaveRowInput,
  type ScheduleLogInput,
  type ScheduleRowInput,
} from "@/lib/ai/erp-schedule-attendance"
import {
  COMPLAINT_OPEN_STATUSES,
  deliveryPlatformFromMemo,
  normalizeDeliveryPlatformKey,
  summarizeComplaints,
  summarizeDailyClose,
  summarizeDeliveryOps,
  summarizeMenuCost,
  summarizeStoreOrders,
  type ComplaintRowInput,
  type MenuCostRowInput,
  type StoreOrderRowInput,
} from "@/lib/ai/erp-ops-summaries"
import {
  clampInt,
  erpToolLabel,
  errorOutcome,
  makeFact,
  mapWithConcurrency,
  normalizeYmd,
  num,
  outcome,
  resolveRange,
  resolveStore,
  selectByStoreNameVariants,
  type ErpToolContext,
  type ErpToolOutcome,
} from "@/lib/ai/erp-tool-helpers"

function rangeLabel(store: string, start: string, end: string): string {
  return start === end ? `${store} · ${start}` : `${store} · ${start}~${end}`
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))])
}

/* ───────── 근무표 대비 출근 ───────── */

export async function loadScheduleAttendanceRows(
  ctx: ErpToolContext,
  store: string,
  start: string,
  end: string
): Promise<{ schedules: ScheduleRowInput[]; logs: ScheduleLogInput[]; leaves: LeaveRowInput[] }> {
  const { startISO, endISOExclusive } = bangkokDateRangeToUtc(start, end)
  const [schedules, logs, leaves] = await Promise.all([
    selectByStoreNameVariants<ScheduleRowInput & { id?: number }>({
      ctx,
      table: "schedules",
      store,
      parts: [`schedule_date=gte.${start}`, `schedule_date=lte.${end}`],
      select: "id,schedule_date,store_name,name,employee_id,plan_in,plan_in_prev_day",
      fallbackSelect: "id,schedule_date,store_name,name,plan_in",
      order: "schedule_date.asc",
      maxRows: 20000,
    }),
    selectByStoreNameVariants<ScheduleLogInput & { id?: number }>({
      ctx,
      table: "attendance_logs",
      store,
      parts: [
        `log_at=gte.${encodeURIComponent(startISO)}`,
        `log_at=lt.${encodeURIComponent(endISOExclusive)}`,
        `log_type=eq.${encodeURIComponent("출근")}`,
      ],
      select: "id,name,store_name,employee_id,log_at,log_type,late_min",
      fallbackSelect: "id,name,store_name,log_at,log_type,late_min",
      order: "log_at.asc",
      maxRows: 20000,
    }),
    (async () => {
      const filter = `leave_date=gte.${start}&leave_date=lte.${end}&status=eq.${encodeURIComponent("승인")}`
      const pull = (select: string) =>
        selectWithSaasTenantFallback("leave_requests", ctx.tenantScope, filter, (f) =>
          supabaseSelectFilter("leave_requests", f, { limit: 3000, select })
        )
      try {
        return ((await pull("name,leave_date,status,employee_id")) || []) as LeaveRowInput[]
      } catch {
        return ((await pull("name,leave_date,status").catch(() => [])) || []) as LeaveRowInput[]
      }
    })(),
  ])
  return { schedules, logs, leaves }
}

export async function runScheduleAttendance(ctx: ErpToolContext, args: Record<string, unknown>): Promise<ErpToolOutcome> {
  const store = resolveStore(ctx, args.store)
  if (!store) return errorOutcome("매장 정보가 없어 조회할 수 없습니다.")
  const today = getBangkokTodayDateString()
  const startArg = normalizeYmd(args.start) || today
  const { start, end, clamped } = resolveRange(ctx, startArg, normalizeYmd(args.end) || startArg, 1, 14)
  const { schedules, logs, leaves } = await loadScheduleAttendanceRows(ctx, store, start, end)

  const nowStr = getBangkokDateTimeString()
  const summary = summarizeScheduleVsAttendance({
    schedules,
    logs,
    leaves,
    now: { ymd: nowStr.slice(0, 10), hm: nowStr.slice(11, 16) },
  })
  const label = rangeLabel(store, start, end)
  const tool = "get_schedule_attendance" as const
  return outcome(
    { store, start, end, rangeClampedByPolicy: clamped, ...summary, byStore: store === "All" ? summary.byStore : undefined },
    {
      title: `${erpToolLabel(tool, ctx.lang)} · ${label}`,
      snippet: `scheduled ${summary.scheduledCount}, in ${summary.clockedInScheduled}, no-show ${summary.absentCount}, late ${summary.lateCount}`,
    },
    {
      facts: [
        makeFact(ctx, tool, "scheduled", summary.scheduledCount, { context: label }),
        makeFact(ctx, tool, "clocked_in", summary.clockedInScheduled + summary.unscheduledCount, { context: label }),
        makeFact(ctx, tool, "absent", summary.absentCount, { context: label, tone: summary.absentCount ? "bad" : "good" }),
        makeFact(ctx, tool, "late", summary.lateCount, { context: label, tone: summary.lateCount ? "warn" : "good" }),
        ...(summary.notYetCount ? [makeFact(ctx, tool, "not_yet", summary.notYetCount, { context: label })] : []),
        ...(summary.onLeaveCount ? [makeFact(ctx, tool, "on_leave", summary.onLeaveCount, { context: label })] : []),
        ...(summary.unscheduledCount
          ? [makeFact(ctx, tool, "unscheduled", summary.unscheduledCount, { context: label, tone: "warn" })]
          : []),
      ],
    }
  )
}

/* ───────── 고객 불만 ───────── */

export async function runComplaints(ctx: ErpToolContext, args: Record<string, unknown>): Promise<ErpToolOutcome> {
  const store = resolveStore(ctx, args.store)
  if (!store) return errorOutcome("매장 정보가 없어 조회할 수 없습니다.")
  const { start, end, clamped } = resolveRange(ctx, args.start, args.end, 30)
  const openOnly = args.open_only === true || String(args.open_only) === "true"
  const parts = [`log_date=gte.${start}`, `log_date=lte.${end}`]
  if (openOnly) parts.push(`status=in.(${COMPLAINT_OPEN_STATUSES.map((s) => encodeURIComponent(s)).join(",")})`)
  const rows = await selectByStoreNameVariants<ComplaintRowInput>({
    ctx,
    table: "complaint_logs",
    store,
    parts,
    select: "id,number,log_date,store_name,platform,complaint_type,menu,title,severity,status",
    order: "log_date.desc,id.desc",
    maxRows: 5000,
  })
  const summary = summarizeComplaints(rows, { splitByStore: store === "All" })
  const label = rangeLabel(store, start, end)
  const tool = "get_complaints" as const
  return outcome(
    { store, start, end, openOnly, rangeClampedByPolicy: clamped, ...summary },
    { title: `${erpToolLabel(tool, ctx.lang)} · ${label}`, snippet: `total ${summary.total}, open ${summary.openCount}` },
    {
      facts: [
        makeFact(ctx, tool, "complaints", summary.total, { context: label }),
        makeFact(ctx, tool, "complaints_open", summary.openCount, { context: label, tone: summary.openCount ? "warn" : "good" }),
      ],
    }
  )
}

/* ───────── 일마감·정산 차액 ───────── */

export async function runDailyClose(ctx: ErpToolContext, args: Record<string, unknown>): Promise<ErpToolOutcome> {
  const store = resolveStore(ctx, args.store)
  if (!store) return errorOutcome("매장 정보가 없어 조회할 수 없습니다.")
  const yesterday = addBangkokCalendarDays(getBangkokTodayDateString(), -1)
  const isAll = store === "All"
  const endArg = normalizeYmd(args.end) || normalizeYmd(args.start) || yesterday
  const { start, end, clamped } = resolveRange(ctx, isAll ? endArg : normalizeYmd(args.start) || endArg, endArg, 1, isAll ? 1 : 7)
  const dates: string[] = []
  for (let d = start; d <= end; d = addBangkokCalendarDays(d, 1)) dates.push(d)
  const storeCodes = isAll ? ctx.stores.map((s) => s.code) : [store]
  if (!storeCodes.length) return errorOutcome("매장 목록이 없습니다.")
  const jobs = storeCodes.flatMap((code) => dates.map((date) => ({ code, date })))
  const snaps = (
    await mapWithConcurrency(jobs, 6, (j) =>
      computePosCloseSnapshot({ storeCode: j.code, businessDate: j.date, tenantScope: ctx.tenantScope }).catch(() => null)
    )
  ).filter((s): s is NonNullable<typeof s> => s != null)
  const summary = summarizeDailyClose(snaps)
  const label = rangeLabel(store, start, end)
  const tool = "get_daily_close" as const
  return outcome(
    {
      store,
      start,
      end,
      rangeClampedByPolicy: clamped,
      note: isAll ? "전 매장은 하루 단위로만 조회한다. 여러 날이 필요하면 매장을 지정한다(최대 7일)." : undefined,
      ...summary,
    },
    {
      title: `${erpToolLabel(tool, ctx.lang)} · ${label}`,
      snippet: `checked ${summary.checked}, missing ${summary.missingCount}, diff ${summary.diffCount}`,
    },
    {
      facts: [
        makeFact(ctx, tool, "close_records", summary.checked, { context: label }),
        makeFact(ctx, tool, "close_missing", summary.missingCount, { context: label, tone: summary.missingCount ? "bad" : "good" }),
        makeFact(ctx, tool, "close_diff", summary.diffTotal, {
          unit: "THB",
          context: label,
          tone: summary.diffCount ? "warn" : "good",
        }),
      ],
    }
  )
}

/* ───────── 매장 발주 ───────── */

export async function runStoreOrders(ctx: ErpToolContext, args: Record<string, unknown>): Promise<ErpToolOutcome> {
  const store = resolveStore(ctx, args.store)
  if (!store) return errorOutcome("매장 정보가 없어 조회할 수 없습니다.")
  const { start, end, clamped } = resolveRange(ctx, args.start, args.end, 14)
  const rows = await selectByStoreNameVariants<StoreOrderRowInput>({
    ctx,
    table: "orders",
    store,
    parts: [`order_date=gte.${start}`, `order_date=lte.${encodeURIComponent(`${end}T23:59:59.999Z`)}`],
    select: "id,order_date,store_name,total,status,delivery_status,received_indices,reject_reason",
    order: "order_date.desc",
    maxRows: 5000,
  })
  const summary = summarizeStoreOrders(rows, { today: getBangkokTodayDateString(), splitByStore: store === "All" })
  const label = rangeLabel(store, start, end)
  const tool = "get_store_orders" as const
  return outcome(
    { store, start, end, rangeClampedByPolicy: clamped, currency: "THB", ...summary },
    {
      title: `${erpToolLabel(tool, ctx.lang)} · ${label}`,
      snippet: `orders ${summary.orderCount}, pending ${summary.pendingCount}, ${summary.amountTotal.toLocaleString("en-US")} THB`,
    },
    {
      facts: [
        makeFact(ctx, tool, "store_orders", summary.orderCount, { context: label }),
        makeFact(ctx, tool, "store_orders_amount", summary.amountTotal, { unit: "THB", context: label }),
        makeFact(ctx, tool, "store_orders_pending", summary.pendingCount, {
          context: label,
          tone: summary.pendingCount ? "warn" : "good",
        }),
      ],
    }
  )
}

/* ───────── 배달앱 ───────── */

const NON_DELIVERY_KEYS = new Set(["", "-", "none", "dinein", "dine_in", "pos", "other"])

export async function runDeliveryOps(ctx: ErpToolContext, args: Record<string, unknown>): Promise<ErpToolOutcome> {
  const store = resolveStore(ctx, args.store)
  if (!store) return errorOutcome("매장 정보가 없어 조회할 수 없습니다.")
  const isAll = store === "All"
  const { start, end, clamped } = resolveRange(ctx, args.start, args.end, 7, 31)
  const { startISO, endISOExclusive } = bangkokDateRangeToUtc(start, end)

  const cancelBase = `created_at=gte.${encodeURIComponent(startISO)}&created_at=lt.${encodeURIComponent(endISOExclusive)}&status=in.(cancelled,canceled,refunded,void)`
  const cancelFilter = isAll ? cancelBase : await appendStoreCodeFilterAsync(cancelBase, [store])

  const [aggRows, cancelRows, grab] = await Promise.all([
    tryFetchPosSalesAnalyticsAggIgnoreTimeout({
      startStr: start,
      endStr: end,
      storeCodes: isAll ? undefined : [store],
      aggMode: "delivery_platform",
      tenantScope: ctx.tenantScope,
    }),
    selectWithSaasTenantFallback("pos_orders", ctx.tenantScope, cancelFilter, (f) =>
      supabaseSelectFilterAllPages("pos_orders", f, {
        select: "id,store_code,delivery_app_code,memo",
        order: "created_at.asc",
        maxRows: 20000,
      })
    ).catch(() => []) as Promise<{ store_code?: string; delivery_app_code?: string | null; memo?: string | null }[]>,
    isAll
      ? Promise.resolve(null)
      : withTimeout(
          (async () => {
            const ids = await resolveGrabMenuNotificationMerchantIDsForStore(store)
            if (!ids.length) return null
            const st = await grabGetStoreStatus(ids[0])
            return { merchantID: ids[0], isOpen: st?.isOpen ?? null, closeReason: st?.closeReason || null }
          })().catch(() => null),
          4000
        ),
  ])
  if (aggRows == null) return errorOutcome("배달 매출 집계가 시간 초과 또는 오류로 실패했습니다. 기간을 줄여 다시 시도하세요.")

  const sales = aggRows
    .map((r) => ({ platform: normalizeDeliveryPlatformKey(r.bucket_key), orders: num(r.order_count), total: num(r.total) }))
    .filter((r) => !NON_DELIVERY_KEYS.has(r.platform))
  const cancels = (cancelRows || [])
    .map((r) => ({ platform: normalizeDeliveryPlatformKey(r.delivery_app_code) || deliveryPlatformFromMemo(r.memo) }))
    .filter((r) => !NON_DELIVERY_KEYS.has(r.platform))
  const summary = summarizeDeliveryOps({ sales, cancels })
  const label = rangeLabel(store, start, end)
  const tool = "get_delivery_ops" as const
  return outcome(
    {
      store,
      start,
      end,
      rangeClampedByPolicy: clamped,
      currency: "THB",
      note: "sales·completedOrders는 완료 매출 기준, cancels는 같은 기간 생성 후 취소·환불된 배달 주문 수.",
      ...summary,
      grabLiveStatus: grab,
    },
    {
      title: `${erpToolLabel(tool, ctx.lang)} · ${label}`,
      snippet: `orders ${summary.completedOrders}, cancels ${summary.cancels}${summary.cancelRatePct != null ? ` (${summary.cancelRatePct}%)` : ""}`,
    },
    {
      facts: [
        makeFact(ctx, tool, "delivery_orders", summary.completedOrders, { context: label }),
        makeFact(ctx, tool, "sales_total", summary.sales, { unit: "THB", context: `${label} · delivery` }),
        makeFact(ctx, tool, "delivery_cancels", summary.cancels, { context: label, tone: summary.cancels ? "warn" : "good" }),
        ...(summary.cancelRatePct != null
          ? [makeFact(ctx, tool, "delivery_cancel_rate", summary.cancelRatePct, { unit: "%", context: label })]
          : []),
        ...(grab && grab.isOpen != null
          ? [
              makeFact(ctx, tool, "grab_status", grab.isOpen ? "OPEN" : `CLOSED${grab.closeReason ? ` (${grab.closeReason})` : ""}`, {
                context: store,
                tone: grab.isOpen ? "good" : "bad",
              }),
            ]
          : []),
      ],
    }
  )
}

/* ───────── 메뉴 원가율 ───────── */

export async function runMenuCost(ctx: ErpToolContext, args: Record<string, unknown>): Promise<ErpToolOutcome> {
  if (!ctx.authHeaders || !Object.keys(ctx.authHeaders).length) {
    return errorOutcome("원가 분석은 로그인한 사용자 요청에서만 조회할 수 있습니다.")
  }
  const { GET } = await import("@/app/api/getPosMenuCostAnalysis/route")
  const res = await GET(
    new NextRequest(new URL("/api/getPosMenuCostAnalysis?summary=1", "http://ai-internal.local"), {
      headers: ctx.authHeaders,
    })
  )
  if (res.status === 401 || res.status === 403) return errorOutcome("이 계정은 메뉴 원가 분석을 조회할 권한이 없습니다.")
  if (!res.ok) return errorOutcome(`원가 분석 조회 실패 (${res.status})`)
  const rows = ((await res.json().catch(() => [])) || []) as MenuCostRowInput[]
  if (!Array.isArray(rows) || !rows.length) return errorOutcome("원가 분석 데이터가 없습니다.")

  const channel = String(args.channel || "").toLowerCase() === "delivery" ? "delivery" : "hall"
  const thresholdPct = Math.min(100, Math.max(1, Number(args.threshold_pct) || 40))
  const summary = summarizeMenuCost(rows, {
    channel,
    thresholdPct,
    keyword: String(args.keyword || ""),
    includeOptions: args.include_options === true,
    limit: clampInt(args.limit, 25, 80),
    sort: String(args.sort || "") === "low" ? "low" : "high",
  })
  const tool = "get_menu_cost" as const
  const label = `${channel}${args.keyword ? ` · ${String(args.keyword)}` : ""}`
  return outcome(
    {
      ...summary,
      note: "costRatioPct = 레시피(BOM) 원가 ÷ 판매가. 판매가는 메뉴 등록 가격(VAT 포함 여부는 메뉴 설정). 전 매장 공통 레시피 기준.",
    },
    {
      title: `${erpToolLabel(tool, ctx.lang)} · ${label}`,
      snippet: `menus ${summary.menuCount}, avg ${summary.avgCostRatioPct ?? "-"}%, over ${thresholdPct}%: ${summary.overThresholdCount}`,
    },
    {
      facts: [
        makeFact(ctx, tool, "menu_count", summary.menuCount, { context: label }),
        ...(summary.avgCostRatioPct != null
          ? [makeFact(ctx, tool, "menu_cost_ratio_avg", summary.avgCostRatioPct, { unit: "%", context: label })]
          : []),
        makeFact(ctx, tool, "menu_high_cost", summary.overThresholdCount, {
          context: `${label} · >${thresholdPct}%`,
          tone: summary.overThresholdCount ? "warn" : "good",
        }),
        makeFact(ctx, tool, "menu_no_bom", summary.noRecipeCount, { context: label, tone: summary.noRecipeCount ? "warn" : "good" }),
      ],
    }
  )
}
