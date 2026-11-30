import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/verify-auth'
import {
  deletePaymentVoucher,
  getPaymentVoucherDetail,
  paymentVoucherPrintHtml,
  updatePaymentVoucherMeta,
} from '@/lib/payment-voucher-server'
import type { PaymentMethod } from '@/lib/payment-voucher-build'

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
    const authResult = await requireAuth(request, 'any')
    if (authResult.errorResponse) {
      authResult.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
      return authResult.errorResponse
    }
    const { id } = await ctx.params
    const voucherId = Math.floor(Number(id) || 0)
    if (!voucherId) {
      return NextResponse.json({ success: false, message: 'id required' }, { status: 400, headers })
    }
    const detail = await getPaymentVoucherDetail(voucherId)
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
    const status = /ไม่พบ/.test(msg) ? 404 : 500
    return NextResponse.json({ success: false, message: msg }, { status, headers })
  }
}

export async function PATCH(request: NextRequest, ctx: Ctx) {
  const headers = corsHeaders()
  try {
    const authResult = await requireAuth(request, 'any')
    if (authResult.errorResponse) {
      authResult.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
      return authResult.errorResponse
    }
    const { id } = await ctx.params
    const voucherId = Math.floor(Number(id) || 0)
    if (!voucherId) {
      return NextResponse.json({ success: false, message: 'id required' }, { status: 400, headers })
    }
    const body = await request.json()
    const methodRaw = body.paymentMethod ?? body.payment_method
    let paymentMethod: PaymentMethod | undefined
    if (methodRaw != null) {
      const m = String(methodRaw).toLowerCase()
      paymentMethod = m === 'cash' || m === 'cheque' || m === 'transfer' ? m : undefined
    }
    const detail = await updatePaymentVoucherMeta(voucherId, {
      description: body.description != null ? String(body.description) : undefined,
      paymentMethod,
      paymentDate: body.paymentDate || body.payment_date || undefined,
    })
    return NextResponse.json({ success: true, voucher: detail }, { headers })
  } catch (e) {
    console.error('PATCH payment-vouchers/[id]:', e)
    return NextResponse.json(
      { success: false, message: e instanceof Error ? e.message : 'update failed' },
      { status: 500, headers }
    )
  }
}

export async function DELETE(request: NextRequest, ctx: Ctx) {
  const headers = corsHeaders()
  try {
    const authResult = await requireAuth(request, 'any')
    if (authResult.errorResponse) {
      authResult.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
      return authResult.errorResponse
    }
    const { id } = await ctx.params
    const voucherId = Math.floor(Number(id) || 0)
    if (!voucherId) {
      return NextResponse.json({ success: false, message: 'id required' }, { status: 400, headers })
    }
    const result = await deletePaymentVoucher(voucherId)
    return NextResponse.json(
      { success: true, message: 'deleted', voucherNo: result.voucherNo },
      { headers }
    )
  } catch (e) {
    console.error('DELETE payment-vouchers/[id]:', e)
    const msg = e instanceof Error ? e.message : 'delete failed'
    const status = /ไม่พบ/.test(msg) ? 404 : 500
    return NextResponse.json({ success: false, message: msg }, { status, headers })
  }
}
