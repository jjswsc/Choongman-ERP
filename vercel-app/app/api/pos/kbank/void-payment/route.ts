import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/verify-auth'
import { voidKbankPayment } from '@/lib/payments/kbank-client'
import { supabaseInsert } from '@/lib/supabase-server'
import type { KbankVoidPaymentRequest } from '@/lib/payments/kbank-types'
import {
  kbankVoidAttemptAmounts,
  omitKbankVoidLogAmountFields,
  resolveKbankVoidTxnNoForRequest,
} from '@/lib/payments/kbank-api-reference'
import { integrationScopeFromAuth } from '@/lib/integration-scope-from-auth'
import { resolveKbankRuntime } from '@/lib/tenant-integration-resolve'
import { loadKbankVoidOrderContext } from '@/lib/payments/kbank-void-for-order-server'
import { findKbankQrLinkedOrder, type KbankQrLinkedOrder } from '@/lib/payments/kbank-qr-order-link-server'
import { authCanAccessPosStoreWrite } from '@/lib/pos-store-access-server'
import { canVoidKbankQrPayment } from '@/lib/permissions'
import { writePosOrderAuditTrail } from '@/lib/pos-order-audit'

export const dynamic = 'force-dynamic'

const KBANK_PARTNER_TXN_UID_MAX_LEN = 32

function withCorsHeaders(res: NextResponse): NextResponse {
  res.headers.set('Access-Control-Allow-Origin', '*')
  res.headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  return res
}

function buildVoidPartnerTxnUid(seed?: string): string {
  const s = String(seed || '').trim()
  if (s) return s.slice(0, KBANK_PARTNER_TXN_UID_MAX_LEN)
  const rand = Math.random().toString(36).slice(2, 8)
  return `VOD${Date.now()}${rand}`.slice(0, KBANK_PARTNER_TXN_UID_MAX_LEN)
}

export async function OPTIONS() {
  return withCorsHeaders(new NextResponse(null, { status: 204 }))
}

export async function POST(req: NextRequest) {
  const authResult = await requireAuth(req, 'any')
  if (authResult.errorResponse) return withCorsHeaders(authResult.errorResponse)
  // Unbound QR-panel Void (no bill picked). Staff refunds go through the bill-bound void-for-order route;
  // this stays manager-only so POS tabs still running the old panel button cannot refund from it.
  if (!canVoidKbankQrPayment(String(authResult.auth.role || ''))) {
    return withCorsHeaders(
      NextResponse.json(
        {
          success: false,
          statusCode: 'KBANK_VOID_NEED_MANAGER',
          message: 'Manager permission is required to void KBank payments.',
        },
        { status: 403 }
      )
    )
  }

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const orderId = Number(body.orderId || 0)
    let storeCode = String(body.storeCode || '').trim()
    if (storeCode && !(await authCanAccessPosStoreWrite(authResult.auth, storeCode))) {
      return withCorsHeaders(
        NextResponse.json(
          {
            success: false,
            statusCode: 'KBANK_VOID_STORE_DENIED',
            message: 'You cannot void a payment for this store.',
          },
          { status: 403 }
        )
      )
    }
    const rawPayload =
      body.payload && typeof body.payload === 'object'
        ? omitKbankVoidLogAmountFields(body.payload as Record<string, unknown>)
        : undefined
    let origPartnerTxnUid = String(
      body.origPartnerTxnUid ||
        body.originalTransactionId ||
        rawPayload?.origPartnerTxnUid ||
        ''
    ).trim()
    let txnNo = String(body.txnNo || rawPayload?.txnNo || '').trim()
    let qrTypeHint = String(body.qrType || rawPayload?.qrType || '').trim()
    if (orderId > 0) {
      const bound = await loadKbankVoidOrderContext(orderId, authResult.auth)
      if (!bound.ok) {
        return withCorsHeaders(
          NextResponse.json(
            { success: false, statusCode: bound.code, message: bound.message },
            { status: bound.httpStatus }
          )
        )
      }
      storeCode = bound.ctx.storeCode
      const el = bound.ctx.eligibility
      if (origPartnerTxnUid && el.partnerTxnUid && origPartnerTxnUid !== el.partnerTxnUid) {
        return withCorsHeaders(
          NextResponse.json(
            {
              success: false,
              statusCode: 'KBANK_VOID_TXN_MISMATCH',
              message: 'origPartnerTxnUid does not belong to this bill.',
            },
            { status: 409 }
          )
        )
      }
      origPartnerTxnUid = el.partnerTxnUid || origPartnerTxnUid
      qrTypeHint = el.qrType || qrTypeHint
      const boundTxnNo = resolveKbankVoidTxnNoForRequest(el.txnNo, { qrType: qrTypeHint }) || ''
      const clientTxnNo = resolveKbankVoidTxnNoForRequest(txnNo, { qrType: qrTypeHint }) || ''
      if (clientTxnNo && boundTxnNo && clientTxnNo !== boundTxnNo) {
        return withCorsHeaders(
          NextResponse.json(
            {
              success: false,
              statusCode: 'KBANK_VOID_TXN_MISMATCH',
              message: 'txnNo does not belong to this bill.',
            },
            { status: 409 }
          )
        )
      }
      txnNo = boundTxnNo || clientTxnNo
    }
    let linkedOrder: KbankQrLinkedOrder | null = null
    if (orderId <= 0 && origPartnerTxnUid) {
      linkedOrder = await findKbankQrLinkedOrder(origPartnerTxnUid)
      if (
        linkedOrder?.storeCode &&
        linkedOrder.storeCode !== storeCode &&
        !(await authCanAccessPosStoreWrite(authResult.auth, linkedOrder.storeCode))
      ) {
        return withCorsHeaders(
          NextResponse.json(
            {
              success: false,
              statusCode: 'KBANK_VOID_STORE_DENIED',
              message: 'You cannot void a payment for this store.',
            },
            { status: 403 }
          )
        )
      }
    }
    const logOrderId = orderId > 0 ? orderId : linkedOrder?.orderId || 0
    const scope = integrationScopeFromAuth(authResult.auth, storeCode)
    const kbankRuntime = await resolveKbankRuntime(scope)
    const terminalId = String(
      body.terminalId || rawPayload?.terminalId || kbankRuntime.terminalId || process.env.KBANK_TERMINAL_ID || ''
    ).trim()
    const voidPartnerTxnUid = buildVoidPartnerTxnUid(
      String(body.partnerTxnUid || rawPayload?.partnerTxnUid || '').trim()
    )
    const resolvedTxnNo = resolveKbankVoidTxnNoForRequest(txnNo, { qrType: qrTypeHint }) || ''

    if (!origPartnerTxnUid) {
      return withCorsHeaders(
        NextResponse.json(
          {
            success: false,
            message:
              'origPartnerTxnUid is required for Void Payment (original Generate partnerTxnUid).',
          },
          { status: 400 }
        )
      )
    }
    if (!resolvedTxnNo) {
      return withCorsHeaders(
        NextResponse.json(
          {
            success: false,
            statusCode: 'KBANK_TXN_NO_REQUIRED',
            message:
              'txnNo is required for Void Payment (numeric payment txnNo from callback/inquiry, not APIC* from Generate QR).',
          },
          { status: 400 }
        )
      )
    }

    const payload: KbankVoidPaymentRequest = {
      orderId: orderId > 0 ? orderId : undefined,
      storeCode: storeCode || undefined,
      origPartnerTxnUid,
      originalTransactionId: origPartnerTxnUid,
      terminalId: terminalId || undefined,
      txnNo: resolvedTxnNo,
      payload: {
        ...(rawPayload || {}),
        partnerTxnUid: voidPartnerTxnUid,
        origPartnerTxnUid,
        txnNo: resolvedTxnNo,
        ...(qrTypeHint ? { qrType: qrTypeHint } : {}),
        ...(terminalId ? { terminalId } : {}),
      },
    }

    const result = await voidKbankPayment(payload, { runtime: kbankRuntime })
    const responseData =
      result.response && typeof result.response === 'object'
        ? (result.response as Record<string, unknown>)
        : {}
    const responseTxnNo = String(responseData.txnNo || resolvedTxnNo || '').trim()
    const voidLogAmounts = kbankVoidAttemptAmounts(body.amount, result.ok)

    const voidSource = orderId > 0 ? 'order' : 'qr_panel'
    try {
      await supabaseInsert('pos_payment_attempts', {
        order_id: logOrderId > 0 ? logOrderId : null,
        local_tx_id: `${String(result.requestId || voidPartnerTxnUid).slice(0, 33)}:VOID`,
        provider: 'kbank_qr_api',
        mode: 'openapi',
        tx_code: 'VOID',
        bank_id: 'KBANK',
        request_amount: voidLogAmounts.request_amount,
        approved_amount: voidLogAmounts.approved_amount,
        response_code: result.statusCode || null,
        response_text: result.statusMessage || null,
        request_raw: JSON.stringify({
          origPartnerTxnUid,
          txnNo: resolvedTxnNo,
          storeCode: storeCode || null,
          source: voidSource,
          actor: authResult.auth.name || null,
          actorRole: authResult.auth.role || null,
        }),
        response_raw: JSON.stringify(result.response || {}),
        ...(terminalId ? { terminal_id: terminalId } : {}),
        status: result.ok ? 'approved' : 'failed',
        error_reason: result.ok ? null : result.statusMessage || 'void_payment_failed',
        created_at: new Date().toISOString(),
      })
    } catch (e) {
      console.error('pos/kbank/void-payment attempt insert:', e)
    }
    if (linkedOrder) {
      try {
        await writePosOrderAuditTrail({
          orderId: linkedOrder.orderId,
          orderNo: linkedOrder.orderNo,
          storeCode: linkedOrder.storeCode || storeCode,
          actionType: 'kbank_qr_void',
          idempotencyKey: `kbank-void:${linkedOrder.orderId}:${origPartnerTxnUid}:${voidPartnerTxnUid}`,
          actor: {
            name: authResult.auth.name,
            role: authResult.auth.role,
            store: authResult.auth.store,
            employeeCode: authResult.auth.employeeCode,
            employeeId: authResult.auth.employeeId,
          },
          source: 'pos_kbank_qr_panel_void',
          reason: result.ok ? 'void_ok' : 'void_failed',
          before: { origPartnerTxnUid, txnNo: resolvedTxnNo, amount: voidLogAmounts.request_amount },
          after: {
            ok: result.ok,
            statusCode: result.statusCode || null,
            statusMessage: result.statusMessage || null,
            voidPartnerTxnUid,
          },
        })
      } catch (e) {
        console.error('pos/kbank/void-payment audit:', e)
      }
    }

    return withCorsHeaders(
      NextResponse.json(
        {
          success: result.ok,
          message: result.ok ? undefined : result.statusMessage || 'void_payment_failed',
          partnerTransactionId: voidPartnerTxnUid,
          origPartnerTxnUid,
          txnNo: responseTxnNo || null,
          orderId: logOrderId > 0 ? logOrderId : null,
          storeCode: storeCode || null,
          statusCode: result.statusCode || null,
          statusMessage: result.statusMessage || null,
          data: result.response,
        },
        { status: result.ok ? 200 : 422 }
      )
    )
  } catch (e) {
    console.error('pos/kbank/void-payment:', e)
    return withCorsHeaders(
      NextResponse.json(
        { success: false, message: e instanceof Error ? e.message : 'kbank_void_payment_error' },
        { status: 500 }
      )
    )
  }
}
