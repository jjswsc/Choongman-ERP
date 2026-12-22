import type { CartPanelPaymentPayload } from '@/components/pos/cart-panel-types'
import type { LinkposPaymentSummary } from '@/lib/api-client/pos-payment-gateways'

/**
 * 더치페이 「일부 결제」 = 손님 1명분 즉시 결제.
 * 카드(EDC)·KBank QR은 그 자리에서 승인받고, 최종 「결제 완료」에서는 다시 청구하지 않는다.
 */

const EPS = 0.005

function round2(n: number): number {
  return Math.round(Math.max(0, Number(n) || 0) * 100) / 100
}

/** 손님 1명분 결제 결과 (DB `pos_order_split_payments` 1행과 대응) */
export type PosSplitStepSettlement = {
  personIndex: number
  paymentCash: number
  paymentCard: number
  paymentQr: number
  paymentOther: number
  amount: number
  linkposPayment?: LinkposPaymentSummary | null
  kbankPartnerTxnId?: string
  kbankTxnNo?: string
  recordId?: number | null
}

/** 최종 결제 payload에 실어 보내는 선결제 요약 */
export type PosSplitPresettled = {
  sessionId: string
  card: number
  qr: number
  steps: PosSplitStepSettlement[]
}

/** 단계 결제 화면 상태 — 모달을 닫았다가 같은 주문을 다시 열 때 이어서 진행 */
export type PosSplitSessionState = {
  splitMode: 'amount' | 'menu'
  splitCount: number
  splitPaidSteps: number
  menuSplitAssigned: Record<string, number[]>
  menuSplitPaidByPerson: number[]
  amountSplitPaidByPerson: number[]
  splitPaymentsByPerson: (CartPanelPaymentPayload | null)[]
  splitMemberIdByPerson: string[]
  splitCollabJoinByPerson: boolean[]
  cartItemIds: string[]
  /** 품목 소계 — 카드 수수료처럼 결제 입력에 따라 바뀌는 금액은 넣지 않는다 */
  total: number
}

export type PosSplitExternalSettleResult =
  | {
      ok: true
      linkposPayment?: LinkposPaymentSummary | null
      kbankPartnerTxnId?: string
      kbankTxnNo?: string
    }
  | { ok: false; message?: string }

/** 이 단계에 EDC 카드 또는 QR 승인 대기가 필요한가 */
export function splitStepNeedsExternalSettle(
  snap: Pick<CartPanelPaymentPayload, 'paymentCard' | 'paymentQr'>
): boolean {
  return (Number(snap.paymentCard) || 0) > EPS || (Number(snap.paymentQr) || 0) > EPS
}

/** 카드와 QR을 한 손님이 동시에 쓰면 한쪽만 승인된 채 멈출 수 있어 막는다 */
export function splitStepMixesCardAndQr(
  snap: Pick<CartPanelPaymentPayload, 'paymentCard' | 'paymentQr'>
): boolean {
  return (Number(snap.paymentCard) || 0) > EPS && (Number(snap.paymentQr) || 0) > EPS
}

export function buildSplitStepSettlement(params: {
  personIndex: number
  snapshot: CartPanelPaymentPayload
  external?: Extract<PosSplitExternalSettleResult, { ok: true }> | null
  recordId?: number | null
}): PosSplitStepSettlement {
  const s = params.snapshot
  const paymentCash = round2(s.paymentCash)
  const paymentCard = round2(s.paymentCard)
  const paymentQr = round2(s.paymentQr)
  const paymentOther = round2(
    (Number(s.paymentOther) || 0) + (Number(s.paymentDeliveryApp) || 0) + (Number(s.paymentCrypto) || 0)
  )
  const ext = params.external
  return {
    personIndex: Math.max(0, Math.floor(Number(params.personIndex) || 0)),
    paymentCash,
    paymentCard,
    paymentQr,
    paymentOther,
    amount: round2(paymentCash + paymentCard + paymentQr + paymentOther),
    ...(ext?.linkposPayment ? { linkposPayment: ext.linkposPayment } : {}),
    ...(ext?.kbankPartnerTxnId ? { kbankPartnerTxnId: ext.kbankPartnerTxnId } : {}),
    ...(ext?.kbankTxnNo ? { kbankTxnNo: ext.kbankTxnNo } : {}),
    ...(params.recordId != null ? { recordId: params.recordId } : {}),
  }
}

/** 같은 손님 재기록 시 덮어쓰기 */
export function upsertSplitStepSettlement(
  steps: readonly PosSplitStepSettlement[],
  next: PosSplitStepSettlement
): PosSplitStepSettlement[] {
  const out = steps.filter((s) => s.personIndex !== next.personIndex)
  out.push(next)
  return out.sort((a, b) => a.personIndex - b.personIndex)
}

export function summarizeSplitPresettled(
  sessionId: string,
  steps: readonly PosSplitStepSettlement[]
): PosSplitPresettled | null {
  if (!sessionId || steps.length === 0) return null
  const card = round2(steps.reduce((s, x) => s + (Number(x.paymentCard) || 0), 0))
  const qr = round2(steps.reduce((s, x) => s + (Number(x.paymentQr) || 0), 0))
  return { sessionId, card, qr, steps: [...steps] }
}

/** 최종 결제에서 EDC·QR로 새로 청구할 금액만 남긴 payload (저장은 원본 금액 그대로) */
export function paymentForTerminalCharge<T extends CartPanelPaymentPayload>(pay: T): T {
  const pre = pay.splitPresettled
  if (!pre) return pay
  return {
    ...pay,
    paymentCard: round2((Number(pay.paymentCard) || 0) - (Number(pre.card) || 0)),
    paymentQr: round2((Number(pay.paymentQr) || 0) - (Number(pre.qr) || 0)),
    manualEdcConfirm: undefined,
    manualEdcApprovalCode: undefined,
    manualEdcTraceNo: undefined,
  }
}

/** 이번에 새 승인이 없으면 단계 결제의 마지막 카드 승인을 주문에 남긴다 (환불·대사용) */
export function resolveOrderLinkposPayment(
  charged: LinkposPaymentSummary | null | undefined,
  pre: PosSplitPresettled | null | undefined
): LinkposPaymentSummary | null {
  if (charged) return charged
  const steps = pre?.steps ?? []
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const lp = steps[i]?.linkposPayment
    if (lp) return lp
  }
  return null
}

export function resolveOrderKbankPartnerTxnId(
  charged: string | null | undefined,
  pre: PosSplitPresettled | null | undefined
): string {
  const direct = String(charged || '').trim()
  if (direct) return direct
  const steps = pre?.steps ?? []
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const id = String(steps[i]?.kbankPartnerTxnId || '').trim()
    if (id) return id
  }
  return ''
}

/** 저장해 둔 진행 상태를 지금 카트에 그대로 되살릴 수 있는가 (품목·합계가 같을 때만) */
export function canRestoreSplitSession(
  state: Pick<PosSplitSessionState, 'cartItemIds' | 'total'> | null | undefined,
  current: { cartItemIds: readonly string[]; total: number }
): boolean {
  if (!state || !Array.isArray(state.cartItemIds)) return false
  if (Math.abs(round2(state.total) - round2(current.total)) > 0.02) return false
  if (state.cartItemIds.length !== current.cartItemIds.length) return false
  return state.cartItemIds.every((id, i) => id === current.cartItemIds[i])
}

export function newSplitPaymentSessionId(): string {
  const rand = Math.random().toString(36).slice(2, 10)
  return `SPL${Date.now().toString(36)}${rand}`.slice(0, 40)
}
