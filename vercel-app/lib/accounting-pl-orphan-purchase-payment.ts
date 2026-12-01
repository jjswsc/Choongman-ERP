/**
 * 매장 손익 신정책(2026-10~): purchase_payment 중 매입·비용 어디에도 안 잡히는 orphan 판정·권장조치
 * (순수 함수 — 서버 fetch 는 *-server.ts)
 */

import {
  STORE_PL_BANK_PURCHASE_EXCLUDED_FROM_YM,
  storeIncomeStatementIncludesBankPurchasePayments,
} from '@/lib/accounting-purchase-vendor-key'

export type OrphanPurchasePaymentSuggest = 'expense' | 'inbound' | 'review'

export type PlOrphanPurchasePaymentRow = {
  bankId: number
  ym: string
  plDate: string
  store: string
  vendorKey: string
  vendorLabel: string
  netAmount: number
  memo: string
  suggest: OrphanPurchasePaymentSuggest
  sameVendorHasExpense: boolean
}

export const PL_ORPHAN_PURCHASE_CUTOFF_YM = STORE_PL_BANK_PURCHASE_EXCLUDED_FROM_YM

export function isYmSubjectToOrphanPurchaseCheck(ym: string): boolean {
  return !storeIncomeStatementIncludesBankPurchasePayments(ym)
}

/** 손익 인식일 YYYY-MM-DD → YYYY-MM */
export function plDateToYm(plDate: string): string {
  return String(plDate || '').trim().slice(0, 7)
}

const EXPENSE_HINT =
  /shopee|shopeepay|pantos|grab|lineman|logistics|ขนส่ง|ค่าส่ง|turnkey|graphic|กราฟฟิก|onelife|power\s*pig|พาวเวอร์พิก/i

const INBOUND_HINT =
  /meat|meatas|ice\b|น้ำแข็ง|baker|charcoal|อาหาร|เนื้อ|churro|green\s*tea|กรีนที|axtra|แม็คโคร|makro|cp\s*axtra|ซีพี|food\s*service|ฟู้ด|common\s*view|siam\s*food|สยามฟู้ด|เส้นมันเทศ/i

/**
 * 표시용 권장 조치. 플랫폼·물류 → 비용, 식자재·매장공급 → 입고, 그 외 확인.
 */
export function suggestOrphanPurchasePaymentAction(
  vendorLabel: string,
  memo: string
): OrphanPurchasePaymentSuggest {
  const blob = `${vendorLabel || ''} ${memo || ''}`
  if (EXPENSE_HINT.test(blob)) return 'expense'
  if (INBOUND_HINT.test(blob)) return 'inbound'
  return 'review'
}

export type OrphanBankLineInput = {
  bankId: number
  plDate: string
  store: string
  vendorRaw: string
  netAmount: number
  memo: string
}

/**
 * 이미 조회·정규화된 통장 줄 + 월별 입고/비용 거래처 집합으로 orphan 행 생성.
 * HQ 키·컷오프 미만 월·net<=0·동월 입고 있는 거래처는 제외.
 */
export function buildOrphanPurchasePaymentRows(params: {
  bankLines: OrphanBankLineInput[]
  /** ym → 직접입고 있는 vendorKey 집합 */
  inboundVendorKeysByYm: Map<string, Set<string>>
  /** ym → 비용 경로(purchase_payment 제외)에 잡힌 vendorKey 집합 */
  expenseVendorKeysByYm: Map<string, Set<string>>
  resolveVendorKey: (raw: string) => string
  isHqVendorKey: (key: string) => boolean
  vendorLabelForKey: (key: string) => string
}): PlOrphanPurchasePaymentRow[] {
  const {
    bankLines,
    inboundVendorKeysByYm,
    expenseVendorKeysByYm,
    resolveVendorKey,
    isHqVendorKey,
    vendorLabelForKey,
  } = params
  const out: PlOrphanPurchasePaymentRow[] = []
  for (const line of bankLines) {
    const net = Math.round((Number(line.netAmount) || 0) * 100) / 100
    if (net <= 0) continue
    const plDate = String(line.plDate || '').trim().slice(0, 10)
    const ym = plDateToYm(plDate)
    if (!/^\d{4}-\d{2}$/.test(ym) || !isYmSubjectToOrphanPurchaseCheck(ym)) continue
    const vendorKey = resolveVendorKey(String(line.vendorRaw || '').trim() || '__pl_vendor_unknown__')
    if (isHqVendorKey(vendorKey)) continue
    const inboundSet = inboundVendorKeysByYm.get(ym)
    if (inboundSet && inboundSet.has(vendorKey)) continue
    const label = vendorLabelForKey(vendorKey) || vendorKey
    const memo = String(line.memo || '')
    const expenseSet = expenseVendorKeysByYm.get(ym)
    out.push({
      bankId: Number(line.bankId) || 0,
      ym,
      plDate,
      store: String(line.store || '').trim(),
      vendorKey,
      vendorLabel: label,
      netAmount: net,
      memo,
      suggest: suggestOrphanPurchasePaymentAction(label, memo),
      sameVendorHasExpense: Boolean(expenseSet?.has(vendorKey)),
    })
  }
  out.sort((a, b) => b.netAmount - a.netAmount || a.plDate.localeCompare(b.plDate) || a.bankId - b.bankId)
  return out
}

export function summarizeOrphanPurchasePaymentRows(rows: PlOrphanPurchasePaymentRow[]): {
  totalNet: number
  count: number
} {
  let totalNet = 0
  for (const r of rows) totalNet += Number(r.netAmount) || 0
  return { totalNet: Math.round(totalNet * 100) / 100, count: rows.length }
}
