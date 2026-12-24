import { pickPayablePaymentKeeperId } from '@/lib/receivable-payable'
import { supabaseSelectFilter, supabaseSelectFilterAllPages } from '@/lib/supabase-server'
import { parsePurchaseOrderCart } from '@/lib/purchase-order-cart'
import { storesMatchForGradeLookup } from '@/lib/grade-store-key-variants'
import { isOfficeStoreVariant, canonicalOfficeStore } from '@/lib/office-store-canonical'
import { ensureErpStoreMatchIndex } from '@/lib/accounting-store-match'
import type { ErpStoreMatchIndex } from '@/lib/erp-store-identity'
import { matchesAccountingStoreScopeRow } from '@/lib/accounting-store-row-match'
import { rowMatchesInvoiceFilter } from '@/lib/receivable-payable-invoice-filter'
import { mapWithConcurrency } from '@/lib/map-with-concurrency'
import {
  appendSaasTenantFilter,
  isMissingSaasTenantColumnError,
  isSaasTenantQueryBlocked,
  markSaasTenantColumnMissing,
  type SaasTenantScope,
} from '@/lib/saas-tenant-scope'

const PAYABLE_LEDGER_SELECT =
  'id,vendor_code,amount,ref_type,ref_id,trans_date,memo,bank_transaction_id,expense_accrual_id,petty_cash_transaction_id'

/** id 수천 개를 한 URL에 넣으면 16KB를 넘어 응답 헤더 파싱(HPE_HEADER_OVERFLOW)·414로 실패한다 */
const ID_IN_FILTER_CHUNK = 200
const ID_IN_FILTER_CONCURRENCY = 4

async function selectRowsByIdChunks<T>(table: string, ids: number[], select: string): Promise<T[]> {
  const chunks: number[][] = []
  for (let i = 0; i < ids.length; i += ID_IN_FILTER_CHUNK) chunks.push(ids.slice(i, i + ID_IN_FILTER_CHUNK))
  const parts = await mapWithConcurrency(chunks, ID_IN_FILTER_CONCURRENCY, async (chunk) =>
    ((await supabaseSelectFilter(table, `id=in.(${chunk.join(',')})`, {
      select,
      limit: chunk.length,
    })) as T[] | null) || []
  )
  return parts.flat()
}

export type PayableTransactionRow = {
  id?: number
  vendor_code?: string
  amount?: number
  ref_type?: string
  ref_id?: number
  trans_date?: string
  memo?: string
  created_at?: string
  bank_transaction_id?: number | null
  expense_accrual_id?: number | null
  petty_cash_transaction_id?: number | null
}

export type PayableAttributionMaps = {
  locationByInboundId: Map<number, string>
  storeByPoId: Map<number, string>
  storeByAccrualId: Map<number, string>
  storeByPettyId: Map<number, string>
  storeByBankId: Map<number, string>
}

function decodePayeeWithdrawalCategory(payeeCode: string | undefined | null): string {
  const src = String(payeeCode || '').trim()
  const marker = '::wm::'
  const idx = src.lastIndexOf(marker)
  if (idx < 0) return 'expense'
  return src.slice(idx + marker.length).trim().toLowerCase() || 'expense'
}

export function isPurchaseWithdrawalCategory(category: string): boolean {
  const c = String(category || '').trim().toLowerCase()
  return c === 'purchase_payment' || c === 'purchase_advance'
}

function isPurchasePaymentRow(r: PayableTransactionRow): boolean {
  if (String(r.ref_type || '') === 'Payment') return true
  if (r.expense_accrual_id != null && Number(r.expense_accrual_id) > 0) return false
  if (r.bank_transaction_id != null && Number(r.bank_transaction_id) > 0) {
    return Number(r.amount ?? 0) < 0
  }
  return false
}

export type PurchasePayableLedgerFilterOptions = {
  /** 지급예정(expense_accrual) 중 매입대금·매입선급 카테고리 id — filterPurchasePayableLedgerRowsAsync 로 채움 */
  purchaseAccrualIds?: Set<number>
}

/**
 * 미지급금(매입) 원장 — 입고·매입 지급·기초이월만.
 * - 발주(PO)는 제외: 매입채무는 입고(검수 완료) 기준으로 확정한다(회계 규칙). 발주 미지급 행이 입고와
 *   같이 남으면 이중 계상되므로, 발주는 미지급금에 넣지 않는다(발주 예정은 발주 관리에서 확인).
 * - 일반 경비·급여 지출발생은 제외. 매장 매입대금·매입선급 지출 발생(청구)과 그 지급은 포함한다.
 * - 본사(CM Office) 귀속 매입 지출발생 청구: 같은 거래처에 본사 입고가 있으면 제외(이중 계상 방지).
 *   본사 입고가 없는 거래처의 매입 청구는 유지(지급만 남아 마이너스 되는 것 방지). 지급(Payment)은 유지.
 *   (매장 직접 매입 청구·지급 상계는 유지 — 2026-10-05 de2f352d 취지)
 */
export function isPurchasePayableLedgerRow(
  r: PayableTransactionRow,
  options?: PurchasePayableLedgerFilterOptions
): boolean {
  const refType = String(r.ref_type || '').trim()
  const accrualId = r.expense_accrual_id != null ? Number(r.expense_accrual_id) : 0
  // 매입대금·매입선급으로 등록한 지출 발생은 청구다. 통장 지급과 같은 거래처 잔액에서 상계한다.
  // 급여·일반 경비 지출 발생은 매입 원장에 넣지 않는다.
  if (refType === 'Expense') {
    return accrualId > 0 && (options?.purchaseAccrualIds?.has(accrualId) ?? false)
  }
  if (refType === 'InteriorExpense') return false
  if (refType === 'PO') return false

  if (refType === 'Payment') {
    if (accrualId <= 0) return true
    return options?.purchaseAccrualIds?.has(accrualId) ?? false
  }

  if (accrualId > 0) return false
  if (refType === 'Opening' || refType === 'Inbound') return true
  return isPurchasePaymentRow(r)
}

export async function loadPurchasePaymentAccrualIds(accrualIds: number[]): Promise<Set<number>> {
  const unique = [...new Set(accrualIds.filter((id) => id > 0))]
  if (!unique.length) return new Set()

  const out = new Set<number>()
  const chunkSize = 200
  for (let i = 0; i < unique.length; i += chunkSize) {
    const chunk = unique.slice(i, i + chunkSize)
    const rows = (await supabaseSelectFilter('expense_accruals', `id=in.(${chunk.join(',')})`, {
      select: 'id,payee_code',
      limit: chunk.length,
    })) as { id?: number; payee_code?: string | null }[] | null
    for (const row of rows || []) {
      const id = Number(row.id || 0)
      if (!id) continue
      if (isPurchaseWithdrawalCategory(decodePayeeWithdrawalCategory(row.payee_code))) {
        out.add(id)
      }
    }
  }
  return out
}

export async function loadBankCategoryByIdForPayables(
  rows: PayableTransactionRow[]
): Promise<Map<number, string>> {
  const bankIds = [
    ...new Set(
      (rows || [])
        .filter((r) => r.bank_transaction_id != null && Number(r.bank_transaction_id) > 0)
        .map((r) => Number(r.bank_transaction_id))
    ),
  ]
  const out = new Map<number, string>()
  if (!bankIds.length) return out
  const banks = await selectRowsByIdChunks<{ id?: number; category?: string | null }>(
    'bank_transactions',
    bankIds,
    'id,category'
  )
  for (const bt of banks) {
    if (bt.id == null) continue
    out.set(Number(bt.id), String(bt.category || '').trim().toLowerCase())
  }
  return out
}

/**
 * 일반 경비(expense) 통장 연동 지급은 매입채무 원장에서 제외.
 * 통장 용도가 매입대금·매입선급이면, 지출등록이 경비로 남아 있어도 지급·원천세는 미지급에서 차감한다.
 * (청구 Expense 행은 넣지 않는다 — 입고와 이중 계상 방지)
 */
export function isPurchasePayableLedgerRowWithBankCategory(
  r: PayableTransactionRow,
  options: PurchasePayableLedgerFilterOptions & { bankCategoryById?: Map<number, string> }
): boolean {
  const bankId = Number(r.bank_transaction_id || 0)
  const cat = bankId ? String(options.bankCategoryById?.get(bankId) || '').trim().toLowerCase() : ''
  const refType = String(r.ref_type || '').trim()
  if (
    bankId > 0 &&
    isPurchaseWithdrawalCategory(cat) &&
    (refType === 'Payment' || refType === 'Withholding')
  ) {
    return true
  }
  if (!isPurchasePayableLedgerRow(r, options)) return false
  if (!bankId) return true
  if (cat !== 'expense') return true
  const accrualId = Number(r.expense_accrual_id || 0)
  return accrualId > 0 && (options.purchaseAccrualIds?.has(accrualId) ?? false)
}

export async function filterPurchasePayableLedgerRowsAsync(
  rows: PayableTransactionRow[]
): Promise<PayableTransactionRow[]> {
  const accrualIds = rows
    .filter((r) => {
      const refType = String(r.ref_type || '')
      return (refType === 'Payment' || refType === 'Expense') && Number(r.expense_accrual_id || 0) > 0
    })
    .map((r) => Number(r.expense_accrual_id))
  const purchaseAccrualIds = await loadPurchasePaymentAccrualIds(accrualIds)
  const bankCategoryById = await loadBankCategoryByIdForPayables(rows)
  return rows.filter((r) =>
    isPurchasePayableLedgerRowWithBankCategory(r, { purchaseAccrualIds, bankCategoryById })
  )
}

/** @deprecated 동기 필터 — 지급예정 매입 지급은 누락될 수 있음. API는 filterPurchasePayableLedgerRowsAsync 사용 */
export function filterPurchasePayableLedgerRows(rows: PayableTransactionRow[]): PayableTransactionRow[] {
  return rows.filter((r) => isPurchasePayableLedgerRow(r))
}

function isPayableOfficeLocation(store: string): boolean {
  return isOfficeStoreVariant(store)
}

export function matchesPayableStoreNorm(
  resolved: string | null | undefined,
  storeFilter: string,
  index?: ErpStoreMatchIndex
): boolean {
  const f = storeFilter.trim()
  if (!f || f.toLowerCase() === 'all' || f === '전체') return true
  const r = String(resolved || '').trim()
  if (!r) return false
  if (index) {
    return matchesAccountingStoreScopeRow(r, f, index.masters, index.legacyToCanonical)
  }
  if (isPayableOfficeLocation(f) && isPayableOfficeLocation(r)) return true
  return storesMatchForGradeLookup(r, f)
}

function rowMatchesPayableStoreFilter(
  r: PayableTransactionRow,
  storeFilter: string,
  maps: PayableAttributionMaps,
  index?: ErpStoreMatchIndex
): boolean {
  const attributed = resolvePayableAttributedStore(r, maps)
  return matchesPayableStoreNorm(attributed, storeFilter, index)
}

export function isPayableStoreFilterActive(storeFilter: string | undefined | null): boolean {
  const s = String(storeFilter || '').trim()
  if (!s) return false
  const lower = s.toLowerCase()
  return lower !== 'all' && lower !== '전체'
}

function poAttributedStore(po: { location_name?: string; cart_json?: string }): string | null {
  const { meta, items } = parsePurchaseOrderCart(po.cart_json)
  const rel = String(meta?.relatedStore || '').trim()
  if (rel) return rel
  const lineStore = items.map((i) => String(i.store || '').trim()).find(Boolean)
  if (lineStore) return lineStore
  const loc = String(po.location_name || '').trim()
  return loc || null
}

/**
 * 매장 귀속 — 확정 소스만 (거래처·날짜·금액·입고짝짓기 추측 금지).
 * - 입고/PO: 해당 문서 로케이션
 * - Payment: 통장 매장만 (있으면). 없으면 지급예정/시재의 매장
 * - 그 외: 지급예정·시재·통장 순
 */
export function resolvePayableAttributedStore(
  r: PayableTransactionRow,
  maps: PayableAttributionMaps
): string | null {
  let store: string | null = null
  if (r.ref_type === 'Inbound' && r.ref_id != null) {
    store = maps.locationByInboundId.get(Number(r.ref_id)) || null
  } else if (r.ref_type === 'PO' && r.ref_id != null) {
    store = maps.storeByPoId.get(Number(r.ref_id)) || null
  } else if (isPurchasePaymentRow(r)) {
    const bankId = r.bank_transaction_id != null ? Number(r.bank_transaction_id) : 0
    if (bankId > 0) store = maps.storeByBankId.get(bankId) || null
    if (!store && r.expense_accrual_id != null && Number(r.expense_accrual_id) > 0) {
      store = maps.storeByAccrualId.get(Number(r.expense_accrual_id)) || null
    }
    if (!store && r.petty_cash_transaction_id != null && Number(r.petty_cash_transaction_id) > 0) {
      store = maps.storeByPettyId.get(Number(r.petty_cash_transaction_id)) || null
    }
  } else if (r.expense_accrual_id != null && Number(r.expense_accrual_id) > 0) {
    store = maps.storeByAccrualId.get(Number(r.expense_accrual_id)) || null
  } else if (r.petty_cash_transaction_id != null && Number(r.petty_cash_transaction_id) > 0) {
    store = maps.storeByPettyId.get(Number(r.petty_cash_transaction_id)) || null
  } else if (r.bank_transaction_id != null && Number(r.bank_transaction_id) > 0) {
    store = maps.storeByBankId.get(Number(r.bank_transaction_id)) || null
  }
  if (!store) return null
  return canonicalOfficeStore(store)
}

export async function buildPayableAttributionMaps(rows: PayableTransactionRow[]): Promise<PayableAttributionMaps> {
  const inboundIdsAll = [
    ...new Set((rows || []).filter((r) => r.ref_type === 'Inbound' && r.ref_id != null).map((r) => Number(r.ref_id))),
  ]
  const locationByInboundId = new Map<number, string>()
  if (inboundIdsAll.length > 0) {
    const batches = await selectRowsByIdChunks<{ id?: number; location?: string }>(
      'inbound_batches',
      inboundIdsAll,
      'id,location'
    )
    for (const b of batches) {
      if (b.id != null) locationByInboundId.set(Number(b.id), String(b.location || '').trim())
    }
  }

  const poIdsAll = [
    ...new Set((rows || []).filter((r) => r.ref_type === 'PO' && r.ref_id != null).map((r) => Number(r.ref_id))),
  ]
  const storeByPoId = new Map<number, string>()
  if (poIdsAll.length > 0) {
    const pos = await selectRowsByIdChunks<{ id?: number; location_name?: string; cart_json?: string }>(
      'purchase_orders',
      poIdsAll,
      'id,location_name,cart_json'
    )
    for (const p of pos) {
      if (p.id == null) continue
      const s = poAttributedStore(p)
      if (s) storeByPoId.set(Number(p.id), s)
    }
  }

  const eids = [
    ...new Set(
      (rows || [])
        .filter((r) => r.expense_accrual_id != null && Number(r.expense_accrual_id) > 0)
        .map((r) => Number(r.expense_accrual_id))
    ),
  ]
  const storeByAccrualId = new Map<number, string>()
  if (eids.length > 0) {
    const accr = await selectRowsByIdChunks<{ id?: number; store_name?: string | null }>(
      'expense_accruals',
      eids,
      'id,store_name'
    )
    for (const a of accr) {
      if (a.id == null) continue
      const sn = String(a.store_name || '').trim()
      if (sn) storeByAccrualId.set(Number(a.id), sn)
    }
  }

  const pettyIds = [
    ...new Set(
      (rows || [])
        .filter((r) => r.petty_cash_transaction_id != null && Number(r.petty_cash_transaction_id) > 0)
        .map((r) => Number(r.petty_cash_transaction_id))
    ),
  ]
  const storeByPettyId = new Map<number, string>()
  if (pettyIds.length > 0) {
    const petty = await selectRowsByIdChunks<{ id?: number; store?: string | null }>(
      'petty_cash_transactions',
      pettyIds,
      'id,store'
    )
    for (const p of petty) {
      if (p.id == null) continue
      const st = String(p.store || '').trim()
      if (st) storeByPettyId.set(Number(p.id), st)
    }
  }

  const bankIdsAll = [
    ...new Set(
      (rows || [])
        .filter((r) => r.bank_transaction_id != null && Number(r.bank_transaction_id) > 0)
        .map((r) => Number(r.bank_transaction_id))
    ),
  ]
  const storeByBankId = new Map<number, string>()
  if (bankIdsAll.length > 0) {
    const banks = await selectRowsByIdChunks<{ id?: number; store?: string | null; account_id?: number | null }>(
      'bank_transactions',
      bankIdsAll,
      'id,store,account_id'
    )
    const missingAccountIds: number[] = []
    for (const bt of banks) {
      if (bt.id == null) continue
      const st = String(bt.store || '').trim()
      if (st) {
        storeByBankId.set(Number(bt.id), st)
        continue
      }
      const accountId = Number(bt.account_id || 0)
      if (accountId > 0) missingAccountIds.push(accountId)
    }
    if (missingAccountIds.length > 0) {
      const uniqueAccountIds = [...new Set(missingAccountIds)]
      const accounts = (await supabaseSelectFilter('bank_accounts', `id=in.(${uniqueAccountIds.join(',')})`, {
        select: 'id,store',
        limit: 5000,
      })) as { id?: number; store?: string | null }[] | null
      const storeByAccountId = new Map<number, string>()
      for (const a of accounts || []) {
        if (a.id == null) continue
        const st = String(a.store || '').trim()
        if (st) storeByAccountId.set(Number(a.id), st)
      }
      for (const bt of banks) {
        if (bt.id == null || storeByBankId.has(Number(bt.id))) continue
        const accountId = Number(bt.account_id || 0)
        const st = accountId > 0 ? storeByAccountId.get(accountId) : undefined
        if (st) storeByBankId.set(Number(bt.id), st)
      }
    }
  }

  return {
    locationByInboundId,
    storeByPoId,
    storeByAccrualId,
    storeByPettyId,
    storeByBankId,
  }
}

/** 동일 입고(ref_id)에 payable이 2행 이상이면 id가 가장 작은 1행만 원장에 반영 */
export function dedupeInboundPayableLedgerRows(rows: PayableTransactionRow[]): PayableTransactionRow[] {
  const bestByInboundRef = new Map<number, PayableTransactionRow>()
  const rest: PayableTransactionRow[] = []

  for (const row of rows) {
    if (String(row.ref_type || '') !== 'Inbound') {
      rest.push(row)
      continue
    }
    const refId = Number(row.ref_id || 0)
    if (!refId) {
      rest.push(row)
      continue
    }
    const prev = bestByInboundRef.get(refId)
    if (!prev) {
      bestByInboundRef.set(refId, row)
      continue
    }
    const prevId = Number(prev.id ?? 0)
    const rowId = Number(row.id ?? 0)
    if (rowId > 0 && (prevId <= 0 || rowId < prevId)) {
      bestByInboundRef.set(refId, row)
    }
  }

  return [...rest, ...bestByInboundRef.values()]
}

/** 동일 통장 출금(bank_transaction_id)에 Payment 2행 이상이면 지급예정 연동 행 우선 1행만 원장에 반영 */
export function dedupePayablePaymentLedgerRows(rows: PayableTransactionRow[]): PayableTransactionRow[] {
  const byBankId = new Map<number, PayableTransactionRow[]>()
  const rest: PayableTransactionRow[] = []

  for (const row of rows) {
    if (String(row.ref_type || '') !== 'Payment') {
      rest.push(row)
      continue
    }
    const bankId = Number(row.bank_transaction_id || 0)
    if (!bankId) {
      rest.push(row)
      continue
    }
    const bucket = byBankId.get(bankId) || []
    bucket.push(row)
    byBankId.set(bankId, bucket)
  }

  const keptPayments: PayableTransactionRow[] = []
  for (const bucket of byBankId.values()) {
    const keeperId = pickPayablePaymentKeeperId(
      bucket.map((r) => ({ id: r.id, expense_accrual_id: r.expense_accrual_id }))
    )
    const keeper = keeperId != null ? bucket.find((r) => Number(r.id) === keeperId) : bucket[0]
    if (keeper) keptPayments.push(keeper)
  }

  return [...rest, ...keptPayments]
}

/**
 * 미지급 원장 로드.
 * 조회 경로에서는 DB를 절대 수정하지 않는다.
 * (과거: 조회마다 Payment 중복을 최대 24건씩 DELETE → 목록+요약 병렬 호출 시 잔액이 매번 달라짐)
 * DB 물리 정리는 scripts/apply-payable-payment-bank-dedupe.mjs 등 일회성 경로만 사용.
 */
export async function loadPayableTransactionsToEnd(params: {
  vendorFilter?: string
  endStr: string
  tenantScope?: SaasTenantScope
}): Promise<PayableTransactionRow[]> {
  if (params.tenantScope && isSaasTenantQueryBlocked(params.tenantScope, 'payable_transactions')) return []
  const parts: string[] = []
  if (params.vendorFilter) parts.push(`vendor_code=ilike.${encodeURIComponent(params.vendorFilter)}`)
  if (params.endStr) parts.push(`trans_date=lte.${params.endStr}`)
  const baseFilter = parts.length ? parts.join('&') : 'id=gt.0'
  const filter = params.tenantScope
    ? appendSaasTenantFilter(baseFilter, params.tenantScope, 'payable_transactions')
    : baseFilter
  // order 필수: 없으면 PostgREST Range 페이지가 비결정적이라 조회마다 행이 빠지거나 겹침
  let rows: PayableTransactionRow[]
  try {
    rows = (await supabaseSelectFilterAllPages('payable_transactions', filter, {
      select: PAYABLE_LEDGER_SELECT,
      order: 'id.asc',
      pageSize: 8000,
      maxRows: 2_000_000,
    })) as PayableTransactionRow[]
  } catch (e) {
    if (params.tenantScope?.enforce && isMissingSaasTenantColumnError(e)) {
      markSaasTenantColumnMissing('payable_transactions')
      return []
    }
    throw e
  }
  return dedupePayablePaymentLedgerRows(dedupeInboundPayableLedgerRows(rows))
}

/**
 * 본사(CM Office·입고등록 등) 귀속 매입 지출발생(Expense) 청구 정리.
 * - 같은 거래처에 본사 입고가 있으면 Expense 청구 제외(입고와 이중 계상 방지)
 * - 본사 입고가 없는 거래처 Expense는 유지(물류비 등 지급만 남아 마이너스 방지)
 * 매장 청구·Payment/Inbound/Opening은 건드리지 않는다.
 */
export function excludeOfficeAttributedPurchaseExpenseClaims(
  rows: PayableTransactionRow[],
  maps: PayableAttributionMaps
): PayableTransactionRow[] {
  const vendorsWithOfficeInbound = new Set<string>()
  for (const r of rows || []) {
    if (String(r.ref_type || '').trim() !== 'Inbound') continue
    const attributed = resolvePayableAttributedStore(r, maps)
    if (!attributed || !isPayableOfficeLocation(attributed)) continue
    const vc = String(r.vendor_code || '').trim()
    if (vc) vendorsWithOfficeInbound.add(vc)
  }

  return (rows || []).filter((r) => {
    if (String(r.ref_type || '').trim() !== 'Expense') return true
    const attributed = resolvePayableAttributedStore(r, maps)
    if (!attributed || !isPayableOfficeLocation(attributed)) return true
    const vc = String(r.vendor_code || '').trim()
    // 본사 입고가 있는 거래처만 Expense 청구 제외
    return !vendorsWithOfficeInbound.has(vc)
  })
}

export async function scopePayableLedgerRows(
  rows: PayableTransactionRow[],
  storeFilter?: string
): Promise<{ maps: PayableAttributionMaps; scopedRows: PayableTransactionRow[] }> {
  const maps = await buildPayableAttributionMaps(rows)
  const withoutOfficeExpense = excludeOfficeAttributedPurchaseExpenseClaims(rows, maps)
  const index = await ensureErpStoreMatchIndex()
  const scopedRows = isPayableStoreFilterActive(storeFilter)
    ? filterPayableRowsByStore(withoutOfficeExpense, storeFilter!, maps, index)
    : withoutOfficeExpense
  return { maps, scopedRows }
}

export function payableRowsOnOrAfterStart(
  rows: PayableTransactionRow[],
  startStr: string | undefined
): PayableTransactionRow[] {
  if (!startStr) return rows
  return rows.filter((r) => String(r.trans_date || '').slice(0, 10) >= startStr)
}

export function cumulativeBalanceByVendor(rows: PayableTransactionRow[]): Record<string, number> {
  const byVendor: Record<string, number> = {}
  for (const r of rows) {
    const vc = String(r.vendor_code || '').trim()
    if (!vc) continue
    byVendor[vc] = (byVendor[vc] || 0) + Number(r.amount ?? 0)
  }
  return byVendor
}

const LEDGER_BALANCE_EPS = 0.01

export function buildPayableListWithCumulative(params: {
  cumulativeByVendor: Record<string, number>
  periodByVendor: Record<string, { total: number; items: PayableTransactionRow[] }>
}): {
  vendorCode: string
  balance: number
  cumulativeBalance: number
  items: PayableTransactionRow[]
}[] {
  const { cumulativeByVendor, periodByVendor } = params
  const vendorCodes = new Set<string>([
    ...Object.keys(cumulativeByVendor).filter((vc) => Math.abs(cumulativeByVendor[vc] ?? 0) > LEDGER_BALANCE_EPS),
    ...Object.keys(periodByVendor),
  ])
  return Array.from(vendorCodes)
    .map((vendorCode) => ({
      vendorCode,
      balance: periodByVendor[vendorCode]?.total ?? 0,
      cumulativeBalance: cumulativeByVendor[vendorCode] ?? 0,
      items: (periodByVendor[vendorCode]?.items ?? []).sort((a, b) =>
        String(b.trans_date || '').localeCompare(String(a.trans_date || ''))
      ),
    }))
    .sort((a, b) => Math.abs(b.cumulativeBalance) - Math.abs(a.cumulativeBalance))
}

/** 인보이스 번호 검색 — 종료일까지 이력에서 매칭 행을 보여 주고, 기간 합계는 조회 기간 내 매칭만 */
export function buildPayableListForInvoiceFilter(params: {
  invoiceFilter: string
  scopedRows: PayableTransactionRow[]
  periodRows: PayableTransactionRow[]
  cumulativeByVendor: Record<string, number>
}): {
  vendorCode: string
  balance: number
  cumulativeBalance: number
  items: PayableTransactionRow[]
}[] {
  const q = String(params.invoiceFilter || '').trim()
  if (!q) return []

  const matches = (r: PayableTransactionRow) => rowMatchesInvoiceFilter(r, q)
  const matchedScoped = params.scopedRows.filter(matches)
  if (matchedScoped.length === 0) return []

  const matchedPeriod = params.periodRows.filter(matches)
  const periodByVendor: Record<string, number> = {}
  for (const r of matchedPeriod) {
    const vc = String(r.vendor_code || '').trim()
    if (!vc) continue
    periodByVendor[vc] = (periodByVendor[vc] || 0) + Number(r.amount ?? 0)
  }

  const byVendor: Record<string, PayableTransactionRow[]> = {}
  for (const r of matchedScoped) {
    const vc = String(r.vendor_code || '').trim()
    if (!vc) continue
    if (!byVendor[vc]) byVendor[vc] = []
    byVendor[vc].push(r)
  }

  return Object.keys(byVendor)
    .map((vendorCode) => ({
      vendorCode,
      balance: periodByVendor[vendorCode] ?? 0,
      cumulativeBalance: params.cumulativeByVendor[vendorCode] ?? 0,
      items: byVendor[vendorCode].sort((a, b) =>
        String(b.trans_date || '').localeCompare(String(a.trans_date || ''))
      ),
    }))
    .sort((a, b) => Math.abs(b.cumulativeBalance) - Math.abs(a.cumulativeBalance))
}

export function filterPayableRowsByStore(
  rows: PayableTransactionRow[],
  storeFilter: string,
  maps: PayableAttributionMaps,
  index?: ErpStoreMatchIndex
): PayableTransactionRow[] {
  if (!isPayableStoreFilterActive(storeFilter)) return rows

  return rows.filter((r) => rowMatchesPayableStoreFilter(r, storeFilter, maps, index))
}

export function aggregatePayableBalancesByVendor(
  rows: PayableTransactionRow[]
): { vendorCode: string; balance: number; count: number }[] {
  const byVendor: Record<string, { balance: number; count: number }> = {}
  for (const r of rows) {
    const vc = String(r.vendor_code || '').trim()
    if (!vc) continue
    if (!byVendor[vc]) byVendor[vc] = { balance: 0, count: 0 }
    byVendor[vc].balance += Number(r.amount ?? 0)
    byVendor[vc].count += 1
  }
  return Object.entries(byVendor)
    .map(([vendorCode, v]) => ({ vendorCode, balance: v.balance, count: v.count }))
    .sort((a, b) => b.balance - a.balance)
}
