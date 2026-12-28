'use client'

import { useEffect } from 'react'
import { isCmPosHybridShell } from '@/lib/cm-pos-shell'
import { maybeRedirectPosToLanHub, rememberLanHubFromLocation } from '@/lib/pos-lan-hub-client'
import { isOnline } from '@/lib/offline/network'
import { savePosOrder, updatePosOrder, type PosOrderItem } from '@/lib/api-client'
import { isPosLocalClientOrderNo } from '@/lib/pos-order-server-id'

type HubPendingSyncRow = {
  localOrderNo?: string
  serverOrderId?: number | null
  body?: Record<string, unknown>
}

function asItems(raw: unknown): PosOrderItem[] {
  return Array.isArray(raw) ? (raw as PosOrderItem[]) : []
}

/**
 * 홀 태블릿: origin 기억 + 클라우드 불통 시 메인 POS 허브로 이동.
 * 메인 POS: 허브 주문을 클라우드로 올리고, 이미 올라간 주문은 추가분을 update 한다.
 */
export function PosLanHubRunner() {
  useEffect(() => {
    rememberLanHubFromLocation()
    void maybeRedirectPosToLanHub()
    const onOffline = () => {
      void maybeRedirectPosToLanHub()
    }
    window.addEventListener('offline', onOffline)
    const tid = window.setInterval(() => void maybeRedirectPosToLanHub(), 20_000)
    return () => {
      window.removeEventListener('offline', onOffline)
      window.clearInterval(tid)
    }
  }, [])

  useEffect(() => {
    if (!isCmPosHybridShell()) return
    let cancelled = false
    const run = async () => {
      if (cancelled || !isOnline()) return
      const shell = window.cmPosShell
      if (!shell?.lanHubPendingSync || !shell.lanHubMarkSynced) return
      try {
        const pending = (await shell.lanHubPendingSync()) as HubPendingSyncRow[]
        if (!Array.isArray(pending) || pending.length === 0) return
        for (const row of pending) {
          if (cancelled) return
          const localOrderNo = String(row.localOrderNo || '').trim()
          if (!isPosLocalClientOrderNo(localOrderNo) && !localOrderNo.startsWith('LOCAL-')) continue
          const body = row.body && typeof row.body === 'object' ? row.body : {}
          const serverOrderId = Number(row.serverOrderId || 0)
          if (serverOrderId > 0) {
            const items = asItems(body.items)
            if (items.length === 0) continue
            const res = await updatePosOrder({
              id: serverOrderId,
              items,
              tableName: typeof body.tableName === 'string' ? body.tableName : undefined,
              memo: typeof body.memo === 'string' ? body.memo : undefined,
              discountAmt: Number(body.discountAmt || 0) || 0,
              discountReason: typeof body.discountReason === 'string' ? body.discountReason : undefined,
              paymentCash: Number(body.paymentCash || 0) || undefined,
              paymentCard: Number(body.paymentCard || 0) || undefined,
              paymentQr: Number(body.paymentQr || 0) || undefined,
              paymentOther: Number(body.paymentOther || 0) || undefined,
              guestCount: body.guestCount != null ? Number(body.guestCount) : undefined,
            })
            if (res.success && !res.queued) {
              await shell.lanHubMarkSynced({ localOrderNo, serverOrderId })
            }
            continue
          }
          const res = await savePosOrder({
            ...(body as Parameters<typeof savePosOrder>[0]),
            localOrderNo,
          })
          if (res.success && !(res as { queued?: boolean }).queued) {
            await shell.lanHubMarkSynced({
              localOrderNo,
              serverOrderId: Number(res.orderId || 0) || undefined,
            })
          }
        }
      } catch {
        /* next tick */
      }
    }
    const tid = window.setInterval(() => void run(), 20_000)
    const onOnline = () => void run()
    window.addEventListener('online', onOnline)
    void run()
    return () => {
      cancelled = true
      window.clearInterval(tid)
      window.removeEventListener('online', onOnline)
    }
  }, [])

  return null
}
