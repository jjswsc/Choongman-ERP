import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/verify-auth'
import {
  assertCallerCanAccessPaymentVoucherStore,
  canAccessPaymentVouchers,
  getPaymentVoucherDetail,
} from '@/lib/payment-voucher-server'
import { buildPaymentVoucherPdfPack } from '@/lib/payment-voucher-pdf'

type Ctx = { params: Promise<{ id: string }> }

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  })
}

export async function GET(request: NextRequest, ctx: Ctx) {
  try {
    const authResult = await requireAuth(request, 'manager')
    if (authResult.errorResponse) {
      authResult.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
      return authResult.errorResponse
    }
    if (!canAccessPaymentVouchers(String(authResult.auth.role || ''))) {
      return NextResponse.json({ success: false, message: 'forbidden' }, { status: 403 })
    }
    const { id } = await ctx.params
    const voucherId = Math.floor(Number(id) || 0)
    if (!voucherId) {
      return NextResponse.json({ success: false, message: 'id required' }, { status: 400 })
    }
    const detail = await getPaymentVoucherDetail(voucherId)
    assertCallerCanAccessPaymentVoucherStore(
      detail.store_name,
      authResult.auth.store,
      String(authResult.auth.role || '')
    )
    const pack = await buildPaymentVoucherPdfPack(detail)
    return new NextResponse(Buffer.from(pack.bytes), {
      status: 200,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${pack.filename}"`,
        'X-PMV-Warnings': pack.warnings.slice(0, 5).join('|'),
      },
    })
  } catch (e) {
    console.error('GET payment-vouchers/[id]/pdf:', e)
    const msg = e instanceof Error ? e.message : 'pdf failed'
    const status = /สิทธิ์/.test(msg) ? 403 : 500
    return NextResponse.json(
      { success: false, message: msg },
      { status, headers: { 'Access-Control-Allow-Origin': '*' } }
    )
  }
}
