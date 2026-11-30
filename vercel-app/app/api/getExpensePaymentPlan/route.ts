import { NextRequest, NextResponse } from 'next/server'
import { supabaseSelectFilter } from '@/lib/supabase-server'
import { expenseAccrualNetPayable } from '@/lib/expense-accrual-net'
import { normalizeExpenseWhtItems } from '@/lib/expense-wht-items'
import { settledPaidAbsFromPayableRows } from '@/lib/expense-accrual-settlement'
import { chunkIdsForInFilter } from '@/lib/expense-accrual-bank-link-candidates'
import { isAccountingRole, isFranchiseeRole, isManagerRole, isOfficeRole } from '@/lib/permissions'
import { requireAuth } from '@/lib/verify-auth'
import { buildExpenseAccrualPlanDateFilters } from '@/lib/expense-accrual-plan-filters'
import { parseExpenseAttachmentUrls } from '@/lib/expense-attachment-urls'
import { storesMatchForGradeLookup } from '@/lib/grade-store-key-variants'
import {
  appendSaasTenantFilter,
  isMissingSaasTenantColumnError,
  isSaasTenantQueryBlocked,
  markSaasTenantColumnMissing,
  resolveSaasTenantScope,
  type SaasTenantScope,
} from '@/lib/saas-tenant-scope'

function canViewExpensePaymentPlan(role: string): boolean {
  return (
    isOfficeRole(role) ||
    isAccountingRole(role) ||
    isManagerRole(role) ||
    isFranchiseeRole(role)
  )
}

function callerSeesAllAccrualStores(role: string): boolean {
  return isOfficeRole(role) || isAccountingRole(role)
}

type ExpenseAccrualRow = {
  id?: number
  payee_code?: string
  payee_name?: string
  amount?: number
  vat_amount?: number | null
  withholding_tax_amount?: number | null
  withholding_tax_items?: unknown
  expense_date?: string
  due_date?: string
  memo?: string
  account_subject_id?: number
  store_name?: string
  status?: string
  created_at?: string
  approved_by?: string
  approved_at?: string
  approval_note?: string
  rejected_by?: string
  rejected_at?: string
  rejection_note?: string
  attachment_urls?: string | null
  invoice_received?: boolean | null
  invoice_no?: string | null
  invoice_photo_url?: string | null
  document_no?: string | null
  payment_voucher_id?: number | null
  payee_account_holder?: string | null
  payee_bank_name?: string | null
  payee_bank_account_no?: string | null
}

function parseAttachmentUrls(raw: string | null | undefined): string[] {
  return parseExpenseAttachmentUrls(raw)
}

type PayableTxRow = {
  id?: number
  vendor_code?: string
  amount?: number
  ref_type?: string
  ref_id?: number
  trans_date?: string
  memo?: string
  expense_accrual_id?: number
  bank_transaction_id?: number | null
  petty_cash_transaction_id?: number | null
}

function decodePayeeCode(raw: string | undefined): { payeeCode: string; withdrawalCategory: string } {
  const src = String(raw || '').trim()
  const marker = '::wm::'
  const idx = src.lastIndexOf(marker)
  if (idx < 0) return { payeeCode: src, withdrawalCategory: 'expense' }
  const payeeCode = src.slice(0, idx).trim()
  const withdrawalCategory = src.slice(idx + marker.length).trim().toLowerCase() || 'expense'
  return { payeeCode, withdrawalCategory }
}

function inRange(dateStr: string | undefined, startStr: string, endStr: string): boolean {
  const d = String(dateStr || '').slice(0, 10)
  if (!d) return false
  return (!startStr || d >= startStr) && (!endStr || d <= endStr)
}

/** 발생일 또는 지급예정일 중 하나라도 기간에 들어오면 포함 (지급예정일만 미래인 건이 발생일 검색에서 누락되지 않도록) */
function accrualMatchesPlanDateRange(
  r: ExpenseAccrualRow,
  startStr: string,
  endStr: string
): boolean {
  if (!startStr && !endStr) return true
  const expOk = inRange(r.expense_date, startStr, endStr)
  const dueOk = inRange(r.due_date, startStr, endStr)
  return expOk || dueOk
}

function isPurchaseWithdrawalCategory(cat: string | undefined): boolean {
  const c = String(cat || '').trim().toLowerCase()
  return c === 'purchase_payment' || c === 'purchase_advance'
}

const ACCRUAL_PLAN_SELECT_WHT_ITEMS =
  'id,payee_code,payee_name,amount,vat_amount,withholding_tax_amount,withholding_tax_items,expense_date,due_date,memo,account_subject_id,store_name,status,created_at,approved_by,approved_at,approval_note,rejected_by,rejected_at,rejection_note,attachment_urls,invoice_received,invoice_no,invoice_photo_url,document_no,payee_account_holder,payee_bank_name,payee_bank_account_no,payment_voucher_id'

const ACCRUAL_PLAN_SELECT =
  'id,payee_code,payee_name,amount,vat_amount,withholding_tax_amount,expense_date,due_date,memo,account_subject_id,store_name,status,created_at,approved_by,approved_at,approval_note,rejected_by,rejected_at,rejection_note,attachment_urls,invoice_received,invoice_no,invoice_photo_url,document_no,payee_account_holder,payee_bank_name,payee_bank_account_no,payment_voucher_id'

const ACCRUAL_PLAN_SELECT_LEGACY =
  'id,payee_code,payee_name,amount,vat_amount,withholding_tax_amount,expense_date,due_date,memo,account_subject_id,store_name,status,created_at,approved_by,approved_at,approval_note,rejected_by,rejected_at,rejection_note,attachment_urls,invoice_received,invoice_no,invoice_photo_url,document_no'

const ACCRUAL_PLAN_SELECT_WHT_ITEMS_NO_PMV =
  'id,payee_code,payee_name,amount,vat_amount,withholding_tax_amount,withholding_tax_items,expense_date,due_date,memo,account_subject_id,store_name,status,created_at,approved_by,approved_at,approval_note,rejected_by,rejected_at,rejection_note,attachment_urls,invoice_received,invoice_no,invoice_photo_url,document_no,payee_account_holder,payee_bank_name,payee_bank_account_no'

const ACCRUAL_PLAN_SELECT_NO_PMV =
  'id,payee_code,payee_name,amount,vat_amount,withholding_tax_amount,expense_date,due_date,memo,account_subject_id,store_name,status,created_at,approved_by,approved_at,approval_note,rejected_by,rejected_at,rejection_note,attachment_urls,invoice_received,invoice_no,invoice_photo_url,document_no,payee_account_holder,payee_bank_name,payee_bank_account_no'

async function fetchExpenseAccrualsForPlanRange(
  startStr: string,
  endStr: string,
  tenantScope: SaasTenantScope
): Promise<ExpenseAccrualRow[]> {
  const filters = buildExpenseAccrualPlanDateFilters(startStr, endStr)
  const run = async (select: string) => {
    const batches = await Promise.all(
      filters.map((filter) =>
        supabaseSelectFilter('expense_accruals', appendSaasTenantFilter(filter, tenantScope, 'expense_accruals'), {
          select,
          order: 'due_date.asc,expense_date.asc,id.desc',
          limit: 5000,
        }) as Promise<ExpenseAccrualRow[]>
      )
    )
    const byId = new Map<number, ExpenseAccrualRow>()
    for (const rows of batches) {
      for (const r of rows || []) {
        const id = Number(r.id || 0)
        if (id > 0) byId.set(id, r)
      }
    }
    return [...byId.values()]
  }
  try {
    return await run(ACCRUAL_PLAN_SELECT_WHT_ITEMS)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (/payment_voucher_id/i.test(msg)) {
      try {
        return await run(ACCRUAL_PLAN_SELECT_WHT_ITEMS_NO_PMV)
      } catch (ePmv) {
        const msgPmv = ePmv instanceof Error ? ePmv.message : String(ePmv)
        if (/withholding_tax_items/i.test(msgPmv)) {
          try {
            return await run(ACCRUAL_PLAN_SELECT_NO_PMV)
          } catch (e2) {
            const msg2 = e2 instanceof Error ? e2.message : String(e2)
            if (/payee_bank|payee_account|column/i.test(msg2)) {
              return await run(ACCRUAL_PLAN_SELECT_LEGACY)
            }
            throw e2
          }
        }
        if (/payee_bank|payee_account|column/i.test(msgPmv)) {
          return await run(ACCRUAL_PLAN_SELECT_LEGACY)
        }
        throw ePmv
      }
    }
    if (/withholding_tax_items/i.test(msg)) {
      try {
        return await run(ACCRUAL_PLAN_SELECT)
      } catch (e2) {
        const msg2 = e2 instanceof Error ? e2.message : String(e2)
        if (/payment_voucher_id/i.test(msg2)) {
          try {
            return await run(ACCRUAL_PLAN_SELECT_NO_PMV)
          } catch (e3) {
            const msg3 = e3 instanceof Error ? e3.message : String(e3)
            if (/payee_bank|payee_account|column/i.test(msg3)) {
              return await run(ACCRUAL_PLAN_SELECT_LEGACY)
            }
            throw e3
          }
        }
        if (/payee_bank|payee_account|column/i.test(msg2)) {
          return await run(ACCRUAL_PLAN_SELECT_LEGACY)
        }
        throw e2
      }
    }
    if (/payee_bank|payee_account|column/i.test(msg)) {
      return await run(ACCRUAL_PLAN_SELECT_LEGACY)
    }
    throw e
  }
}

type VendorBankRow = {
  code?: string
  name?: string
  bank_account_no?: string | null
  bank_name?: string | null
}

async function loadVendorBankByCodes(codes: string[]): Promise<Map<string, VendorBankRow>> {
  const map = new Map<string, VendorBankRow>()
  const unique = [...new Set(codes.map((c) => String(c || '').trim()).filter((c) => c && !c.startsWith('auto_')))]
  if (unique.length === 0) return map
  const chunkSize = 80
  for (let i = 0; i < unique.length; i += chunkSize) {
    const chunk = unique.slice(i, i + chunkSize)
    const inList = chunk.map((c) => encodeURIComponent(c)).join(',')
    try {
      const rows = (await supabaseSelectFilter('vendors', `code=in.(${inList})`, {
        select: 'code,name,bank_account_no,bank_name',
        limit: chunk.length,
      })) as VendorBankRow[]
      for (const r of rows || []) {
        const code = String(r.code || '').trim()
        if (code) map.set(code, r)
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (/bank_name|column/i.test(msg)) {
        const rows = (await supabaseSelectFilter('vendors', `code=in.(${inList})`, {
          select: 'code,name,bank_account_no',
          limit: chunk.length,
        })) as VendorBankRow[]
        for (const r of rows || []) {
          const code = String(r.code || '').trim()
          if (code) map.set(code, r)
        }
      } else {
        console.warn('getExpensePaymentPlan vendor bank:', e)
      }
    }
  }
  return map
}

function resolvePayeeBankFields(
  r: ExpenseAccrualRow,
  payeeCode: string,
  vendorMap: Map<string, VendorBankRow>
): { payeeAccountHolder: string | null; payeeBankName: string | null; payeeBankAccountNo: string | null } {
  const vendor = vendorMap.get(payeeCode)
  const payeeName = String(r.payee_name || vendor?.name || payeeCode || '').trim()
  const vendorBank = String(vendor?.bank_name || '').trim()
  const vendorAcct = String(vendor?.bank_account_no || '').trim()
  // 스냅샷이 null/빈 문자열이면 거래처 마스터 fallback (빈 문자열로 fallback을 막지 않음)
  const snapHolderRaw =
    r.payee_account_holder != null ? String(r.payee_account_holder).trim() : ''
  const snapBankRaw = r.payee_bank_name != null ? String(r.payee_bank_name).trim() : ''
  const snapAcctRaw =
    r.payee_bank_account_no != null ? String(r.payee_bank_account_no).trim() : ''
  return {
    payeeAccountHolder: snapHolderRaw || payeeName || null,
    payeeBankName: snapBankRaw || vendorBank || null,
    payeeBankAccountNo: snapAcctRaw || vendorAcct || null,
  }
}

export async function GET(request: NextRequest) {
  const headers = new Headers()
  headers.set('Access-Control-Allow-Origin', '*')

  try {
    const authResult = await requireAuth(request, 'manager')
    if (authResult.errorResponse) {
      authResult.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
      return authResult.errorResponse
    }
    const auth = authResult.auth
    const tenantScope = await resolveSaasTenantScope({ auth })
    const emptyResponse = {
      success: true,
      expensePlans: [],
      purchasePlans: [],
      totals: { expensePlanned: 0, expenseRemaining: 0, logisticsRemaining: 0 },
      logisticsPlans: [],
    }
    if (
      isSaasTenantQueryBlocked(tenantScope, 'expense_accruals') ||
      isSaasTenantQueryBlocked(tenantScope, 'payable_transactions')
    ) {
      return NextResponse.json(emptyResponse, { headers })
    }
    const { searchParams } = new URL(request.url)
    const startStr = String(searchParams.get('startStr') || '').slice(0, 10)
    const endStr = String(searchParams.get('endStr') || '').slice(0, 10)
    const payeeFilter = String(searchParams.get('payeeFilter') || '').trim().toLowerCase()
    const vendorFilter = String(searchParams.get('vendorFilter') || '').trim().toLowerCase()
    const userRole = String(auth.role || '').trim()
    const callerStore = String(auth.store || '').trim()
    const allowedStores =
      (Array.isArray(auth.allowedStores) ? auth.allowedStores : [])
        .map((s) => String(s || '').trim())
        .filter(Boolean)
        .concat(callerStore)
    if (!canViewExpensePaymentPlan(userRole)) {
      return NextResponse.json(
        emptyResponse,
        { headers }
      )
    }
    const canSeeAllStores = callerSeesAllAccrualStores(userRole)
    const scopedAllowedStores = canSeeAllStores ? [] : allowedStores

    const [accrualRows, payableRows] = await Promise.all([
      fetchExpenseAccrualsForPlanRange(startStr, endStr, tenantScope),
      supabaseSelectFilter('payable_transactions', appendSaasTenantFilter('id=gt.0', tenantScope, 'payable_transactions'), {
        select: 'id,vendor_code,amount,ref_type,ref_id,trans_date,memo,expense_accrual_id,bank_transaction_id,petty_cash_transaction_id',
        order: 'trans_date.desc',
        limit: 10000,
      }) as Promise<PayableTxRow[]>,
    ])

    const bankIds = [
      ...new Set(
        (payableRows || [])
          .map((tx) => Number(tx.bank_transaction_id || 0))
          .filter((id) => id > 0)
      ),
    ]
    const bankNoteById = new Map<number, string>()
    for (const chunk of chunkIdsForInFilter(bankIds, 80)) {
      if (chunk.length === 0) continue
      const noteRows = (await supabaseSelectFilter('bank_transactions', `id=in.(${chunk.join(',')})`, {
        select: 'id,note',
        limit: 5000,
      })) as { id?: number; note?: string | null }[] | null
      for (const b of noteRows || []) {
        const id = Number(b.id || 0)
        if (id > 0) bankNoteById.set(id, String(b.note || ''))
      }
    }

    const paymentByAccrual = new Map<number, number>()
    for (const tx of payableRows || []) {
      const accrualId = Number(tx.expense_accrual_id || 0)
      if (!accrualId) continue
      const add = settledPaidAbsFromPayableRows([tx], {
        bankNoteById,
        excludeInternalBank: true,
      })
      if (add <= 0) continue
      paymentByAccrual.set(accrualId, (paymentByAccrual.get(accrualId) || 0) + add)
    }

    const scopedAccruals = (accrualRows || []).filter((r) => {
      if (scopedAllowedStores.length > 0) {
        const sn = String(r.store_name || '').trim()
        const storeAllowed = scopedAllowedStores.some((s) => storesMatchForGradeLookup(s, sn))
        if (!storeAllowed) return false
      }
      if ((startStr || endStr) && !accrualMatchesPlanDateRange(r, startStr, endStr)) return false
      if (payeeFilter || vendorFilter) {
        const decoded = decodePayeeCode(r.payee_code)
        const target = `${decoded.payeeCode || ''} ${r.payee_name || ''} ${decoded.withdrawalCategory}`.toLowerCase()
        if (payeeFilter && !target.includes(payeeFilter)) return false
        if (vendorFilter && !target.includes(vendorFilter)) return false
      }
      return true
    })

    const vendorMap = await loadVendorBankByCodes(
      scopedAccruals.map((r) => decodePayeeCode(r.payee_code).payeeCode)
    )

    const pmvIds = [
      ...new Set(
        scopedAccruals
          .map((r) => Number(r.payment_voucher_id || 0))
          .filter((n) => n > 0)
      ),
    ]
    const pmvNoById = new Map<number, string>()
    if (pmvIds.length > 0) {
      try {
        const pmvRows = (await supabaseSelectFilter(
          'payment_vouchers',
          `id=in.(${pmvIds.join(',')})`,
          { select: 'id,voucher_no', limit: pmvIds.length }
        )) as { id?: number; voucher_no?: string }[]
        for (const pv of pmvRows || []) {
          const pid = Number(pv.id || 0)
          const no = String(pv.voucher_no || '').trim()
          if (pid > 0 && no) pmvNoById.set(pid, no)
        }
      } catch {
        /* PMV 테이블 미배포 시 무시 */
      }
    }

    const mappedAccrualPlans = scopedAccruals
      .map((r) => {
        const decoded = decodePayeeCode(r.payee_code)
        const id = Number(r.id || 0)
        const gross = Math.abs(Number(r.amount || 0))
        const vatAmt = Math.max(0, Math.abs(Number(r.vat_amount ?? 0) || 0))
        const whtAmt = Math.max(0, Math.abs(Number(r.withholding_tax_amount ?? 0) || 0))
        const planned = expenseAccrualNetPayable(gross, whtAmt)
        const paid = paymentByAccrual.get(id) || 0
        const remaining = Math.max(0, planned - paid)
        const attachmentUrls = parseAttachmentUrls(r.attachment_urls)
        const bankFields = resolvePayeeBankFields(r, decoded.payeeCode || '', vendorMap)
        const paymentVoucherId =
          r.payment_voucher_id != null && Number(r.payment_voucher_id) > 0
            ? Number(r.payment_voucher_id)
            : null
        return {
          id,
          payeeCode: decoded.payeeCode || '',
          payeeName: r.payee_name || r.payee_code || '',
          withdrawalCategory: decoded.withdrawalCategory,
          grossAmount: gross,
          vatAmount: vatAmt,
          withholdingTaxAmount: whtAmt,
          withholdingTaxItems: normalizeExpenseWhtItems(r.withholding_tax_items),
          plannedAmount: planned,
          paidAmount: paid,
          remainingAmount: remaining,
          ...(attachmentUrls.length > 0 ? { attachmentUrls } : {}),
          invoiceReceived: Boolean(r.invoice_received),
          ...(String(r.invoice_no || '').trim() ? { invoiceNo: String(r.invoice_no).trim() } : {}),
          ...(String(r.invoice_photo_url || '').trim() ? { invoicePhotoUrl: String(r.invoice_photo_url).trim() } : {}),
          expenseDate: r.expense_date || '',
          dueDate: r.due_date || '',
          memo: r.memo || '',
          accountSubjectId: r.account_subject_id || null,
          status: (() => {
            const status = (() => {
              const raw = String(r.status || '').toLowerCase()
              if (raw === 'done') return 'paid'
              if (raw === 'partial') return 'approved'
              if (['planned', 'approved', 'paid', 'rejected'].includes(raw)) return raw
              return 'planned'
            })()
            if (status === 'rejected') return 'rejected'
            if (remaining <= 0) return 'paid'
            // paid 이지만 그림자(internal) 통장만 있으면 잔액 남음 → 지급대기로 표시
            if (status === 'planned') return 'planned'
            return 'approved'
          })(),
          approvedBy: r.approved_by || null,
          approvedAt: r.approved_at || null,
          approvalNote: r.approval_note || null,
          rejectedBy: r.rejected_by || null,
          rejectedAt: r.rejected_at || null,
          rejectionNote: r.rejection_note || null,
          storeName: r.store_name || '',
          documentNo: String(r.document_no || '').trim() || null,
          paymentVoucherId,
          paymentVoucherNo: paymentVoucherId ? pmvNoById.get(paymentVoucherId) || null : null,
          ...bankFields,
        }
      })
      .sort((a, b) => (a.dueDate || a.expenseDate).localeCompare(b.dueDate || b.expenseDate))

    // purchase_* = 지출 등록에서 등록한 물류 지급예정만. payable_transactions(입고/PO)는 미수금 관리에서 확인
    const expensePlans = mappedAccrualPlans.filter((r) => !isPurchaseWithdrawalCategory(r.withdrawalCategory))
    const purchasePlans = mappedAccrualPlans.filter((r) => isPurchaseWithdrawalCategory(r.withdrawalCategory))

    const purchaseRemaining = purchasePlans.reduce((s, r) => s + r.remainingAmount, 0)
    const totals = {
      expensePlanned: expensePlans.reduce((s, r) => s + r.plannedAmount, 0),
      expenseRemaining: expensePlans.reduce((s, r) => s + r.remainingAmount, 0),
      logisticsRemaining: purchaseRemaining,
    }

    return NextResponse.json(
      { success: true, expensePlans, purchasePlans, totals, logisticsPlans: [] },
      { headers }
    )
  } catch (e) {
    console.error('getExpensePaymentPlan:', e)
    if (isMissingSaasTenantColumnError(e)) {
      markSaasTenantColumnMissing('expense_accruals')
      markSaasTenantColumnMissing('payable_transactions')
      return NextResponse.json(
        {
          success: true,
          expensePlans: [],
          purchasePlans: [],
          totals: { expensePlanned: 0, expenseRemaining: 0, logisticsRemaining: 0 },
          logisticsPlans: [],
        },
        { headers }
      )
    }
    return NextResponse.json(
      { success: false, message: e instanceof Error ? e.message : '조회 실패' },
      { status: 500, headers }
    )
  }
}
