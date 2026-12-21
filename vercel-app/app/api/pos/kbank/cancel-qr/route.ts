import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/verify-auth'
import { cancelKbankQr } from '@/lib/payments/kbank-client'
import { supabaseInsert } from '@/lib/supabase-server'
import type { KbankCancelQrRequest } from '@/lib/payments/kbank-types'
import { integrationScopeFromAuth } from '@/lib/integration-scope-from-auth'
import { resolveKbankRuntime } from '@/lib/tenant-integration-resolve'
import { findKbankQrLinkedOrder } from '@/lib/payments/kbank-qr-order-link-server'
import { authCanAccessPosStoreWrite } from '@/lib/pos-store-access-server'

export const dynamic = 'force-dynamic'

const KBANK_PARTNER_TXN_UID_MAX_LEN = 32

function withCorsHeaders(res: NextResponse): NextResponse {
  res.headers.set('Access-Control-Allow-Origin', '*')
  res.headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  return res
}

function buildCancelPartnerTxnUid(seed?: string): string {
  const s = String(seed || '').trim()
  if (s) return s.slice(0, KBANK_PARTNER_TXN_UID_MAX_LEN)
  const rand = Math.random().toString(36).slice(2, 8)
  return `CCH${Date.now()}${rand}`.slice(0, KBANK_PARTNER_TXN_UID_MAX_LEN)
}

export async function OPTIONS() {
  return withCorsHeaders(new NextResponse(null, { status: 204 }))
}

export async function POST(req: NextRequest) {
  const authResult = await requireAuth(req, 'any')
  if (authResult.errorResponse) return withCorsHeaders(authResult.errorResponse)

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const orderId = Number(body.orderId || 0)
    const storeCode = String(body.storeCode || '').trim()
    if (storeCode && !(await authCanAccessPosStoreWrite(authResult.auth, storeCode))) {
      return withCorsHeaders(
        NextResponse.json(
          {
            success: false,
            statusCode: 'KBANK_CANCEL_STORE_DENIED',
            message: 'You cannot cancel a QR for this store.',
          },
          { status: 403 }
        )
      )
    }
    const rawPayload =
      body.payload && typeof body.payload === 'object'
        ? (body.payload as Record<string, unknown>)
        : undefined
    const scope = integrationScopeFromAuth(authResult.auth, storeCode)
    const kbankRuntime = await resolveKbankRuntime(scope)
    const terminalId = String(
      body.terminalId || rawPayload?.terminalId || kbankRuntime.terminalId || process.env.KBANK_TERMINAL_ID || ''
    ).trim()
    const origPartnerTxnUid = String(
      body.origPartnerTxnUid ||
        body.originalTransactionId ||
        rawPayload?.origPartnerTxnUid ||
        ''
    ).trim()
    const cancelPartnerTxnUid = buildCancelPartnerTxnUid(
      String(body.partnerTxnUid || rawPayload?.partnerTxnUid || '').trim()
    )

    if (!origPartnerTxnUid) {
      return withCorsHeaders(
        NextResponse.json(
          {
            success: false,
            message:
              'origPartnerTxnUid is required for Cancel QR (original Generate partnerTxnUid).',
          },
          { status: 400 }
        )
      )
    }

    const payload: KbankCancelQrRequest = {
      orderId: orderId > 0 ? orderId : undefined,
      storeCode: storeCode || undefined,
      origPartnerTxnUid,
      originalTransactionId: origPartnerTxnUid,
      terminalId: terminalId || undefined,
      payload: {
        ...(rawPayload || {}),
        partnerTxnUid: cancelPartnerTxnUid,
        origPartnerTxnUid,
        ...(terminalId ? { terminalId } : {}),
      },
    }

    // Same store Merchant ID as Generate (pos_printer_settings / store defaults) — not env-only.
    const result = await cancelKbankQr(payload, { runtime: kbankRuntime })
    // order_id stays as sent: an approved CANCEL row bound to a bill would read as a paid attempt.
    const linkedOrder = orderId > 0 ? null : await findKbankQrLinkedOrder(origPartnerTxnUid)

    try {
      await supabaseInsert('pos_payment_attempts', {
        order_id: orderId > 0 ? orderId : null,
        local_tx_id: `${String(result.requestId || cancelPartnerTxnUid).slice(0, 34)}:CNL`,
        provider: 'kbank_qr_api',
        mode: 'openapi',
        tx_code: 'CANCEL',
        bank_id: 'KBANK',
        request_amount: 0,
        approved_amount: 0,
        response_code: result.statusCode || null,
        response_text: result.statusMessage || null,
        request_raw: JSON.stringify({
          origPartnerTxnUid,
          storeCode: storeCode || linkedOrder?.storeCode || null,
          linkedOrderId: orderId > 0 ? orderId : linkedOrder?.orderId || null,
          linkedOrderNo: linkedOrder?.orderNo || null,
          actor: authResult.auth.name || null,
          actorRole: authResult.auth.role || null,
        }),
        response_raw: JSON.stringify(result.response || {}),
        ...(terminalId ? { terminal_id: terminalId } : {}),
        status: result.ok ? 'approved' : 'failed',
        error_reason: result.ok ? null : result.statusMessage || 'cancel_qr_failed',
        created_at: new Date().toISOString(),
      })
    } catch (e) {
      console.error('pos/kbank/cancel-qr attempt insert:', e)
    }

    return withCorsHeaders(
      NextResponse.json(
        {
          success: result.ok,
          message: result.ok ? undefined : result.statusMessage || 'cancel_qr_failed',
          partnerTransactionId: cancelPartnerTxnUid,
          origPartnerTxnUid,
          orderId: orderId > 0 ? orderId : null,
          storeCode: storeCode || null,
          merchantIdUsed: kbankRuntime.merchantId || null,
          statusCode: result.statusCode || null,
          statusMessage: result.statusMessage || null,
          data: result.response,
        },
        { status: result.ok ? 200 : 422 }
      )
    )
  } catch (e) {
    console.error('pos/kbank/cancel-qr:', e)
    return withCorsHeaders(
      NextResponse.json(
        { success: false, message: e instanceof Error ? e.message : 'kbank_cancel_qr_error' },
        { status: 500 }
      )
    )
  }
}
