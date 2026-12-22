import { after, NextRequest } from 'next/server'
import { requireQrGuestSession, submitQrCart } from '@/lib/qr-table-server'
import { resolveQrSessionAuth } from '@/lib/qr-table-session-auth'
import type { QrCartLineInput } from '@/lib/qr-table-types'
import { mapQrError, qrError, qrJson, qrOptions } from '@/lib/qr-table-api-helpers'
import { createServerTiming } from '@/lib/server-timing'

const SLOW_SUBMIT_LOG_MS = 1500

export function OPTIONS() {
  return qrOptions()
}

export async function POST(req: NextRequest) {
  const timing = createServerTiming()
  try {
    const auth = resolveQrSessionAuth(req)
    if (!auth) return qrError('session_required', 401)
    const [session, body] = await Promise.all([
      requireQrGuestSession(auth.sessionId, auth.rawSecret),
      req.json() as Promise<{ lines?: QrCartLineInput[] }>,
    ])
    timing.mark('session')
    // submitQrCart가 이미 갱신된 order summary를 반환 — 추가 getGuestOrderSummary 왕복 제거
    const result = await submitQrCart({
      session,
      lines: body.lines || [],
      timing,
      deferAfterResponse: (task) => after(task),
    })
    const res = qrJson({ success: true, ...result })
    const serverTiming = timing.header()
    res.headers.set('Server-Timing', serverTiming)
    if (timing.totalMs() >= SLOW_SUBMIT_LOG_MS) {
      console.warn('qr_table_submit slow', { storeCode: session.storeCode, serverTiming })
    }
    return res
  } catch (e) {
    return mapQrError(e)
  }
}
