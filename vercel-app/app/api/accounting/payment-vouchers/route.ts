import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/verify-auth'
import {
  canAccessPaymentVouchers,
  createPaymentVouchersFromAccruals,
  listPaymentVouchers,
  paymentVoucherCallerSeesAllStores,
} from '@/lib/payment-voucher-server'
import type { PaymentMethod, PaymentVoucherGroupMode } from '@/lib/payment-voucher-build'

function corsHeaders() {
  const headers = new Headers()
  headers.set('Access-Control-Allow-Origin', '*')
  headers.set('Content-Type', 'application/json')
  return headers
}

export async function OPTIONS() {
  const headers = corsHeaders()
  headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  return new NextResponse(null, { status: 204, headers })
}

export async function GET(request: NextRequest) {
  const headers = corsHeaders()
  try {
    const authResult = await requireAuth(request, 'manager')
    if (authResult.errorResponse) {
      authResult.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
      return authResult.errorResponse
    }
    const auth = authResult.auth
    const role = String(auth.role || '')
    if (!canAccessPaymentVouchers(role)) {
      return NextResponse.json({ success: true, list: [] }, { headers })
    }
    const sp = request.nextUrl.searchParams
    let storeName = sp.get('storeName') || undefined
    if (!paymentVoucherCallerSeesAllStores(role)) {
      // 매장 계정은 본인 매장만 — 쿼리로 타매장 조회 불가
      storeName = String(auth.store || '').trim() || undefined
    }
    const list = await listPaymentVouchers({
      startStr: sp.get('startStr') || undefined,
      endStr: sp.get('endStr') || undefined,
      payee: sp.get('payee') || undefined,
      storeName,
      voucherNo: sp.get('voucherNo') || undefined,
      sourceDocumentNo: sp.get('sourceDocumentNo') || undefined,
      limit: Number(sp.get('limit') || 200),
    })
    return NextResponse.json({ success: true, list }, { headers })
  } catch (e) {
    console.error('GET payment-vouchers:', e)
    return NextResponse.json(
      { success: false, message: e instanceof Error ? e.message : 'list failed' },
      { status: 500, headers }
    )
  }
}

export async function POST(request: NextRequest) {
  const headers = corsHeaders()
  try {
    const authResult = await requireAuth(request, 'manager')
    if (authResult.errorResponse) {
      authResult.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
      return authResult.errorResponse
    }
    const auth = authResult.auth
    if (!canAccessPaymentVouchers(String(auth.role || ''))) {
      return NextResponse.json({ success: false, message: 'forbidden' }, { status: 403, headers })
    }
    const body = await request.json()
    const idsRaw = body.expenseAccrualIds ?? body.expense_accrual_ids ?? []
    const expenseAccrualIds = (Array.isArray(idsRaw) ? idsRaw : [idsRaw])
      .map((x) => Math.floor(Number(x) || 0))
      .filter((n) => n > 0)
    if (expenseAccrualIds.length === 0) {
      return NextResponse.json(
        { success: false, message: 'expenseAccrualIds required' },
        { status: 400, headers }
      )
    }
    const paymentDate = String(body.paymentDate || body.payment_date || '').slice(0, 10)
    const methodRaw = String(body.paymentMethod || body.payment_method || 'transfer').toLowerCase()
    const paymentMethod: PaymentMethod =
      methodRaw === 'cash' || methodRaw === 'cheque' ? methodRaw : 'transfer'

    const bankAccountIdRaw = body.bankAccountId ?? body.bank_account_id
    const bankAccountId =
      bankAccountIdRaw != null && String(bankAccountIdRaw).trim() !== ''
        ? Math.floor(Number(bankAccountIdRaw) || 0)
        : null

    const modeRaw = String(body.groupMode || body.group_mode || '').trim().toLowerCase()
    let groupMode: PaymentVoucherGroupMode | undefined
    if (modeRaw === 'combine_all' || modeRaw === 'by_payee' || modeRaw === 'separate') {
      groupMode = modeRaw
    }

    const vouchers = await createPaymentVouchersFromAccruals({
      expenseAccrualIds,
      paymentDate,
      paymentMethod,
      forceSeparatePerItem: body.forceSeparatePerItem === true || body.force_separate_per_item === true,
      groupMode,
      description: body.description != null ? String(body.description) : undefined,
      companyName: String(body.companyName || body.company_name || '').trim(),
      createdBy: String(auth.name || body.userName || '').trim() || undefined,
      bankAccountId: bankAccountId && bankAccountId > 0 ? bankAccountId : null,
      callerRole: String(auth.role || ''),
      callerStore: String(auth.store || '').trim() || null,
    })
    return NextResponse.json({ success: true, vouchers }, { headers })
  } catch (e) {
    console.error('POST payment-vouchers:', e)
    const msg = e instanceof Error ? e.message : 'create failed'
    const status = /สร้างแล้ว|ALREADY|ไม่พบ|must be|Dr\/Cr|กรุณา|ไม่สามารถ|สถานะ|ยอด 0|หลายสาขา|สิทธิ์/i.test(
      msg
    )
      ? 400
      : 500
    return NextResponse.json({ success: false, message: msg }, { status, headers })
  }
}
