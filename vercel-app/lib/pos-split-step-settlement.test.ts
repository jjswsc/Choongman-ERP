import { describe, expect, it } from 'vitest'
import type { CartPanelPaymentPayload } from '@/components/pos/cart-panel-types'
import type { LinkposPaymentSummary } from '@/lib/api-client/pos-payment-gateways'
import {
  buildSplitStepSettlement,
  canRestoreSplitSession,
  paymentForTerminalCharge,
  resolveOrderKbankPartnerTxnId,
  resolveOrderLinkposPayment,
  splitStepMixesCardAndQr,
  splitStepNeedsExternalSettle,
  summarizeSplitPresettled,
  upsertSplitStepSettlement,
} from '@/lib/pos-split-step-settlement'

function pay(p: Partial<CartPanelPaymentPayload>): CartPanelPaymentPayload {
  return { paymentCash: 0, paymentCard: 0, paymentQr: 0, paymentOther: 0, ...p }
}

const lp = (ref: string): LinkposPaymentSummary => ({
  provider: 'kbtg_linkpos',
  mode: 'hypercom',
  txCode: '20',
  bankId: '',
  responseCode: '00',
  approvalCode: 'A1',
  reference1: ref,
  requestedAmount: 648,
  approvedAmount: 648,
  requestedAt: '2026-12-22T04:00:00.000Z',
  respondedAt: '2026-12-22T04:00:10.000Z',
})

describe('pos-split-step-settlement', () => {
  it('cash only step needs no EDC/QR', () => {
    expect(splitStepNeedsExternalSettle(pay({ paymentCash: 858 }))).toBe(false)
    expect(splitStepNeedsExternalSettle(pay({ paymentCard: 648 }))).toBe(true)
    expect(splitStepNeedsExternalSettle(pay({ paymentQr: 657 }))).toBe(true)
  })

  it('blocks card + QR in one guest step', () => {
    expect(splitStepMixesCardAndQr(pay({ paymentCard: 300, paymentQr: 348 }))).toBe(true)
    expect(splitStepMixesCardAndQr(pay({ paymentCash: 300, paymentQr: 348 }))).toBe(false)
  })

  it('The Street 3 guests: cash 858, card 648, QR 657 → final charge is 0', () => {
    let steps = [] as ReturnType<typeof buildSplitStepSettlement>[]
    steps = upsertSplitStepSettlement(steps, buildSplitStepSettlement({ personIndex: 0, snapshot: pay({ paymentCash: 858 }) }))
    steps = upsertSplitStepSettlement(
      steps,
      buildSplitStepSettlement({
        personIndex: 1,
        snapshot: pay({ paymentCard: 648 }),
        external: { ok: true, linkposPayment: lp('POS1') },
      })
    )
    steps = upsertSplitStepSettlement(
      steps,
      buildSplitStepSettlement({
        personIndex: 2,
        snapshot: pay({ paymentQr: 657 }),
        external: { ok: true, kbankPartnerTxnId: 'POSQR1' },
      })
    )
    const pre = summarizeSplitPresettled('S1', steps)
    expect(pre).toMatchObject({ card: 648, qr: 657 })
    const order = pay({ paymentCash: 858, paymentCard: 648, paymentQr: 657, splitPresettled: pre! })
    const charge = paymentForTerminalCharge(order)
    expect(charge.paymentCard).toBe(0)
    expect(charge.paymentQr).toBe(0)
    expect(charge.paymentCash).toBe(858)
    expect(order.paymentCard).toBe(648)
    expect(resolveOrderLinkposPayment(null, pre)?.reference1).toBe('POS1')
    expect(resolveOrderKbankPartnerTxnId('', pre)).toBe('POSQR1')
  })

  it('two card guests are charged separately, never combined', () => {
    const steps = [
      buildSplitStepSettlement({ personIndex: 0, snapshot: pay({ paymentCard: 500 }), external: { ok: true, linkposPayment: lp('A') } }),
      buildSplitStepSettlement({ personIndex: 1, snapshot: pay({ paymentCard: 400 }), external: { ok: true, linkposPayment: lp('B') } }),
    ]
    const pre = summarizeSplitPresettled('S2', steps)!
    expect(paymentForTerminalCharge(pay({ paymentCard: 900, splitPresettled: pre })).paymentCard).toBe(0)
    expect(resolveOrderLinkposPayment(null, pre)?.reference1).toBe('B')
  })

  it('without presettled payload the charge is unchanged', () => {
    const p = pay({ paymentCard: 100 })
    expect(paymentForTerminalCharge(p)).toBe(p)
  })

  it('re-recording the same guest replaces the earlier step', () => {
    const a = buildSplitStepSettlement({ personIndex: 0, snapshot: pay({ paymentCash: 100 }) })
    const b = buildSplitStepSettlement({ personIndex: 0, snapshot: pay({ paymentCash: 120 }) })
    expect(upsertSplitStepSettlement([a], b)).toEqual([b])
  })

  it('restores only when items and total match', () => {
    const state = { cartItemIds: ['a', 'b'], total: 2163 }
    expect(canRestoreSplitSession(state, { cartItemIds: ['a', 'b'], total: 2163 })).toBe(true)
    expect(canRestoreSplitSession(state, { cartItemIds: ['a', 'b', 'c'], total: 2163 })).toBe(false)
    expect(canRestoreSplitSession(state, { cartItemIds: ['a', 'b'], total: 2200 })).toBe(false)
    expect(canRestoreSplitSession(null, { cartItemIds: [], total: 0 })).toBe(false)
  })
})
