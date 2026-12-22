import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/verify-auth'
import { authCanAccessPosStoreWrite } from '@/lib/pos-store-access-server'
import {
  supabaseInsert,
  supabaseSelectFilter,
  supabaseUpdateByFilter,
  supabaseUpdateByFilterReturning,
} from '@/lib/supabase-server'

export const dynamic = 'force-dynamic'

/**
 * 더치페이 손님별 즉시 결제 기록 (`pos_order_split_payments`).
 * GET   ?storeCode=&orderId=  → 아직 주문에 합산되지 않은(settled) 단계 목록
 * POST  손님 1명분 승인 기록
 * PATCH { action: 'finalize' | 'abandon', sessionId }
 */

const TABLE = 'pos_order_split_payments'

function withCorsHeaders(res: NextResponse): NextResponse {
  res.headers.set('Access-Control-Allow-Origin', '*')
  res.headers.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS')
  res.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  return res
}

function json(body: Record<string, unknown>, status = 200): NextResponse {
  return withCorsHeaders(NextResponse.json(body, { status }))
}

function money(v: unknown): number {
  const n = Number(v)
  return Number.isFinite(n) ? Math.round(Math.max(0, n) * 100) / 100 : 0
}

function text(v: unknown, max: number): string {
  return String(v ?? '').trim().slice(0, max)
}

function jsonOrNull(v: unknown): unknown {
  return v && typeof v === 'object' ? v : null
}

function isMissingTableError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e)
  return msg.includes('PGRST205') || msg.includes('42P01') || msg.includes('Could not find the table')
}

export async function OPTIONS() {
  return withCorsHeaders(new NextResponse(null, { status: 204 }))
}

export async function GET(req: NextRequest) {
  const authResult = await requireAuth(req, 'any')
  if (authResult.errorResponse) return withCorsHeaders(authResult.errorResponse)
  const storeCode = text(req.nextUrl.searchParams.get('storeCode'), 120)
  const orderId = Math.floor(Number(req.nextUrl.searchParams.get('orderId') || 0))
  if (!storeCode || !(orderId > 0)) {
    return json({ success: false, message: 'storeCode and orderId are required' }, 400)
  }
  if (!(await authCanAccessPosStoreWrite(authResult.auth, storeCode))) {
    return json({ success: false, message: 'forbidden' }, 403)
  }
  try {
    const rows = await supabaseSelectFilter(
      TABLE,
      `store_code=eq.${encodeURIComponent(storeCode)}&order_id=eq.${orderId}&status=eq.settled`,
      { order: 'created_at.asc', limit: 200 }
    )
    return json({ success: true, rows: Array.isArray(rows) ? rows : [] })
  } catch (e) {
    if (isMissingTableError(e)) return json({ success: true, rows: [], tableMissing: true })
    console.error('pos/split-payments GET:', e)
    return json({ success: false, message: e instanceof Error ? e.message : String(e) }, 500)
  }
}

export async function POST(req: NextRequest) {
  const authResult = await requireAuth(req, 'any')
  if (authResult.errorResponse) return withCorsHeaders(authResult.errorResponse)
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const storeCode = text(body.storeCode, 120)
  const sessionId = text(body.sessionId, 60)
  const personIndex = Math.floor(Number(body.personIndex))
  const personCount = Math.floor(Number(body.personCount))
  const splitMode = body.splitMode === 'menu' ? 'menu' : 'amount'
  if (!storeCode || !sessionId || !(personIndex >= 0) || !(personCount >= 1)) {
    return json({ success: false, message: 'storeCode, sessionId, personIndex, personCount are required' }, 400)
  }
  if (!(await authCanAccessPosStoreWrite(authResult.auth, storeCode))) {
    return json({ success: false, message: 'forbidden' }, 403)
  }
  const orderId = Math.floor(Number(body.orderId || 0))
  const row: Record<string, unknown> = {
    store_code: storeCode,
    order_id: orderId > 0 ? orderId : null,
    order_label: text(body.orderLabel, 120) || null,
    session_id: sessionId,
    person_index: personIndex,
    person_count: personCount,
    split_mode: splitMode,
    amount: money(body.amount),
    payment_cash: money(body.paymentCash),
    payment_card: money(body.paymentCard),
    payment_qr: money(body.paymentQr),
    payment_other: money(body.paymentOther),
    payment_snapshot: jsonOrNull(body.paymentSnapshot),
    linkpos_payment: jsonOrNull(body.linkposPayment),
    kbank_partner_txn_id: text(body.kbankPartnerTxnId, 40) || null,
    kbank_txn_no: text(body.kbankTxnNo, 40) || null,
    split_state: jsonOrNull(body.splitState),
    status: 'settled',
    created_by: text(authResult.auth.name, 120) || null,
  }
  try {
    const inserted = (await supabaseInsert(TABLE, row)) as Array<{ id?: number }>
    return json({ success: true, id: Number(inserted?.[0]?.id) || null })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (msg.includes('23505')) {
      const { created_by: _createdBy, ...patch } = row
      const updated = (await supabaseUpdateByFilterReturning(
        TABLE,
        `session_id=eq.${encodeURIComponent(sessionId)}&person_index=eq.${personIndex}&status=neq.abandoned`,
        patch
      ).catch(() => [])) as Array<{ id?: number }>
      return json({ success: true, id: Number(updated?.[0]?.id) || null, replaced: true })
    }
    if (isMissingTableError(e)) {
      return json({ success: false, message: 'pos_order_split_payments table missing', tableMissing: true }, 503)
    }
    console.error('pos/split-payments POST:', e)
    return json({ success: false, message: msg }, 500)
  }
}

export async function PATCH(req: NextRequest) {
  const authResult = await requireAuth(req, 'any')
  if (authResult.errorResponse) return withCorsHeaders(authResult.errorResponse)
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const storeCode = text(body.storeCode, 120)
  const sessionId = text(body.sessionId, 60)
  const action = body.action === 'abandon' ? 'abandon' : body.action === 'finalize' ? 'finalize' : ''
  if (!storeCode || !sessionId || !action) {
    return json({ success: false, message: 'storeCode, sessionId, action are required' }, 400)
  }
  if (!(await authCanAccessPosStoreWrite(authResult.auth, storeCode))) {
    return json({ success: false, message: 'forbidden' }, 403)
  }
  const finalOrderId = Math.floor(Number(body.orderId || 0))
  const patch: Record<string, unknown> =
    action === 'finalize'
      ? {
          status: 'finalized',
          finalized_at: new Date().toISOString(),
          ...(finalOrderId > 0 ? { final_order_id: finalOrderId } : {}),
        }
      : { status: 'abandoned', finalized_at: new Date().toISOString() }
  try {
    await supabaseUpdateByFilter(
      TABLE,
      `store_code=eq.${encodeURIComponent(storeCode)}&session_id=eq.${encodeURIComponent(sessionId)}&status=eq.settled`,
      patch
    )
    return json({ success: true })
  } catch (e) {
    if (isMissingTableError(e)) return json({ success: true, tableMissing: true })
    console.error('pos/split-payments PATCH:', e)
    return json({ success: false, message: e instanceof Error ? e.message : String(e) }, 500)
  }
}
