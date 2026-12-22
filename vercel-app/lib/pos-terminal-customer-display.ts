import type { CartPanelPaymentPayload } from '@/components/pos/cart-panel-types'
import { normalizePosPaymentTender } from '@/lib/pos-payment-tender-normalize'

export type CustomerDisplayOrderItem = { name: string; qty: number; amount: number }

export type CustomerDisplayOrderLineInput = {
  name?: string | null
  qty?: number | null
  quantity?: number | null
  price?: number | null
  amount?: number | null
}

/** 카트·결제 payload 줄을 손님 모니터 품목 행으로 변환 */
export function mapLinesToCustomerDisplayItems(
  lines: CustomerDisplayOrderLineInput[] | null | undefined
): CustomerDisplayOrderItem[] {
  if (!Array.isArray(lines) || lines.length === 0) return []
  return lines
    .map((line) => {
      const qty = Math.max(1, Number(line.quantity ?? line.qty ?? 1) || 1)
      const price = Math.max(0, Number(line.price ?? 0) || 0)
      const rawAmount = Number(line.amount)
      const amount = Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount : qty * price
      return {
        name: String(line.name || '').trim(),
        qty,
        amount,
      }
    })
    .filter((it) => it.name.length > 0 || it.amount > 0)
}

export type KbankQrPaymentDisplayContext = {
  orderType?: string
  orderLabel?: string
  orderId?: number
  items?: CustomerDisplayOrderLineInput[]
  /** 더치페이 손님 1명분 QR — 주문 id를 은행 거래에 묶지 않음(웹훅이 주문 전체를 마감하지 않도록) */
  splitStep?: boolean
}

export function buildCustomerDisplayPaymentLines(
  draft: CartPanelPaymentPayload | null,
  t: (k: string) => string
): { label: string; amount: number }[] {
  if (!draft) return []
  const lines: { label: string; amount: number }[] = []
  if (draft.paymentCash > 0) lines.push({ label: t('posPaymentCash') || '현금', amount: draft.paymentCash })
  if (draft.paymentCard > 0) lines.push({ label: t('posPaymentCard') || '카드', amount: draft.paymentCard })
  if (draft.paymentQr > 0) lines.push({ label: t('posPaymentQrCode') || 'QR', amount: draft.paymentQr })
  if (draft.paymentOther > 0) lines.push({ label: t('posPaymentOther') || '기타', amount: draft.paymentOther })
  if ((draft.paymentDeliveryApp || 0) > 0) {
    const ch = draft.deliveryPaymentChannel ? String(draft.deliveryPaymentChannel) : ''
    lines.push({
      label: ch
        ? `${t('posPaymentDeliveryApp') || '배달앱'} (${ch})`
        : t('posPaymentDeliveryApp') || '배달앱',
      amount: draft.paymentDeliveryApp || 0,
    })
  }
  return lines
}

export function resolveCardPaymentAmountForPricing(payment?: CartPanelPaymentPayload | null): number {
  if (!payment) return 0
  return normalizePosPaymentTender({
    paymentCard: payment.paymentCard,
    paymentQr: payment.paymentQr,
    paymentQrType: payment.paymentQrType,
  }).paymentCard
}
