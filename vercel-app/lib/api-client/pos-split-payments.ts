import { apiFetch } from '../api/fetch'
import type { LinkposPaymentSummary } from './pos-payment-gateways'

/** `pos_order_split_payments` 행 (더치페이 손님별 즉시 결제) */
export type PosOrderSplitPaymentRow = {
  id: number
  store_code: string
  order_id: number | null
  order_label: string | null
  session_id: string
  person_index: number
  person_count: number
  split_mode: 'amount' | 'menu'
  amount: number
  payment_cash: number
  payment_card: number
  payment_qr: number
  payment_other: number
  payment_snapshot: Record<string, unknown> | null
  linkpos_payment: LinkposPaymentSummary | null
  kbank_partner_txn_id: string | null
  kbank_txn_no: string | null
  split_state: Record<string, unknown> | null
  status: 'settled' | 'finalized' | 'abandoned'
  created_at: string
}

export async function getOpenPosOrderSplitPayments(params: {
  storeCode: string
  orderId: number
}): Promise<PosOrderSplitPaymentRow[]> {
  const q = new URLSearchParams({ storeCode: params.storeCode, orderId: String(params.orderId) })
  const res = await apiFetch(`/api/pos/split-payments?${q.toString()}`)
  const data = (await res.json().catch(() => ({}))) as { success?: boolean; rows?: unknown }
  if (!res.ok || !data.success || !Array.isArray(data.rows)) return []
  return data.rows as PosOrderSplitPaymentRow[]
}

export async function recordPosOrderSplitPayment(body: {
  storeCode: string
  orderId?: number | null
  orderLabel?: string
  sessionId: string
  personIndex: number
  personCount: number
  splitMode: 'amount' | 'menu'
  amount: number
  paymentCash: number
  paymentCard: number
  paymentQr: number
  paymentOther: number
  paymentSnapshot?: unknown
  linkposPayment?: LinkposPaymentSummary | null
  kbankPartnerTxnId?: string
  kbankTxnNo?: string
  splitState?: unknown
}): Promise<{ success: boolean; id?: number | null; message?: string }> {
  try {
    const res = await apiFetch('/api/pos/split-payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = (await res.json().catch(() => ({}))) as { success?: boolean; id?: number; message?: string }
    if (!res.ok || !data.success) return { success: false, message: data.message || `HTTP ${res.status}` }
    return { success: true, id: data.id ?? null }
  } catch (e) {
    return { success: false, message: e instanceof Error ? e.message : String(e) }
  }
}

export async function closePosOrderSplitPaymentSession(body: {
  storeCode: string
  sessionId: string
  action: 'finalize' | 'abandon'
  orderId?: number | null
}): Promise<boolean> {
  try {
    const res = await apiFetch('/api/pos/split-payments', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = (await res.json().catch(() => ({}))) as { success?: boolean }
    return res.ok && Boolean(data.success)
  } catch {
    return false
  }
}
