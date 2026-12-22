/** AI 도구용 운영 데이터 요약 (순수 함수 — 테스트 대상) */

function num(v: unknown): number {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}

function countBy<T>(rows: T[], keyOf: (r: T) => string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const r of rows) {
    const k = keyOf(r) || "-"
    out[k] = (out[k] || 0) + 1
  }
  return out
}

/* ───────── 고객 불만 ───────── */

export const COMPLAINT_OPEN_STATUSES = ["접수", "조사중", "보류"] as const

export type ComplaintRowInput = {
  id?: number | null
  number?: string | null
  log_date?: string | null
  store_name?: string | null
  platform?: string | null
  complaint_type?: string | null
  menu?: string | null
  title?: string | null
  severity?: string | null
  status?: string | null
}

export function summarizeComplaints(rows: ComplaintRowInput[], opts: { listLimit?: number; splitByStore: boolean }) {
  const listLimit = opts.listLimit ?? 15
  const isOpen = (r: ComplaintRowInput) => (COMPLAINT_OPEN_STATUSES as readonly string[]).includes(String(r.status || "").trim())
  const open = rows.filter(isOpen)
  return {
    total: rows.length,
    openCount: open.length,
    openStatuses: [...COMPLAINT_OPEN_STATUSES],
    byStatus: countBy(rows, (r) => String(r.status || "").trim()),
    byType: countBy(rows, (r) => String(r.complaint_type || "").trim()),
    bySeverity: countBy(rows, (r) => String(r.severity || "").trim()),
    byPlatform: countBy(rows, (r) => String(r.platform || "").trim()),
    ...(opts.splitByStore ? { byStore: countBy(rows, (r) => String(r.store_name || "").trim()) } : {}),
    openItems: [...open]
      .sort((a, b) => String(a.log_date || "").localeCompare(String(b.log_date || "")))
      .slice(0, listLimit)
      .map((r) => ({
        no: String(r.number || r.id || ""),
        date: String(r.log_date || "").slice(0, 10),
        store: String(r.store_name || ""),
        type: String(r.complaint_type || ""),
        menu: String(r.menu || ""),
        title: String(r.title || "").slice(0, 80),
        severity: String(r.severity || ""),
        status: String(r.status || ""),
      })),
  }
}

/* ───────── 일마감 (결산 스냅샷) ───────── */

export type CloseSnapshotInput = {
  storeCode: string
  businessDate: string
  systemTotal: number
  settlementTotal: number
  diffTotal: number
  hasSettlement: boolean
  closeStatus: "locked" | "draft"
}

export function summarizeDailyClose(snaps: CloseSnapshotInput[], opts?: { diffTolerance?: number }) {
  const tol = opts?.diffTolerance ?? 1
  const active = snaps.filter((s) => s.hasSettlement || Math.abs(s.systemTotal) > 0)
  const missing = active.filter((s) => !s.hasSettlement && s.systemTotal > 0)
  const withDiff = active.filter((s) => s.hasSettlement && Math.abs(s.diffTotal) >= tol)
  const draft = active.filter((s) => s.hasSettlement && s.closeStatus !== "locked")
  const r = (n: number) => Math.round(n)
  return {
    checked: active.length,
    missingCount: missing.length,
    diffCount: withDiff.length,
    notLockedCount: draft.length,
    diffTotal: r(withDiff.reduce((s, x) => s + x.diffTotal, 0)),
    diffRule: "diff = POS 결제 합계(systemTotal) − 마감 입력 합계(settlementTotal). 양수면 마감 입력이 부족, 음수면 초과.",
    missing: missing.map((s) => ({ date: s.businessDate, store: s.storeCode, systemTotal: r(s.systemTotal) })),
    diffs: [...withDiff]
      .sort((a, b) => Math.abs(b.diffTotal) - Math.abs(a.diffTotal))
      .map((s) => ({
        date: s.businessDate,
        store: s.storeCode,
        systemTotal: r(s.systemTotal),
        settlementTotal: r(s.settlementTotal),
        diff: r(s.diffTotal),
        locked: s.closeStatus === "locked",
      })),
  }
}

/* ───────── 매장 발주(orders) ───────── */

export type StoreOrderRowInput = {
  id?: number | null
  order_date?: string | null
  store_name?: string | null
  total?: number | string | null
  status?: string | null
  delivery_status?: string | null
  received_indices?: unknown
  reject_reason?: string | null
}

function deliveryState(r: StoreOrderRowInput): string {
  const ds = String(r.delivery_status || "").trim()
  if (ds) return ds
  const st = String(r.status || "").trim()
  if (st === "Approved") return "배송중"
  return "-"
}

export function summarizeStoreOrders(
  rows: StoreOrderRowInput[],
  opts: { today: string; splitByStore: boolean; listLimit?: number }
) {
  const listLimit = opts.listLimit ?? 20
  const pending = rows.filter((r) => String(r.status || "").trim() === "Pending")
  const ageDays = (d: string) => {
    const a = Date.parse(`${d.slice(0, 10)}T00:00:00Z`)
    const b = Date.parse(`${opts.today}T00:00:00Z`)
    return Number.isFinite(a) && Number.isFinite(b) ? Math.max(0, Math.round((b - a) / 86_400_000)) : null
  }
  const storeTotals: Record<string, { orders: number; amount: number; pending: number }> = {}
  if (opts.splitByStore) {
    for (const r of rows) {
      const k = String(r.store_name || "").trim() || "-"
      const cur = storeTotals[k] || { orders: 0, amount: 0, pending: 0 }
      cur.orders += 1
      cur.amount += num(r.total)
      if (String(r.status || "").trim() === "Pending") cur.pending += 1
      storeTotals[k] = cur
    }
  }
  return {
    orderCount: rows.length,
    amountTotal: Math.round(rows.reduce((s, r) => s + num(r.total), 0)),
    pendingCount: pending.length,
    byStatus: countBy(rows, (r) => String(r.status || "").trim()),
    byDelivery: countBy(rows, deliveryState),
    ...(opts.splitByStore
      ? {
          byStore: Object.entries(storeTotals)
            .map(([store, v]) => ({ store, orders: v.orders, amount: Math.round(v.amount), pending: v.pending }))
            .sort((a, b) => b.amount - a.amount),
        }
      : {}),
    pendingOldest: [...pending]
      .sort((a, b) => String(a.order_date || "").localeCompare(String(b.order_date || "")))
      .slice(0, listLimit)
      .map((r) => ({
        id: r.id ?? null,
        date: String(r.order_date || "").slice(0, 10),
        store: String(r.store_name || ""),
        amount: Math.round(num(r.total)),
        ageDays: ageDays(String(r.order_date || "")),
      })),
    rejected: rows
      .filter((r) => String(r.status || "").trim() === "Rejected")
      .slice(0, 10)
      .map((r) => ({ id: r.id ?? null, store: String(r.store_name || ""), reason: String(r.reject_reason || "").slice(0, 80) })),
  }
}

/* ───────── 배달앱 ───────── */

export function normalizeDeliveryPlatformKey(raw: unknown): string {
  const s = String(raw ?? "").trim().toLowerCase().replace(/[\s_-]+/g, "")
  if (!s) return ""
  if (s.includes("grab") || s.includes("그랩")) return "grab"
  if (s.includes("lineman") || s.includes("라인맨")) return "lineman"
  if (s.includes("shopee") || s.includes("쇼피")) return "shopee"
  if (s.includes("robinhood")) return "robinhood"
  if (s.includes("foodpanda")) return "foodpanda"
  return s
}

export function deliveryPlatformFromMemo(memo: unknown): string {
  const m = String(memo ?? "")
  if (/grab_order:/i.test(m)) return "grab"
  if (/lineman_order:/i.test(m)) return "lineman"
  if (/shopee_order:/i.test(m)) return "shopee"
  return ""
}

export function summarizeDeliveryOps(input: {
  sales: { platform: string; store?: string; orders: number; total: number }[]
  cancels: { platform: string; store?: string }[]
}) {
  const plat = new Map<string, { orders: number; total: number; cancels: number }>()
  const get = (k: string) => {
    const key = normalizeDeliveryPlatformKey(k) || "other"
    let row = plat.get(key)
    if (!row) {
      row = { orders: 0, total: 0, cancels: 0 }
      plat.set(key, row)
    }
    return row
  }
  for (const s of input.sales) {
    const row = get(s.platform)
    row.orders += num(s.orders)
    row.total += num(s.total)
  }
  for (const c of input.cancels) get(c.platform).cancels += 1
  const platforms = [...plat.entries()]
    .map(([platform, v]) => ({
      platform,
      completedOrders: Math.round(v.orders),
      sales: Math.round(v.total),
      cancels: v.cancels,
      cancelRatePct: v.orders + v.cancels > 0 ? Math.round((v.cancels / (v.orders + v.cancels)) * 1000) / 10 : null,
    }))
    .sort((a, b) => b.sales - a.sales)
  const orders = platforms.reduce((s, p) => s + p.completedOrders, 0)
  const cancels = platforms.reduce((s, p) => s + p.cancels, 0)
  return {
    completedOrders: orders,
    sales: platforms.reduce((s, p) => s + p.sales, 0),
    cancels,
    cancelRatePct: orders + cancels > 0 ? Math.round((cancels / (orders + cancels)) * 1000) / 10 : null,
    platforms,
  }
}

/* ───────── 메뉴 원가율 ───────── */

export type MenuCostRowInput = {
  menuCode?: string | null
  menuName?: string | null
  category?: string | null
  optionId?: number | null
  optionName?: string | null
  priceHall?: number | null
  priceDelivery?: number | null
  costHall?: number | null
  costDelivery?: number | null
  isActive?: boolean | null
  hasBom?: boolean | null
}

export function summarizeMenuCost(
  rows: MenuCostRowInput[],
  opts: { channel: "hall" | "delivery"; thresholdPct: number; keyword?: string; includeOptions?: boolean; limit: number; sort: "high" | "low" }
) {
  const kw = String(opts.keyword || "").trim().toLowerCase()
  const base = rows.filter((r) => {
    if (r.isActive === false) return false
    if (!opts.includeOptions && r.optionId != null) return false
    if (!kw) return true
    return [r.menuName, r.menuCode, r.category, r.optionName].some((v) => String(v || "").toLowerCase().includes(kw))
  })
  const priced = base.map((r) => {
    const price = num(opts.channel === "hall" ? r.priceHall : r.priceDelivery || r.priceHall)
    const cost = num(opts.channel === "hall" ? r.costHall : r.costDelivery || r.costHall)
    const ratio = price > 0 && cost > 0 ? Math.round((cost / price) * 1000) / 10 : null
    return {
      code: String(r.menuCode || ""),
      name: `${String(r.menuName || "")}${r.optionName ? ` (${r.optionName})` : ""}`,
      category: String(r.category || ""),
      price: Math.round(price * 100) / 100,
      cost: Math.round(cost * 100) / 100,
      costRatioPct: ratio,
      hasBom: r.hasBom !== false && cost > 0,
    }
  })
  const withRatio = priced.filter((p) => p.costRatioPct != null)
  const avg = withRatio.length
    ? Math.round((withRatio.reduce((s, p) => s + (p.costRatioPct as number), 0) / withRatio.length) * 10) / 10
    : null
  const sorted = [...withRatio].sort((a, b) =>
    opts.sort === "low" ? (a.costRatioPct as number) - (b.costRatioPct as number) : (b.costRatioPct as number) - (a.costRatioPct as number)
  )
  return {
    channel: opts.channel,
    menuCount: priced.length,
    avgCostRatioPct: avg,
    thresholdPct: opts.thresholdPct,
    overThresholdCount: withRatio.filter((p) => (p.costRatioPct as number) > opts.thresholdPct).length,
    noRecipeCount: priced.filter((p) => !p.hasBom).length,
    menus: sorted.slice(0, opts.limit),
    noRecipe: priced.filter((p) => !p.hasBom).slice(0, 15).map((p) => p.name),
  }
}
