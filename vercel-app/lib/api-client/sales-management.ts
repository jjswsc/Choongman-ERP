/**
 * 매출 관리 API (api-client.ts에서 분리 — move only)
 */
import { apiFetchWithOffline } from '../api/fetch-offline'
import { jsonAsArray, jsonAsPlainObject, jsonAsStringArray } from '../safe-api-json'

/** 실시간 매출 등 — CDN·브라우저 캐시 우회 */
function appendPosSalesFreshParam(q: URLSearchParams, fresh?: boolean) {
  if (fresh) q.set('fresh', '1')
}

/** 매출 집계 API — 서버 maxDuration(60s) 안에서 월 단위 분할 집계가 끝나도록 둔다. */
const POS_SALES_CLIENT_TIMEOUT_MS = 55_000
const POS_SALES_TIMEOUT_MESSAGE =
  '매출 집계가 시간 초과되었습니다. 조회 기간을 줄여 다시 시도해 주세요.'

function throwIfPosSalesAggTimeout(res: Response, data: unknown) {
  if (res.status !== 504) return
  const msg =
    data && typeof data === 'object' && data !== null && 'message' in data
      ? String((data as { message?: unknown }).message || '')
      : ''
  throw new Error(msg || POS_SALES_TIMEOUT_MESSAGE)
}

async function posSalesApiFetch(pathWithQuery: string, fresh?: boolean): Promise<Response> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), POS_SALES_CLIENT_TIMEOUT_MS)
  try {
    return await apiFetchWithOffline(pathWithQuery, {
      signal: ctrl.signal,
      ...(fresh ? { cache: 'no-store' as RequestCache } : {}),
    })
  } catch (e) {
    const name = e instanceof Error ? e.name : ''
    const msg = e instanceof Error ? e.message : ''
    if (name === 'AbortError' || /aborted|timeout/i.test(msg)) {
      throw new Error(POS_SALES_TIMEOUT_MESSAGE)
    }
    throw e
  } finally {
    clearTimeout(timer)
  }
}

export async function getPosSalesByStore(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  /** dine_in / takeout / delivery — 복수 시 합산(OR) */
  orderTypes?: string[]
  /** true면 Cache-Control no-store (실시간 매출「검색」) */
  fresh?: boolean
}) {
  const q = new URLSearchParams({ startStr: params.startStr, endStr: params.endStr })
  if (params.stores?.length) q.set('stores', params.stores.join(','))
  else if (params.pos) q.set('pos', params.pos)
  if (params.orderTypes?.length) q.set('orderTypes', params.orderTypes.join(','))
  appendPosSalesFreshParam(q, params.fresh)
  const res = await posSalesApiFetch(`/api/posSalesByStore?${q}`, params.fresh)
  let data: unknown
  try {
    data = await res.json()
  } catch {
    throw new Error(
      res.status === 504 || res.status === 502
        ? POS_SALES_TIMEOUT_MESSAGE
        : '매출 집계를 가져오지 못했습니다. 잠시 후 다시 조회해 주세요.'
    )
  }
  throwIfPosSalesAggTimeout(res, data)
  if (!Array.isArray(data)) {
    const msg =
      data && typeof data === 'object' && data !== null && 'message' in data
        ? String((data as { message?: unknown }).message || '')
        : ''
    throw new Error(msg || '매출 집계를 가져오지 못했습니다. 잠시 후 다시 조회해 주세요.')
  }
  return data as {
    storeName: string
    count: number
    subtotal: number
    vat: number
    discount: number
    service: number
    total: number
    guestSum: number
    dineInOrderCount: number
    dineInTotal: number
    dineInGuestSum: number
    /** 홀(dine_in) 매출 ÷ 홀 건수 — 테이블(건)당 */
    salesPerDineInOrder: number
    /** 홀 매출 ÷ 홀 손님 수 — 1인당 */
    salesPerGuest: number
    /** 조회에 포함된 전체 주문: 매출 ÷ 건수 */
    salesPerOrder: number
  }[]
}

export async function getPosSalesFilterOptions(params: { startStr: string; endStr: string }) {
  const q = new URLSearchParams({ startStr: params.startStr, endStr: params.endStr })
  const res = await apiFetchWithOffline(`/api/posSalesFilterOptions?${q}`)
  const raw: unknown = await res.json()
  const o = jsonAsPlainObject(raw)
  return { posOptions: jsonAsStringArray(o.posOptions) }
}

export type PosSalesPeriodRow = {
  label: string
  key: string
  sales: number
  count: number
  subtotal: number
  vat: number
  discount: number
  service: number
  total: number
  guestSum: number
  dineInOrderCount: number
  dineInTotal: number
  dineInGuestSum: number
  salesPerDineInOrder: number
  salesPerGuest: number
  salesPerOrder: number
  cashSales: number
  creditSales: number
  qrSales: number
  otherSales: number
  deliveryAppSales: number
}

export type PosSalesByPeriodResult =
  | { kind: 'aggregate'; rows: PosSalesPeriodRow[]; truncated: boolean }
  | { kind: 'split'; series: Record<string, PosSalesPeriodRow[]>; truncated: boolean }

export async function getPosSalesByPeriod(params: {
  startStr: string
  endStr: string
  groupBy: 'year' | 'month' | 'week' | 'day' | 'dow' | 'hour'
  pos?: string
  stores?: string[]
  orderTypes?: string[]
  /** 0=일 … 6=토. 없으면 전체 */
  daysOfWeek?: number[]
  splitByStore?: boolean
  fresh?: boolean
}): Promise<PosSalesByPeriodResult> {
  const q = new URLSearchParams({
    startStr: params.startStr,
    endStr: params.endStr,
    groupBy: params.groupBy,
  })
  if (params.stores?.length) q.set('stores', params.stores.join(','))
  else if (params.pos) q.set('pos', params.pos)
  if (params.orderTypes?.length) q.set('orderTypes', params.orderTypes.join(','))
  if (params.daysOfWeek?.length) q.set('dows', params.daysOfWeek.join(','))
  if (params.splitByStore) q.set('splitByStore', '1')
  appendPosSalesFreshParam(q, params.fresh)
  const res = await posSalesApiFetch(`/api/posSalesByPeriod?${q}`, params.fresh)
  const truncated = res.headers.get('X-Sales-Truncated') === '1'
  const json: unknown = await res.json()
  throwIfPosSalesAggTimeout(res, json)
  if (
    json &&
    typeof json === 'object' &&
    'split' in json &&
    (json as { split?: unknown }).split === true &&
    'series' in json &&
    typeof (json as { series?: unknown }).series === 'object' &&
    (json as { series: Record<string, PosSalesPeriodRow[]> }).series !== null
  ) {
    const series = (json as { series: Record<string, PosSalesPeriodRow[]>; truncated?: boolean }).series
    const bodyTrunc = !!(json as { truncated?: boolean }).truncated
    return { kind: 'split', series, truncated: truncated || bodyTrunc }
  }
  return { kind: 'aggregate', rows: Array.isArray(json) ? (json as PosSalesPeriodRow[]) : [], truncated }
}

export async function getPosSalesByDeliveryApp(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  orderTypes?: string[]
  fresh?: boolean
}) {
  const q = new URLSearchParams({ startStr: params.startStr, endStr: params.endStr })
  if (params.stores?.length) q.set('stores', params.stores.join(','))
  else if (params.pos) q.set('pos', params.pos)
  if (params.orderTypes?.length) q.set('orderTypes', params.orderTypes.join(','))
  appendPosSalesFreshParam(q, params.fresh)
  const res = await posSalesApiFetch(`/api/posSalesByDeliveryApp?${q}`, params.fresh)
  const data: unknown = await res.json()
  throwIfPosSalesAggTimeout(res, data)
  return data as {
    items: {
      channelKey: string
      sales: number
      pct: number
      platforms?: { code: string; sales: number; pct: number }[]
    }[]
    total: number
  }
}

export type PosDeliveryAppReconcileDayRow = {
  date: string
  deliveryCount: number
  deliverySales: number
  inStoreCount: number
  inStoreSales: number
  suggestedPayout: number
  bankDepositAmt: number | null
}

export type PosDeliveryAppReconcileRow = {
  storeCode: string
  appCode: string
  deliveryCount: number
  deliverySales: number
  inStoreCount: number
  inStoreSales: number
  appNetSales: number
  feePct: number
  feeSource: 'policy' | 'default' | 'none'
  suggestedFee: number
  suggestedNet: number
  suggestedPayout: number
  settledFee: number | null
  settledNet: number | null
  bankDepositAmt: number | null
  days: PosDeliveryAppReconcileDayRow[]
}

export type PosDeliveryAppReconcileKpi = {
  appNetSales: number
  deliveryCount: number
  inStoreCount: number
  deliverySales: number
  inStoreSales: number
  suggestedFee: number
  suggestedPayout: number
  bankDepositAmt: number
}

export type PosDeliveryAppReconcileResult = {
  success?: boolean
  rows: PosDeliveryAppReconcileRow[]
  kpi: PosDeliveryAppReconcileKpi
  truncated?: boolean
  message?: string
}

export async function getPosDeliveryAppReconcile(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  fresh?: boolean
}): Promise<PosDeliveryAppReconcileResult> {
  const q = new URLSearchParams({ startStr: params.startStr, endStr: params.endStr })
  if (params.stores?.length) q.set('stores', params.stores.join(','))
  else if (params.pos) q.set('pos', params.pos)
  appendPosSalesFreshParam(q, params.fresh)
  const res = await posSalesApiFetch(`/api/posDeliveryAppReconcile?${q}`, params.fresh)
  const json = (await res.json()) as PosDeliveryAppReconcileResult
  if (!json || !Array.isArray(json.rows)) {
    return {
      success: false,
      rows: [],
      kpi: {
        appNetSales: 0,
        deliveryCount: 0,
        inStoreCount: 0,
        deliverySales: 0,
        inStoreSales: 0,
        suggestedFee: 0,
        suggestedPayout: 0,
        bankDepositAmt: 0,
      },
      message: json?.message,
    }
  }
  return json
}

export type PosKbankQrReconcileDayRow = {
  date: string
  orderCount: number
  qrSales: number
  bankDepositAmt: number | null
}

export type PosKbankQrReconcileRow = {
  storeCode: string
  orderCount: number
  qrSales: number
  bankDepositAmt: number | null
  days: PosKbankQrReconcileDayRow[]
}

export type PosKbankQrReconcileKpi = {
  orderCount: number
  qrSales: number
  bankDepositAmt: number
  storeCount: number
}

export type PosKbankQrReconcileResult = {
  success?: boolean
  rows: PosKbankQrReconcileRow[]
  kpi: PosKbankQrReconcileKpi
  truncated?: boolean
  message?: string
}

export async function getPosKbankQrReconcile(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  fresh?: boolean
}): Promise<PosKbankQrReconcileResult> {
  const q = new URLSearchParams({ startStr: params.startStr, endStr: params.endStr })
  if (params.stores?.length) q.set('stores', params.stores.join(','))
  else if (params.pos) q.set('pos', params.pos)
  appendPosSalesFreshParam(q, params.fresh)
  const res = await posSalesApiFetch(`/api/posKbankQrReconcile?${q}`, params.fresh)
  const json = (await res.json()) as PosKbankQrReconcileResult
  if (!json || !Array.isArray(json.rows)) {
    return {
      success: false,
      rows: [],
      kpi: { orderCount: 0, qrSales: 0, bankDepositAmt: 0, storeCount: 0 },
      message: json?.message,
    }
  }
  return json
}

export type PosCashReconcileDayRow = {
  date: string
  orderCount: number
  cashSales: number
  bankDepositAmt: number | null
}

export type PosCashReconcileRow = {
  storeCode: string
  orderCount: number
  cashSales: number
  bankDepositAmt: number | null
  days: PosCashReconcileDayRow[]
}

export type PosCashReconcileKpi = {
  orderCount: number
  cashSales: number
  bankDepositAmt: number
  storeCount: number
}

export type PosCashReconcileResult = {
  success?: boolean
  rows: PosCashReconcileRow[]
  kpi: PosCashReconcileKpi
  truncated?: boolean
  message?: string
}

export async function getPosCashReconcile(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  fresh?: boolean
}): Promise<PosCashReconcileResult> {
  const q = new URLSearchParams({ startStr: params.startStr, endStr: params.endStr })
  if (params.stores?.length) q.set('stores', params.stores.join(','))
  else if (params.pos) q.set('pos', params.pos)
  appendPosSalesFreshParam(q, params.fresh)
  const res = await posSalesApiFetch(`/api/posCashReconcile?${q}`, params.fresh)
  const json = (await res.json()) as PosCashReconcileResult
  if (!json || !Array.isArray(json.rows)) {
    return {
      success: false,
      rows: [],
      kpi: { orderCount: 0, cashSales: 0, bankDepositAmt: 0, storeCount: 0 },
      message: json?.message,
    }
  }
  return json
}

export type PosCashOrderDrillOrderRow = {
  orderId: number
  orderNo: string
  storeCode: string
  businessDate: string
  paidAt: string
  createdAt: string
  paymentCash: number
  totalAmount: number
  orderType: string
}

export type PosCashOrderDrillDownResult = {
  success: boolean
  orders: PosCashOrderDrillOrderRow[]
  orderCount: number
  cashSales: number
  overnightOrderCount?: number
  overnightCashSales?: number
  truncated?: boolean
  store?: string | null
  date?: string | null
  message?: string
}

export async function getPosCashOrderDrillDown(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  store?: string
  date?: string
  limit?: number
}): Promise<PosCashOrderDrillDownResult> {
  const q = new URLSearchParams({ startStr: params.startStr, endStr: params.endStr })
  if (params.stores?.length) q.set('stores', params.stores.join(','))
  else if (params.pos) q.set('pos', params.pos)
  if (params.store) q.set('store', params.store)
  if (params.date) q.set('date', params.date)
  if (params.limit != null) q.set('limit', String(params.limit))
  const res = await apiFetchWithOffline(`/api/pos/cash-order-drill-down?${q}`)
  const truncated = res.headers.get('X-Sales-Truncated') === '1'
  const json = (await res.json()) as Partial<PosCashOrderDrillDownResult>
  return {
    success: json.success === true,
    orders: Array.isArray(json.orders) ? json.orders : [],
    orderCount: Number(json.orderCount) || 0,
    cashSales: Number(json.cashSales) || 0,
    overnightOrderCount: Number(json.overnightOrderCount) || 0,
    overnightCashSales: Number(json.overnightCashSales) || 0,
    truncated: truncated || json.truncated === true,
    store: json.store ?? null,
    date: json.date ?? null,
    message: json.message,
  }
}

export type PosCardReconcileDayRow = {
  date: string
  orderCount: number
  cardSales: number
  bankDepositAmt: number | null
}

export type PosCardReconcileRow = {
  storeCode: string
  orderCount: number
  cardSales: number
  bankDepositAmt: number | null
  days: PosCardReconcileDayRow[]
}

export type PosCardReconcileKpi = {
  orderCount: number
  cardSales: number
  bankDepositAmt: number
  storeCount: number
}

export type PosCardReconcileResult = {
  success?: boolean
  rows: PosCardReconcileRow[]
  kpi: PosCardReconcileKpi
  truncated?: boolean
  message?: string
}

export async function getPosCardReconcile(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  fresh?: boolean
}): Promise<PosCardReconcileResult> {
  const q = new URLSearchParams({ startStr: params.startStr, endStr: params.endStr })
  if (params.stores?.length) q.set('stores', params.stores.join(','))
  else if (params.pos) q.set('pos', params.pos)
  appendPosSalesFreshParam(q, params.fresh)
  const res = await posSalesApiFetch(`/api/posCardReconcile?${q}`, params.fresh)
  const json = (await res.json()) as PosCardReconcileResult
  if (!json || !Array.isArray(json.rows)) {
    return {
      success: false,
      rows: [],
      kpi: { orderCount: 0, cardSales: 0, bankDepositAmt: 0, storeCount: 0 },
      message: json?.message,
    }
  }
  return json
}

export async function getPosSalesByStoreChannel(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  orderTypes?: string[]
  fresh?: boolean
}) {
  const q = new URLSearchParams({ startStr: params.startStr, endStr: params.endStr })
  if (params.stores?.length) q.set('stores', params.stores.join(','))
  else if (params.pos) q.set('pos', params.pos)
  if (params.orderTypes?.length) q.set('orderTypes', params.orderTypes.join(','))
  appendPosSalesFreshParam(q, params.fresh)
  const res = await posSalesApiFetch(`/api/posSalesByStoreChannel?${q}`, params.fresh)
  const data: unknown = await res.json()
  throwIfPosSalesAggTimeout(res, data)
  return data as { storeName: string; dineIn: number; takeout: number; delivery: number }[]
}

export type PosSalesStoreDeliveryPlatformRow = {
  storeName: string
  platforms: { code: string; sales: number }[]
  deliveryTotal: number
}

export type PosSalesStoreMonthChannelRow = {
  month: string
  storeName: string
  dineIn: number
  takeout: number
  delivery: number
  total: number
  platforms: { code: string; sales: number }[]
}

/** 매장×월×홀·포장·배달앱 매출 */
export async function getPosSalesByStoreMonthChannel(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  orderTypes?: string[]
  fresh?: boolean
}) {
  const q = new URLSearchParams({ startStr: params.startStr, endStr: params.endStr })
  if (params.stores?.length) q.set('stores', params.stores.join(','))
  else if (params.pos) q.set('pos', params.pos)
  if (params.orderTypes?.length) q.set('orderTypes', params.orderTypes.join(','))
  appendPosSalesFreshParam(q, params.fresh)
  const res = await posSalesApiFetch(`/api/pos/sales-by-store-month-channel?${q}`, params.fresh)
  const data: unknown = await res.json()
  throwIfPosSalesAggTimeout(res, data)
  return (Array.isArray(data) ? data : []) as PosSalesStoreMonthChannelRow[]
}

/** 매장×배달앱 매출 (선택 기간) */
export async function getPosSalesByStoreDeliveryPlatform(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  orderTypes?: string[]
  fresh?: boolean
}) {
  const q = new URLSearchParams({ startStr: params.startStr, endStr: params.endStr })
  if (params.stores?.length) q.set('stores', params.stores.join(','))
  else if (params.pos) q.set('pos', params.pos)
  if (params.orderTypes?.length) q.set('orderTypes', params.orderTypes.join(','))
  appendPosSalesFreshParam(q, params.fresh)
  const res = await posSalesApiFetch(`/api/pos/sales-by-store-delivery-platform?${q}`, params.fresh)
  const data: unknown = await res.json()
  throwIfPosSalesAggTimeout(res, data)
  return (Array.isArray(data) ? data : []) as PosSalesStoreDeliveryPlatformRow[]
}

export async function getPosSalesByChannel(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  orderTypes?: string[]
  fresh?: boolean
}) {
  const q = new URLSearchParams({ startStr: params.startStr, endStr: params.endStr })
  if (params.stores?.length) q.set('stores', params.stores.join(','))
  else if (params.pos) q.set('pos', params.pos)
  if (params.orderTypes?.length) q.set('orderTypes', params.orderTypes.join(','))
  appendPosSalesFreshParam(q, params.fresh)
  const res = await posSalesApiFetch(`/api/posSalesByChannel?${q}`, params.fresh)
  const data: unknown = await res.json()
  throwIfPosSalesAggTimeout(res, data)
  return jsonAsArray<{ channelKey: string; sales: number }>(data)
}

export async function getPosSalesByMenu(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  search?: string
  /** or: 쉼표 토큰 중 하나라도 일치(기본). and: 모두 일치 */
  searchMode?: 'or' | 'and'
  orderTypes?: string[]
}) {
  const q = new URLSearchParams({ startStr: params.startStr, endStr: params.endStr })
  if (params.stores?.length) q.set('stores', params.stores.join(','))
  else if (params.pos) q.set('pos', params.pos)
  if (params.search) q.set('search', params.search)
  if (params.searchMode === 'and') q.set('searchMode', 'and')
  if (params.orderTypes?.length) q.set('orderTypes', params.orderTypes.join(','))
  const res = await posSalesApiFetch(`/api/posSalesByMenu?${q}`)
  const data: unknown = await res.json()
  throwIfPosSalesAggTimeout(res, data)
  return jsonAsArray<{ name: string; qty: number; sales: number }>(data)
}

export type PosSalesPromoRow = {
  key: string
  promoId: string
  promoCode: string
  name: string
  kind: 'set' | 'campaign' | 'platform' | 'other'
  qty: number
  saleAmount: number
  regularAmount: number
  bundleDiscount: number
  discountPct: number
  discountPctOfGross: number
  saleSharePctOfGross: number
  bundleDiscountSharePct: number
  estimatedLineQty: number
  unresolvedLineQty: number
}

export type PosSalesPromoAggregateTotals = {
  qty: number
  saleAmount: number
  regularAmount: number
  bundleDiscount: number
  paymentDiscount: number
  totalDiscount: number
  periodGrossSales: number
  periodOrderCount: number
  promoLineSaleSharePct: number
  bundleDiscountPctOfGross: number
  paymentDiscountPctOfGross: number
  totalDiscountPctOfGross: number
  estimatedLineQty: number
  unresolvedLineQty: number
}

export type PosSalesPromoKindTotals = {
  kind: 'set' | 'campaign' | 'platform' | 'other'
  qty: number
  saleAmount: number
  regularAmount: number
  bundleDiscount: number
  discountPct: number
  saleSharePctOfGross: number
  bundleDiscountPctOfGross: number
  bundleDiscountSharePct: number
}

export type PosSalesPaymentDiscountRow = {
  key: string
  kind: 'manual' | 'collab' | 'coupon' | 'platform' | 'other'
  label: string
  code: string
  orderCount: number
  discountAmount: number
  discountPctOfGross: number
  discountSharePct: number
}

export type PosSalesPaymentDiscountTotals = {
  discountAmount: number
  orderCountWithDiscount: number
  periodGrossSales: number
  periodOrderCount: number
  discountPctOfGross: number
}

export type PosSalesPaymentKindTotals = {
  kind: 'manual' | 'collab' | 'coupon' | 'platform' | 'other'
  orderCount: number
  discountAmount: number
  discountPctOfGross: number
  discountSharePct: number
}

export type PosSalesPaymentDiscountResult = {
  rows: PosSalesPaymentDiscountRow[]
  totals: PosSalesPaymentDiscountTotals
  byKind: PosSalesPaymentKindTotals[]
}

export type PosSalesCombinedKindTotals = {
  layer: 'bundle' | 'payment'
  kind: string
  label: string
  discountAmount: number
  discountPctOfGross: number
  discountSharePct: number
}

export type PosSalesCombinedDiscountTotals = {
  periodGrossSales: number
  periodOrderCount: number
  bundleDiscount: number
  paymentDiscount: number
  totalDiscount: number
  bundleDiscountPctOfGross: number
  paymentDiscountPctOfGross: number
  totalDiscountPctOfGross: number
  promoLineSaleSharePct: number
  promoLineSaleAmount: number
  paymentOrderSharePct: number
}

export type PosSalesCombinedDiscountResult = {
  totals: PosSalesCombinedDiscountTotals
  byKind: PosSalesCombinedKindTotals[]
}

export type PosSalesByPromoResult = {
  rows: PosSalesPromoRow[]
  totals: PosSalesPromoAggregateTotals
  byKind?: PosSalesPromoKindTotals[]
  payment?: PosSalesPaymentDiscountResult
  combined?: PosSalesCombinedDiscountResult
  truncated?: boolean
}

export type PosSalesDiscountDrillOrderRow = {
  orderId: number
  orderNo: string
  storeCode: string
  orderType: string
  tableName: string
  total: number
  discountAmount: number
  discountReason?: string
  couponCode?: string
  promoLabel?: string
  paidAt?: string
  createdAt: string
}

export type PosSalesDiscountDrillDownResult = {
  success: boolean
  layer?: 'bundle' | 'payment'
  kind?: string | null
  rowKey?: string | null
  orders: PosSalesDiscountDrillOrderRow[]
  truncated?: boolean
  message?: string
}

export async function getPosSalesDiscountDrillDown(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  orderTypes?: string[]
  layer: 'bundle' | 'payment'
  kind?: string
  rowKey?: string
  limit?: number
}): Promise<PosSalesDiscountDrillDownResult> {
  const q = new URLSearchParams({ startStr: params.startStr, endStr: params.endStr, layer: params.layer })
  if (params.stores?.length) q.set('stores', params.stores.join(','))
  else if (params.pos) q.set('pos', params.pos)
  if (params.orderTypes?.length) q.set('orderTypes', params.orderTypes.join(','))
  if (params.kind) q.set('kind', params.kind)
  if (params.rowKey) q.set('rowKey', params.rowKey)
  if (params.limit != null) q.set('limit', String(params.limit))
  const res = await apiFetchWithOffline(`/api/posSalesDiscountDrillDown?${q}`)
  const truncated = res.headers.get('X-Sales-Truncated') === '1'
  const json = (await res.json()) as Partial<PosSalesDiscountDrillDownResult>
  return {
    success: json.success === true,
    layer: json.layer,
    kind: json.kind ?? null,
    rowKey: json.rowKey ?? null,
    orders: Array.isArray(json.orders) ? json.orders : [],
    truncated: truncated || json.truncated === true,
    message: json.message,
  }
}

export async function getPosSalesByPromo(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  search?: string
  searchMode?: 'or' | 'and'
  orderTypes?: string[]
}): Promise<PosSalesByPromoResult> {
  const q = new URLSearchParams({ startStr: params.startStr, endStr: params.endStr })
  if (params.stores?.length) q.set('stores', params.stores.join(','))
  else if (params.pos) q.set('pos', params.pos)
  if (params.search) q.set('search', params.search)
  if (params.searchMode === 'and') q.set('searchMode', 'and')
  if (params.orderTypes?.length) q.set('orderTypes', params.orderTypes.join(','))
  const res = await apiFetchWithOffline(`/api/posSalesByPromo?${q}`)
  const truncated = res.headers.get('X-Sales-Truncated') === '1'
  const json = (await res.json()) as Partial<PosSalesByPromoResult>
  const emptyTotals: PosSalesPromoAggregateTotals = {
    qty: 0,
    saleAmount: 0,
    regularAmount: 0,
    bundleDiscount: 0,
    paymentDiscount: 0,
    totalDiscount: 0,
    periodGrossSales: 0,
    periodOrderCount: 0,
    promoLineSaleSharePct: 0,
    bundleDiscountPctOfGross: 0,
    paymentDiscountPctOfGross: 0,
    totalDiscountPctOfGross: 0,
    estimatedLineQty: 0,
    unresolvedLineQty: 0,
  }
  const emptyPayment: PosSalesPaymentDiscountResult = {
    rows: [],
    totals: {
      discountAmount: 0,
      orderCountWithDiscount: 0,
      periodGrossSales: 0,
      periodOrderCount: 0,
      discountPctOfGross: 0,
    },
    byKind: [],
  }
  const emptyCombined: PosSalesCombinedDiscountResult = {
    totals: {
      periodGrossSales: 0,
      periodOrderCount: 0,
      bundleDiscount: 0,
      paymentDiscount: 0,
      totalDiscount: 0,
      bundleDiscountPctOfGross: 0,
      paymentDiscountPctOfGross: 0,
      totalDiscountPctOfGross: 0,
      promoLineSaleSharePct: 0,
      promoLineSaleAmount: 0,
      paymentOrderSharePct: 0,
    },
    byKind: [],
  }
  return {
    rows: Array.isArray(json.rows) ? json.rows : [],
    totals: json.totals ?? emptyTotals,
    byKind: Array.isArray(json.byKind) ? json.byKind : [],
    payment: json.payment ?? emptyPayment,
    combined: json.combined ?? emptyCombined,
    truncated: truncated || !!json.truncated,
  }
}

export type PosSalesHierarchyLevel = 'main' | 'category' | 'menu' | 'option'

export type PosSalesHierarchyRow = {
  key: string
  label: string
  qty: number
  sales: number
  categoryMain?: string
  category?: string
  menuId?: string
}

export type PosSalesHierarchyByOrderType = {
  levels: Record<PosSalesHierarchyLevel, PosSalesHierarchyRow[]>
  totals: { qty: number; sales: number }
}

export type PosSalesByMenuHierarchyResult = {
  levels: Record<PosSalesHierarchyLevel, PosSalesHierarchyRow[]>
  totals: { qty: number; sales: number }
  truncated?: boolean
  byOrderType?: Partial<Record<'dine_in' | 'takeout' | 'delivery', PosSalesHierarchyByOrderType>>
}

export async function getPosSalesByMenuHierarchy(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  search?: string
  searchMode?: 'or' | 'and'
  orderTypes?: string[]
  splitByOrderType?: boolean
}): Promise<PosSalesByMenuHierarchyResult> {
  const q = new URLSearchParams({ startStr: params.startStr, endStr: params.endStr })
  if (params.stores?.length) q.set('stores', params.stores.join(','))
  else if (params.pos) q.set('pos', params.pos)
  if (params.search) q.set('search', params.search)
  if (params.searchMode === 'and') q.set('searchMode', 'and')
  if (params.orderTypes?.length) q.set('orderTypes', params.orderTypes.join(','))
  if (params.splitByOrderType) q.set('splitByOrderType', '1')
  const res = await apiFetchWithOffline(`/api/posSalesByMenuHierarchy?${q}`)
  if (!res.ok) {
    throw new Error(`posSalesByMenuHierarchy ${res.status}`)
  }
  const truncated = res.headers.get('X-Sales-Truncated') === '1'
  const json = (await res.json()) as Partial<PosSalesByMenuHierarchyResult> & { success?: boolean; message?: string }
  if (json && json.success === false) {
    throw new Error(String(json.message || 'posSalesByMenuHierarchy failed'))
  }
  const emptyLevels: PosSalesByMenuHierarchyResult['levels'] = {
    main: [],
    category: [],
    menu: [],
    option: [],
  }
  return {
    levels: json.levels ?? emptyLevels,
    totals: json.totals ?? { qty: 0, sales: 0 },
    truncated: truncated || !!json.truncated,
    byOrderType: json.byOrderType,
  }
}

export async function getPosSalesByPayment(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  orderTypes?: string[]
}) {
  const q = new URLSearchParams({ startStr: params.startStr, endStr: params.endStr })
  if (params.stores?.length) q.set('stores', params.stores.join(','))
  else if (params.pos) q.set('pos', params.pos)
  if (params.orderTypes?.length) q.set('orderTypes', params.orderTypes.join(','))
  const res = await posSalesApiFetch(`/api/posSalesByPayment?${q}`)
  const data: unknown = await res.json()
  throwIfPosSalesAggTimeout(res, data)
  return jsonAsArray<{ paymentKey: string; sales: number }>(data)
}

export type PosSalesPaymentBreakdown = {
  deliveryByChannel: { channelKey: string; sales: number }[]
  deliveryTotal: number
  creditByChannel: { channelKey: string; sales: number }[]
  creditTotal: number
  summary: { paymentKey: string; sales: number; label?: string }[]
  /** 결산 Cash vs 주문 payment_cash 합 불일치 시 안내 */
  cashReconcile?: {
    liveCash: number
    settlementCash: number
    mismatch: boolean
    diff: number
  } | null
}

export async function getPosSalesByPaymentBreakdown(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  orderTypes?: string[]
}): Promise<PosSalesPaymentBreakdown> {
  const q = new URLSearchParams({ startStr: params.startStr, endStr: params.endStr })
  if (params.stores?.length) q.set('stores', params.stores.join(','))
  else if (params.pos) q.set('pos', params.pos)
  if (params.orderTypes?.length) q.set('orderTypes', params.orderTypes.join(','))
  const res = await posSalesApiFetch(`/api/posSalesByPaymentBreakdown?${q}`)
  const json = (await res.json()) as Partial<PosSalesPaymentBreakdown>
  throwIfPosSalesAggTimeout(res, json)
  return {
    deliveryByChannel: Array.isArray(json.deliveryByChannel) ? json.deliveryByChannel : [],
    deliveryTotal: Number(json.deliveryTotal ?? 0) || 0,
    creditByChannel: Array.isArray(json.creditByChannel) ? json.creditByChannel : [],
    creditTotal: Number(json.creditTotal ?? 0) || 0,
    summary: Array.isArray(json.summary) ? json.summary : [],
    cashReconcile: json.cashReconcile ?? null,
  }
}
