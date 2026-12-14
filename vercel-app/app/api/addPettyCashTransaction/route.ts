import { NextRequest, NextResponse } from 'next/server'
import { supabaseInsert } from '@/lib/supabase-server'
import { postPettyCashJournal, postPayableSettlementJournal } from '@/lib/accounting-posting'
import { assertAccountSubjectNotHeader } from '@/lib/account-subject-header-guard'
import { syncPettyCashInvoiceEvidence } from '@/lib/petty-cash-invoice-sync'
import { requireAuth } from '@/lib/verify-auth'
import { isAccountingRole, isOfficeRole } from '@/lib/permissions'
import { storesMatchForGradeLookup } from '@/lib/grade-store-key-variants'
import {
  assertSaasTenantWritable,
  isMissingSaasTenantColumnError,
  markSaasTenantColumnMissing,
  resolveSaasTenantScope,
  stampSaasTenantId,
} from '@/lib/saas-tenant-scope'

function isMissingIdentityColumnError(e: unknown): boolean {
  const msg = String(e || '').toLowerCase()
  return msg.includes('user_employee_id') || msg.includes('user_employee_code')
}

function stripIdentityColumns<T extends Record<string, unknown>>(row: T): T {
  const next = { ...row }
  delete next.user_employee_id
  delete next.user_employee_code
  return next
}

export async function POST(request: NextRequest) {
  const headers = new Headers()
  headers.set('Access-Control-Allow-Origin', '*')
  headers.set('Content-Type', 'application/json')

  try {
    const authResult = await requireAuth(request, 'manager')
    if (authResult.errorResponse) {
      authResult.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
      authResult.errorResponse.headers.set('Content-Type', 'application/json')
      return authResult.errorResponse
    }
    const auth = authResult.auth
    const tenantScope = await resolveSaasTenantScope({ auth })
    const tenantError = assertSaasTenantWritable(tenantScope, {
      tableHint: 'petty_cash_transactions',
      label: '패티캐시 거래',
    })
    if (tenantError) {
      return NextResponse.json({ success: false, message: tenantError }, { status: 400, headers })
    }
    const body = await request.json()
    const store = String(body.store || '').trim()
    const transDate = String(body.transDate || body.trans_date || '').slice(0, 10)
    const transType = String(body.transType || body.trans_type || 'expense').toLowerCase()
    const amount = Math.round((Number(body.amount) || 0) * 100) / 100
    const memo = String(body.memo || '').trim()
    const receiptUrl = body.receiptUrl || body.receipt_url ? String(body.receiptUrl || body.receipt_url).trim() : ''
    const accountSubjectId = body.accountSubjectId ?? body.account_subject_id
    const category = String(body.category || '').toLowerCase()
    const vendorCode = String(body.vendorCode || body.vendor_code || '').trim()
    const invoiceReceived = body.invoiceReceived ?? body.invoice_received
    const invoiceNoRaw = body.invoiceNo ?? body.invoice_no
    const invoicePhotoRaw = body.invoicePhotoUrl ?? body.invoice_photo_url ?? body.invoice_photo
    const vatAmountRaw = body.vatAmount ?? body.vat_amount
    const expenseAccrualId = Number(body.expenseAccrualId || body.expense_accrual_id || 0) || null
    const userName = String(auth.name || body.userName || body.user_name || '').trim()
    const userEmployeeId =
      auth.employeeId != null && Number.isFinite(Number(auth.employeeId))
        ? Math.floor(Number(auth.employeeId))
        : null
    const userEmployeeCode = String(auth.employeeCode || '').trim() || null
    const userStore = String(auth.store || '').trim()
    const userRole = String(auth.role || '').toLowerCase()
    const allowedStores =
      (Array.isArray(auth.allowedStores) ? auth.allowedStores : [])
        .map((s) => String(s || '').trim())
        .filter(Boolean)
        .concat(userStore)

    if (!store) {
      return NextResponse.json({ success: false, message: '매장을 선택하세요.' }, { status: 400, headers })
    }
    if (!transDate) {
      return NextResponse.json({ success: false, message: '날짜를 선택하세요.' }, { status: 400, headers })
    }
    if (amount === 0) {
      return NextResponse.json({ success: false, message: '금액을 입력하세요.' }, { status: 400, headers })
    }

    const isScopedRole =
      !isOfficeRole(userRole) && !isAccountingRole(userRole) &&
      (userRole.includes('manager') || userRole.includes('franchisee'))
    if (isScopedRole) {
      const allowed = allowedStores.some((s) => storesMatchForGradeLookup(s, store))
      if (!allowed) {
        return NextResponse.json({ success: false, message: '해당 매장만 등록할 수 있습니다.' }, { status: 403, headers })
      }
    }
    if (transType === 'expense' && category === 'purchase_payment' && vendorCode) {
      const payableTenantError = assertSaasTenantWritable(tenantScope, {
        tableHint: 'payable_transactions',
        label: '미지급 거래',
      })
      if (payableTenantError) {
        return NextResponse.json({ success: false, message: payableTenantError }, { status: 400, headers })
      }
    }

    let amt = amount
    if (transType === 'expense') amt = -Math.abs(amt)

    const row = stampSaasTenantId<Record<string, unknown>>({
      store,
      trans_date: transDate,
      trans_type: transType,
      amount: amt,
      memo,
      user_name: userName,
      user_employee_id: userEmployeeId,
      user_employee_code: userEmployeeCode,
    }, tenantScope, 'petty_cash_transactions')
    if (receiptUrl) row.receipt_url = receiptUrl
    if (vendorCode) row.vendor_code = vendorCode
    if (typeof invoiceReceived === 'boolean') row.invoice_received = invoiceReceived
    if (invoiceNoRaw !== undefined) row.invoice_no = String(invoiceNoRaw || '').trim() || null
    if (invoicePhotoRaw !== undefined) {
      const photo = String(invoicePhotoRaw || '').trim()
      row.invoice_photo_url = photo || null
    }
    if (vatAmountRaw !== undefined) {
      const v = Math.max(0, Math.abs(Number(vatAmountRaw) || 0))
      row.vat_amount = v > 0 ? v : null
    }
    if (accountSubjectId != null) {
      const asid = Number(accountSubjectId)
      if (!isNaN(asid)) {
        const hdr = await assertAccountSubjectNotHeader(asid)
        if (!hdr.ok) {
          return NextResponse.json({ success: false, message: hdr.message }, { status: hdr.status, headers })
        }
        row.account_subject_id = asid
      }
    }
    let inserted: { id?: number }[] = []
    try {
      inserted = (await supabaseInsert('petty_cash_transactions', row)) as { id?: number }[]
    } catch (e) {
      if (!isMissingIdentityColumnError(e)) throw e
      inserted = (await supabaseInsert('petty_cash_transactions', stripIdentityColumns(row))) as { id?: number }[]
    }
    const pettyCashId = Array.isArray(inserted) && inserted[0] ? inserted[0].id : undefined

    const skipPurchaseVat = category === 'purchase_payment' || category === 'purchase_advance'
    if (pettyCashId && transType === 'expense' && !skipPurchaseVat) {
      try {
        await syncPettyCashInvoiceEvidence(Number(pettyCashId), { skipPurchasePayment: skipPurchaseVat })
      } catch (vatErr) {
        console.error('addPettyCashTransaction vat ledger:', vatErr)
      }
    }

    if (transType === 'expense' && category === 'purchase_payment' && vendorCode) {
      await supabaseInsert('payable_transactions', stampSaasTenantId({
        vendor_code: vendorCode,
        amount: -Math.abs(amount),
        ref_type: 'Payment',
        ref_id: null,
        trans_date: transDate.slice(0, 10),
        memo: memo ? `패티 지급: ${memo.slice(0, 200)}` : '패티 지급',
        petty_cash_transaction_id: pettyCashId || null,
        expense_accrual_id: expenseAccrualId,
      }, tenantScope, 'payable_transactions'))
      try {
        await postPayableSettlementJournal({
          sourceType: 'petty_cash',
          sourceId: pettyCashId,
          accountingDate: transDate.slice(0, 10),
          amountAbs: Math.abs(amount),
          memo: memo || '패티 지급',
          storeName: store,
          postedBy: userName || undefined,
        })
      } catch (postingErr) {
        console.error('addPettyCashTransaction payable posting:', postingErr)
      }
    } else {
      try {
        await postPettyCashJournal({
          pettyCashId,
          transDate: transDate.slice(0, 10),
          transType,
          amountAbs: Math.abs(amount),
          vatAmount: Math.max(0, Math.abs(Number(vatAmountRaw) || 0)),
          memo,
          storeName: store,
          postedBy: userName || undefined,
          accountSubjectId:
            accountSubjectId != null && !isNaN(Number(accountSubjectId)) ? Number(accountSubjectId) : null,
        })
      } catch (postingErr) {
        console.error('addPettyCashTransaction posting:', postingErr)
      }
    }

    return NextResponse.json({ success: true, message: '등록되었습니다.' }, { headers })
  } catch (e) {
    console.error('addPettyCashTransaction:', e)
    if (isMissingSaasTenantColumnError(e)) {
      markSaasTenantColumnMissing('petty_cash_transactions')
      markSaasTenantColumnMissing('payable_transactions')
      return NextResponse.json(
        { success: false, message: '회계 tenant_id 스키마가 없습니다. Omni DB 마이그레이션 SQL을 실행해 주세요.' },
        { status: 400, headers }
      )
    }
    return NextResponse.json(
      { success: false, message: '오류: ' + (e instanceof Error ? e.message : String(e)) },
      { status: 500, headers }
    )
  }
}
