/**
 * 매장·시간대별 조리(서빙/포장 체크) 소요시간 — AI 센터 도구용.
 * 줄 소요 = servedAt/packedAt − addedAt(없으면 주문 created_at). 체크 안 한 줄은 집계 제외.
 */
import { isApiInboundDeliveryOrderMemo } from "@/lib/pos-delivery-platform"

export type KitchenOrderRow = {
  id?: string | number | null
  store_code?: string | null
  order_type?: string | null
  status?: string | null
  created_at?: string | null
  items_json?: unknown
  memo?: string | null
  delivery_app_code?: string | null
}

export type KitchenChannel = "dine_in" | "takeout" | "delivery"

export type KitchenOrderTiming = {
  orderId: string
  store: string
  channel: KitchenChannel
  orderTime: string
  lines: number
  doneLines: number
  firstDoneMin: number | null
  lastDoneMin: number | null
  readyBtnMin: number | null
  items: string
}

export type KitchenStat = {
  orders: number
  lines: number
  doneLines: number
  checkRatePct: number | null
  avgLineMin: number | null
  medianLineMin: number | null
  p90LineMin: number | null
  avgLastDoneMin: number | null
  avgReadyBtnMin: number | null
}

export type KitchenTimesResult = {
  overall: KitchenStat
  byChannel: Partial<Record<KitchenChannel, KitchenStat>>
  byHour: { hour: string; orders: number; avgLineMin: number | null; doneLines: number }[]
  slowestOrders: KitchenOrderTiming[]
}

const MAX_PLAUSIBLE_MIN = 240

function hasExplicitTz(v: string): boolean {
  return /([zZ]|[+-]\d{2}:?\d{2})$/.test(v)
}

/** tz 표기가 있으면 그대로, 없으면 방콕 벽시계(`YYYY-MM-DD HH:mm:ss`)로 해석 */
export function parseKitchenTimestampMs(raw: unknown): number | null {
  const v = String(raw ?? "").trim()
  if (!v) return null
  if (hasExplicitTz(v)) {
    const ms = Date.parse(v)
    return Number.isNaN(ms) ? null : ms
  }
  const m = v.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2})?)/)
  if (!m) return null
  const time = m[2].length === 5 ? `${m[2]}:00` : m[2]
  const ms = Date.parse(`${m[1]}T${time}+07:00`)
  return Number.isNaN(ms) ? null : ms
}

export function classifyKitchenChannel(row: KitchenOrderRow): KitchenChannel {
  const ot = String(row.order_type || "").trim().toLowerCase().replace(/-/g, "_")
  if (
    isApiInboundDeliveryOrderMemo(String(row.memo || "")) ||
    String(row.delivery_app_code || "").trim() ||
    ["delivery", "grab", "lineman", "shopee"].includes(ot)
  ) {
    return "delivery"
  }
  if (ot === "takeout" || ot === "take_out") return "takeout"
  return "dine_in"
}

function bangkokHm(ms: number): string {
  return new Date(ms + 7 * 3600_000).toISOString().slice(11, 16)
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}

function avg(xs: number[]): number | null {
  if (!xs.length) return null
  return round1(xs.reduce((a, b) => a + b, 0) / xs.length)
}

function percentile(xs: number[], p: number): number | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))
  return round1(s[idx])
}

function parseItems(raw: unknown): Record<string, unknown>[] {
  let v = raw
  if (typeof v === "string") {
    try {
      v = JSON.parse(v)
    } catch {
      return []
    }
  }
  return Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as Record<string, unknown>[]) : []
}

function minutesBetween(fromMs: number, toMs: number | null): number | null {
  if (toMs == null) return null
  const min = (toMs - fromMs) / 60_000
  if (!Number.isFinite(min) || min < 0 || min > MAX_PLAUSIBLE_MIN) return null
  return min
}

type OrderCalc = KitchenOrderTiming & { lineMins: number[]; createdMs: number }

function calcOrder(row: KitchenOrderRow, readyAt: string | undefined): OrderCalc | null {
  const createdMs = parseKitchenTimestampMs(row.created_at)
  if (createdMs == null) return null
  const lineMins: number[] = []
  const names: string[] = []
  let lines = 0
  for (const it of parseItems(row.items_json)) {
    if (String(it.cancelledAt ?? "").trim()) continue
    lines += 1
    const qty = Number(it.qty ?? it.quantity ?? 1) || 1
    names.push(`${String(it.name ?? "?")} x${qty}`)
    const addedMs = parseKitchenTimestampMs(it.addedAt) ?? createdMs
    const doneMs = parseKitchenTimestampMs(it.servedAt ?? it.packedAt)
    const min = minutesBetween(addedMs, doneMs)
    if (min != null) lineMins.push(min)
  }
  const readyBtnMin = minutesBetween(createdMs, parseKitchenTimestampMs(readyAt))
  return {
    orderId: String(row.id ?? ""),
    store: String(row.store_code || "").trim(),
    channel: classifyKitchenChannel(row),
    orderTime: bangkokHm(createdMs),
    lines,
    doneLines: lineMins.length,
    firstDoneMin: lineMins.length ? round1(Math.min(...lineMins)) : null,
    lastDoneMin: lineMins.length ? round1(Math.max(...lineMins)) : null,
    readyBtnMin: readyBtnMin == null ? null : round1(readyBtnMin),
    items: names.join(", ").slice(0, 160),
    lineMins,
    createdMs,
  }
}

function statOf(orders: OrderCalc[]): KitchenStat {
  const allLineMins = orders.flatMap((o) => o.lineMins)
  const lines = orders.reduce((a, o) => a + o.lines, 0)
  const doneLines = allLineMins.length
  return {
    orders: orders.length,
    lines,
    doneLines,
    checkRatePct: lines > 0 ? round1((doneLines / lines) * 100) : null,
    avgLineMin: avg(allLineMins),
    medianLineMin: percentile(allLineMins, 0.5),
    p90LineMin: percentile(allLineMins, 0.9),
    avgLastDoneMin: avg(orders.map((o) => o.lastDoneMin).filter((x): x is number => x != null)),
    avgReadyBtnMin: avg(orders.map((o) => o.readyBtnMin).filter((x): x is number => x != null)),
  }
}

export function computeKitchenTimes(
  rows: KitchenOrderRow[],
  readyAtByOrderId: Map<string, string>,
  opts?: { slowestLimit?: number }
): KitchenTimesResult {
  const orders = rows
    .map((r) => calcOrder(r, readyAtByOrderId.get(String(r.id ?? ""))))
    .filter((x): x is OrderCalc => x != null)

  const byChannel: Partial<Record<KitchenChannel, KitchenStat>> = {}
  for (const ch of ["dine_in", "takeout", "delivery"] as const) {
    const list = orders.filter((o) => o.channel === ch)
    if (list.length) byChannel[ch] = statOf(list)
  }

  const hourMap = new Map<string, OrderCalc[]>()
  for (const o of orders) {
    const h = o.orderTime.slice(0, 2)
    hourMap.set(h, [...(hourMap.get(h) || []), o])
  }
  const byHour = [...hourMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([hour, list]) => {
      const st = statOf(list)
      return { hour: `${hour}:00`, orders: st.orders, avgLineMin: st.avgLineMin, doneLines: st.doneLines }
    })

  const slowestOrders = orders
    .filter((o) => o.lastDoneMin != null || o.readyBtnMin != null)
    .sort((a, b) => (b.lastDoneMin ?? b.readyBtnMin ?? 0) - (a.lastDoneMin ?? a.readyBtnMin ?? 0))
    .slice(0, opts?.slowestLimit ?? 10)
    .map(({ lineMins: _l, createdMs: _c, ...rest }) => rest)

  return { overall: statOf(orders), byChannel, byHour, slowestOrders }
}
