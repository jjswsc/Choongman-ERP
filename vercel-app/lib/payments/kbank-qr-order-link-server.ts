import 'server-only'

import { supabaseSelectFilter } from '@/lib/supabase-server'

export type KbankQrLinkedOrder = {
  orderId: number
  orderNo: string
  storeCode: string
}

type LinkRow = {
  order_id?: number | null
  pos_orders?: { order_no?: string | null; store_code?: string | null } | { order_no?: string | null; store_code?: string | null }[] | null
}

/** Bill linked to a KBank Generate QR (`pos_payment_attempts.local_tx_id = partnerTxnUid`). */
export async function findKbankQrLinkedOrder(partnerTxnUid: string): Promise<KbankQrLinkedOrder | null> {
  const uid = String(partnerTxnUid || '').trim().slice(0, 40)
  if (!uid) return null
  try {
    const rows = (await supabaseSelectFilter(
      'pos_payment_attempts',
      `local_tx_id=eq.${encodeURIComponent(uid)}&order_id=not.is.null`,
      { limit: 1, select: 'order_id,pos_orders(order_no,store_code)' }
    )) as LinkRow[] | null
    const row = rows?.[0]
    const orderId = Math.floor(Number(row?.order_id) || 0)
    if (orderId <= 0) return null
    const order = Array.isArray(row?.pos_orders) ? row?.pos_orders[0] : row?.pos_orders
    return {
      orderId,
      orderNo: String(order?.order_no || '').trim(),
      storeCode: String(order?.store_code || '').trim(),
    }
  } catch (e) {
    console.error('findKbankQrLinkedOrder:', e)
    return null
  }
}
