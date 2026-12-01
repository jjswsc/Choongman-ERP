/**
 * 매장 손익 orphan purchase_payment 목록 (서버)
 */

import {
  buildOrphanPurchasePaymentRows,
  PL_ORPHAN_PURCHASE_CUTOFF_YM,
  plDateToYm,
  summarizeOrphanPurchasePaymentRows,
  type PlOrphanPurchasePaymentRow,
} from '@/lib/accounting-pl-orphan-purchase-payment'
import { netBankPurchasePaymentForIncomeStatement } from '@/lib/accounting-bank-purchase-inbound-net'
import {
  buildVendorPurchaseKeyIndex,
  normalizeVendorAmountMap,
  resolvePurchaseVendorKey,
} from '@/lib/accounting-purchase-vendor-key'
import {
  isHqVendorPurchaseKey,
  type HqVendorMatchIndex,
} from '@/lib/accounting-reports-purchase-hq-dedupe'
import {
  bankExpenseInPlPeriod,
  bankWithdrawCountsTowardPlExpense,
} from '@/lib/accounting-reports-expense-routing'
import {
  buildBankWithdrawPlPeriodOrFilter,
  getDirectInboundPurchasesByVendor,
  loadHqVendorMatchIndex,
  loadInboundLinkedAmountByBankId,
  loadVendorCodeNormToNameMap,
  loadVendorPurchaseKeyIndex,
  type DirectInboundPurchaseOpts,
} from '@/lib/accounting-reports-purchase-sources'
import {
  buildStoreFieldOrIlikeFragment,
  storeMatchesIncomeFilter,
} from '@/lib/accounting-store-match'
import {
  ACCOUNTING_ROWS_MAX,
  isHqAccountingStoreRow,
} from '@/lib/accounting-reports-shared'
import { supabaseSelect, supabaseSelectFilter, supabaseSelectFilterAllPages } from '@/lib/supabase-server'

function monthsOverlappingRange(startStr: string, endStr: string): string[] {
  const startYm = startStr.slice(0, 7)
  const endYm = endStr.slice(0, 7)
  if (!/^\d{4}-\d{2}$/.test(startYm) || !/^\d{4}-\d{2}$/.test(endYm)) return []
  const out: string[] = []
  let [y, m] = startYm.split('-').map(Number)
  const [ey, em] = endYm.split('-').map(Number)
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`)
    m += 1
    if (m > 12) {
      m = 1
      y += 1
    }
    if (out.length > 36) break
  }
  return out
}

function ymFirstDay(ym: string): string {
  return `${ym}-01`
}

function ymLastDay(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${ym}-${String(last).padStart(2, '0')}`
}

function clampStartToCutoff(startStr: string): string {
  const cutoffStart = `${PL_ORPHAN_PURCHASE_CUTOFF_YM}-01`
  return startStr < cutoffStart ? cutoffStart : startStr
}

async function resolveBankAccountIds(params: {
  isHQ: boolean
  storeFilter: string
}): Promise<number[]> {
  const { isHQ, storeFilter } = params
  try {
    if (isHQ) {
      const bankAccRows = (await supabaseSelect('bank_accounts', { select: 'id,store', limit: 2000 })) as
        | { id?: number; store?: string }[]
        | null
      return (bankAccRows || [])
        .filter((a) => isHqAccountingStoreRow(String(a.store || '')))
        .map((a) => Number(a.id))
        .filter((id) => !isNaN(id) && id > 0)
    }
    if (storeFilter !== 'All') {
      const bankAccRows = (await supabaseSelectFilter(
        'bank_accounts',
        buildStoreFieldOrIlikeFragment('store', storeFilter),
        { select: 'id', limit: 2000 }
      )) as { id?: number }[] | null
      return (bankAccRows || []).map((a) => Number(a.id)).filter((id) => !isNaN(id) && id > 0)
    }
    const bankAccRows = (await supabaseSelect('bank_accounts', { select: 'id', limit: 2000 })) as
      | { id?: number }[]
      | null
    return (bankAccRows || []).map((a) => Number(a.id)).filter((id) => !isNaN(id) && id > 0)
  } catch {
    return []
  }
}

function plDateOf(transDate: string, expenseDate: string | null | undefined): string {
  const exp = expenseDate ? String(expenseDate).slice(0, 10) : ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(exp)) return exp
  return String(transDate || '').slice(0, 10)
}

export type ListOrphanPurchasePaymentsResult = {
  applicable: boolean
  cutoffYm: string
  startStr: string
  endStr: string
  totalNet: number
  count: number
  rows: PlOrphanPurchasePaymentRow[]
  truncated: boolean
}

/**
 * 매장 손익 범위의 orphan purchase_payment.
 * 본사(HQ) 손익 화면에서는 applicable=false (구·신정책 모두 HQ는 통장 매입대금 규칙이 다름).
 */
export async function listOrphanPurchasePaymentsForPlScope(params: {
  startStr: string
  endStr: string
  storeFilter: string
  isHQ: boolean
}): Promise<ListOrphanPurchasePaymentsResult> {
  const cutoffYm = PL_ORPHAN_PURCHASE_CUTOFF_YM
  const empty = (applicable: boolean): ListOrphanPurchasePaymentsResult => ({
    applicable,
    cutoffYm,
    startStr: params.startStr,
    endStr: params.endStr,
    totalNet: 0,
    count: 0,
    rows: [],
    truncated: false,
  })

  if (params.isHQ) return empty(false)

  const startStr = clampStartToCutoff(String(params.startStr || '').slice(0, 10))
  const endStr = String(params.endStr || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startStr) || !/^\d{4}-\d{2}-\d{2}$/.test(endStr) || startStr > endStr) {
    return { ...empty(true), startStr, endStr }
  }

  const storeFilter = params.storeFilter
  const [hqIndex, vendorKeyIndex, vendorNameMap] = await Promise.all([
    loadHqVendorMatchIndex(),
    loadVendorPurchaseKeyIndex(),
    loadVendorCodeNormToNameMap(),
  ])

  const accountIds = await resolveBankAccountIds({ isHQ: false, storeFilter })
  if (accountIds.length === 0) {
    return { ...empty(true), startStr, endStr }
  }

  const idList = accountIds.join(',')
  type BtRow = {
    id?: number
    amount?: number
    category?: string
    vendor_code?: string | null
    store?: string | null
    trans_date?: string
    expense_date?: string | null
    memo?: string | null
  }
  let btRows: BtRow[] = []
  try {
    btRows = (await supabaseSelectFilterAllPages(
      'bank_transactions',
      `account_id=in.(${idList})&trans_type=eq.withdraw&${buildBankWithdrawPlPeriodOrFilter(startStr, endStr)}`,
      {
        select: 'id,amount,category,vendor_code,store,trans_date,expense_date,memo',
        order: 'id.asc',
        pageSize: 8000,
        maxRows: ACCOUNTING_ROWS_MAX,
      }
    )) as BtRow[]
  } catch {
    return { ...empty(true), startStr, endStr }
  }
  const truncated = btRows.length >= ACCOUNTING_ROWS_MAX

  const inPeriod = btRows.filter((r) =>
    bankExpenseInPlPeriod(String(r.trans_date || ''), r.expense_date, startStr, endStr)
  )

  const purchasePay = inPeriod.filter(
    (r) => String(r.category || '').toLowerCase() === 'purchase_payment'
  )
  const linkedByBankId = await loadInboundLinkedAmountByBankId(
    purchasePay.map((r) => Number(r.id)).filter((id) => id > 0)
  )

  const bankLines = []
  for (const r of purchasePay) {
    if (storeFilter !== 'All') {
      const bts = String(r.store || '').trim()
      if (bts && !storeMatchesIncomeFilter(bts, storeFilter)) continue
    }
    const bankId = Number(r.id) || 0
    const netAmt = netBankPurchasePaymentForIncomeStatement(
      Number(r.amount) || 0,
      bankId > 0 ? linkedByBankId.get(bankId) || 0 : 0
    )
    if (netAmt <= 0) continue
    bankLines.push({
      bankId,
      plDate: plDateOf(String(r.trans_date || ''), r.expense_date),
      store: String(r.store || '').trim(),
      vendorRaw: String(r.vendor_code || '').trim() || '__pl_vendor_unknown__',
      netAmount: netAmt,
      memo: String(r.memo || ''),
    })
  }

  const months = monthsOverlappingRange(startStr, endStr).filter(
    (ym) => ym >= PL_ORPHAN_PURCHASE_CUTOFF_YM
  )
  const inboundVendorKeysByYm = new Map<string, Set<string>>()
  const storeInboundOpts: DirectInboundPurchaseOpts = {
    excludeFromHqInbound: true,
    hqIndex,
    ...(storeFilter === 'All' ? { excludeHqLocations: true } : {}),
  }

  for (const ym of months) {
    const mStart = ymFirstDay(ym)
    const mEnd = ymLastDay(ym)
    const rangeStart = mStart < startStr ? startStr : mStart
    const rangeEnd = mEnd > endStr ? endStr : mEnd
    let byVendor: Record<string, number> = {}
    try {
      const inbound = await getDirectInboundPurchasesByVendor(
        storeFilter !== 'All' ? storeFilter : null,
        rangeStart,
        rangeEnd,
        {},
        storeInboundOpts
      )
      byVendor = normalizeVendorAmountMap(inbound.byVendor, vendorKeyIndex)
    } catch {
      byVendor = {}
    }
    const set = new Set<string>()
    for (const [k, amt] of Object.entries(byVendor)) {
      if ((Number(amt) || 0) > 0) set.add(k)
    }
    inboundVendorKeysByYm.set(ym, set)
  }

  const expenseVendorKeysByYm = new Map<string, Set<string>>()
  for (const r of inPeriod) {
    if (!bankWithdrawCountsTowardPlExpense(r.category)) continue
    if (storeFilter !== 'All') {
      const bts = String(r.store || '').trim()
      if (bts && !storeMatchesIncomeFilter(bts, storeFilter)) continue
    }
    const raw = String(r.vendor_code || '').trim()
    if (!raw) continue
    const key = resolvePurchaseVendorKey(raw, vendorKeyIndex)
    if (isHqVendorPurchaseKey(key, hqIndex)) continue
    const ym = plDateToYm(plDateOf(String(r.trans_date || ''), r.expense_date))
    if (!expenseVendorKeysByYm.has(ym)) expenseVendorKeysByYm.set(ym, new Set())
    expenseVendorKeysByYm.get(ym)!.add(key)
  }

  const rows = buildOrphanPurchasePaymentRows({
    bankLines,
    inboundVendorKeysByYm,
    expenseVendorKeysByYm,
    resolveVendorKey: (raw) => resolvePurchaseVendorKey(raw, vendorKeyIndex),
    isHqVendorKey: (key) => isHqVendorPurchaseKey(key, hqIndex as HqVendorMatchIndex),
    vendorLabelForKey: (key) => {
      if (key === '__pl_vendor_unknown__') return key
      const fromCode = vendorNameMap[key.toLowerCase()]
      if (fromCode) return fromCode
      return key
    },
  })

  const { totalNet, count } = summarizeOrphanPurchasePaymentRows(rows)
  return {
    applicable: true,
    cutoffYm,
    startStr,
    endStr,
    totalNet,
    count,
    rows,
    truncated,
  }
}

/** badge용 — rows 생략하지 않고 동일 결과에서 count/total만 쓸 때 클라이언트에서 처리 */
export type { PlOrphanPurchasePaymentRow }
