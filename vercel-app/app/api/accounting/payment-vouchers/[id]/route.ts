import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/verify-auth'
import {
  assertCallerCanAccessPaymentVoucherStore,
  canAccessPaymentVouchers,
  deletePaymentVoucher,
  getPaymentVoucherDetail,
  paymentVoucherPrintHtml,
  updatePaymentVoucherMeta,
} from '@/lib/payment-voucher-server'

function corsHeaders() {
  const headers = new Headers()
  headers.set('Access-Control-Allow-Origin', '*')
  headers.set('Content-Type', 'application/json')
  return headers
}

type Ctx = { params: Promise<{ id: string }> }

export async function OPTIONS() {
  const headers = corsHeaders()
  headers.set('Access-Control-Allow-Methods', 'GET, PATCH, DELETE, OPTIONS')
  headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  return new NextResponse(null, { status: 204, headers })
}

export async function GET(request: NextRequest, ctx: Ctx) {
  const headers = corsHeaders()
  try {
    const authResult = await requireAuth(request, 'manager')
    if (authResult.errorResponse) {
      authResult.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
      return authResult.errorResponse
    }
    if (!canAccessPaymentVouchers(String(authResult.auth.role || ''))) {
      return NextResponse.json({ success: false, message: 'forbidden' }, { status: 403, headers })
    }
    const { id } = await ctx.params
    const voucherId = Math.floor(Number(id) || 0)
    if (!voucherId) {
      return NextResponse.json({ success: false, message: 'id required' }, { status: 400, headers })
    }
    const detail = await getPaymentVoucherDetail(voucherId)
    assertCallerCanAccessPaymentVoucherStore(
      detail.store_name,
      authResult.auth.store,
      String(authResult.auth.role || '')
    )
    const format = String(request.nextUrl.searchParams.get('format') || '').toLowerCase()
    if (format === 'html') {
      const html = paymentVoucherPrintHtml(detail)
      return new NextResponse(html, {
        status: 200,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Content-Type': 'text/html; charset=utf-8',
        },
      })
    }
    return NextResponse.json({ success: true, voucher: detail }, { headers })
  } catch (e) {
    console.error('GET payment-vouchers/[id]:', e)
    const msg = e instanceof Error ? e.message : 'get failed'
    const status = /ไม่พบ/.test(msg) ? 404 : /สิทธิ์/.test(msg) ? 403 : 500
    return NextResponse.json({ success: false, message: msg }, { status, headers })
  }
}

export async function PATCH(request: NextRequest, ctx: Ctx) {
  const headers = corsHeaders()
  try {
    const authResult = await requireAuth(request, 'manager')
    if (authResult.errorResponse) {
      authResult.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
      return authResult.errorResponse
    }
    if (!canAccessPaymentVouchers(String(authResult.auth.role || ''))) {
      return NextResponse.json({ success: false, message: 'forbidden' }, { status: 403, headers })
    }
    const { id } = await ctx.params
    const voucherId = Math.floor(Number(id) || 0)
    if (!voucherId) {
      return NextResponse.json({ success: false, message: 'id required' }, { status: 400, headers })
    }
    const existing = await getPaymentVoucherDetail(voucherId)
    assertCallerCanAccessPaymentVoucherStore(
      existing.store_name,
      authResult.auth.store,
      String(authResult.auth.role || '')
    )
    const body = await request.json()
    if (body.paymentMethod != null || body.payment_method != null) {
      return NextResponse.json(
        {
          success: false,
          message:
            'ไม่สามารถเปลี่ยนช่องทางชำระเงินหลังสร้างได้ครับ (กระทบ Dr/Cr) กรุณาลบแล้วสร้างใหม่',
        },
        { status: 400, headers }
      )
    }
    const detail = await updatePaymentVoucherMeta(voucherId, {
      description: body.description != null ? String(body.description) : undefined,
      paymentDate: body.paymentDate || body.payment_date || undefined,
    })
    return NextResponse.json({ success: true, voucher: detail }, { headers })
  } catch (e) {
    console.error('PATCH payment-vouchers/[id]:', e)
    const msg = e instanceof Error ? e.message : 'update failed'
    const status = /สิทธิ์/.test(msg) ? 403 : /ไม่สามารถ|ไม่พบ/.test(msg) ? 400 : 500
    return NextResponse.json({ success: false, message: msg }, { status, headers })
  }
}

export async function DELETE(request: NextRequest, ctx: Ctx) {
  const headers = corsHeaders()
  try {
    const authResult = await requireAuth(request, 'manager')
    if (authResult.errorResponse) {
      authResult.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
      return authResult.errorResponse
    }
    if (!canAccessPaymentVouchers(String(authResult.auth.role || ''))) {
      return NextResponse.json({ success: false, message: 'forbidden' }, { status: 403, headers })
    }
    const { id } = await ctx.params
    const voucherId = Math.floor(Number(id) || 0)
    if (!voucherId) {
      return NextResponse.json({ success: false, message: 'id required' }, { status: 400, headers })
    }
    const existing = await getPaymentVoucherDetail(voucherId)
    assertCallerCanAccessPaymentVoucherStore(
      existing.store_name,
      authResult.auth.store,
      String(authResult.auth.role || '')
    )
    const result = await deletePaymentVoucher(voucherId)
    return NextResponse.json(
      { success: true, message: 'deleted', voucherNo: result.voucherNo },
      { headers }
    )
  } catch (e) {
    console.error('DELETE payment-vouchers/[id]:', e)
    const msg = e instanceof Error ? e.message : 'delete failed'
    const status = /ไม่พบ/.test(msg) ? 404 : /สิทธิ์/.test(msg) ? 403 : 500
    return NextResponse.json({ success: false, message: msg }, { status, headers })
  }
}
