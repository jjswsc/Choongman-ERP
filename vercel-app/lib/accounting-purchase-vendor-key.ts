/** 손익 매입 — stock_logs 거래처명·통장 vendor_code를 동일 거래처 키로 맞춤 */

export type VendorPurchaseKeyIndex = {
  aliasToCode: Map<string, string>
}

export type VendorRowForPurchaseKey = {
  code?: string
  name?: string
  gps_name?: string | null
}

/** 입고 거래처명 표기 차이(Co.,Ltd / Co., Ltd. / 공백)는 같은 거래처로 본다 */
function normAlias(s: string): string {
  return String(s || '')
    .trim()
    .toLowerCase()
    .replace(/[\s.,()'"\-_/]+/g, '')
}

export function buildVendorPurchaseKeyIndex(rows: VendorRowForPurchaseKey[]): VendorPurchaseKeyIndex {
  const aliasToCode = new Map<string, string>()
  for (const r of rows) {
    const code = String(r.code || '').trim()
    if (!code) continue
    for (const raw of [code, r.name, r.gps_name]) {
      const alias = normAlias(String(raw || ''))
      if (alias) aliasToCode.set(alias, code)
    }
  }
  return { aliasToCode }
}

export function resolvePurchaseVendorKey(raw: string, index: VendorPurchaseKeyIndex): string {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return '__pl_vendor_unknown__'
  return index.aliasToCode.get(normAlias(trimmed)) || trimmed
}

export function normalizeVendorAmountMap(
  byVendor: Record<string, number>,
  index: VendorPurchaseKeyIndex
): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(byVendor)) {
    const amt = Number(v) || 0
    if (amt <= 0) continue
    const key = resolvePurchaseVendorKey(k, index)
    out[key] = (out[key] || 0) + amt
  }
  return out
}

/**
 * 같은 기간 직접입고가 있으면 통장 매입지급은 미지급 정산 — 손익 매입에서 제외 (본사 HQ 분기용).
 * `priorInboundVendorKeys`: 직전 기간에 입고가 있던 거래처 — 전월 입고분을 이번 달에 지급해도 매입 이중 방지.
 */
export function excludeBankPurchasesWhenDirectInboundPresent(
  inboundByVendor: Record<string, number>,
  bankByVendor: Record<string, number>,
  priorInboundVendorKeys?: ReadonlySet<string>
): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(bankByVendor)) {
    const bankAmt = Number(v) || 0
    if (bankAmt <= 0) continue
    if ((Number(inboundByVendor[k]) || 0) > 0) continue
    if (priorInboundVendorKeys?.has(k)) continue
    out[k] = bankAmt
  }
  return out
}

/** 본사 손익: 통장 지급을 「입고 정산」으로 볼 입고 조회 범위(개월, 기간 시작 직전) */
export const HQ_PL_PRIOR_INBOUND_LOOKBACK_MONTHS = 2

/** YYYY-MM-DD 기준 N개월 전 1일 (방콕 달력 문자열 연산) */
export function hqPriorInboundLookbackStart(
  startStr: string,
  months: number = HQ_PL_PRIOR_INBOUND_LOOKBACK_MONTHS
): string | null {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(String(startStr || '').trim())
  if (!m || months <= 0) return null
  const idx = Number(m[1]) * 12 + (Number(m[2]) - 1) - months
  const y = Math.floor(idx / 12)
  const mo = (idx % 12) + 1
  return `${y}-${String(mo).padStart(2, '0')}-01`
}

/** startStr 하루 전 (YYYY-MM-DD) */
export function dayBeforeYmd(startStr: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(startStr || '').trim())
  if (!m) return null
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

/**
 * 매장 손익 매입 정책 컷오프 (YYYY-MM, 방콕 기준 손익 연월).
 * - 이 연월부터: 본사 출고 + 직원 직접입고만 (통장 purchase_payment 제외)
 * - 직전 연월까지: 입고 없는 거래처는 통장 매입대금 포함 (구 정책)
 */
export const STORE_PL_BANK_PURCHASE_EXCLUDED_FROM_YM = '2026-10'

/** 손익 yearMonth(YYYY-MM)가 컷오프 이전이면 통장 매입대금을 매입에 넣을 수 있음 */
export function storeIncomeStatementIncludesBankPurchasePayments(yearMonth: string): boolean {
  const ym = String(yearMonth || '').trim().slice(0, 7)
  if (!/^\d{4}-\d{2}$/.test(ym)) return false
  return ym < STORE_PL_BANK_PURCHASE_EXCLUDED_FROM_YM
}

/**
 * 매장 손익에 넣을 통장 매입대금 맵.
 * 2026-09까지: 같은 기간 직접입고가 없는 거래처만 포함.
 * 2026-10부터: 항상 빈 객체(지급 정산만).
 */
export function bankPurchasePaymentsForStoreIncomeStatement(
  inboundByVendor: Record<string, number>,
  bankByVendor: Record<string, number>,
  yearMonth: string
): Record<string, number> {
  if (!storeIncomeStatementIncludesBankPurchasePayments(yearMonth)) return {}
  return excludeBankPurchasesWhenDirectInboundPresent(inboundByVendor, bankByVendor)
}

export function purchaseVendorKeyMatchesRaw(
  vendorKey: string,
  raw: string | null | undefined,
  index: VendorPurchaseKeyIndex
): boolean {
  const trimmed = String(raw || '').trim()
  if (vendorKey === '__pl_vendor_unknown__') return !trimmed
  if (!trimmed) return false
  return resolvePurchaseVendorKey(vendorKey, index) === resolvePurchaseVendorKey(trimmed, index)
}
