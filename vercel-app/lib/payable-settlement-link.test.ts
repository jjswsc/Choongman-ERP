import { describe, expect, it } from 'vitest'
import {
  groupPayableLedgerRowsWithLinks,
  payableLinkCoverageMatches,
  payableLinkTotalsMatch,
  settlementLinksFromInboundBatchLinks,
  validatePayableSettlementLinkRequest,
} from '@/lib/payable-settlement-link'

describe('payable-settlement-link', () => {
  it('validates N:1 link when totals match', () => {
    const result = validatePayableSettlementLinkRequest({
      vendorCode: '1011',
      accrualRows: [
        { id: 1, vendor_code: '1011', ref_type: 'Inbound', amount: 17360 },
        { id: 2, vendor_code: '1011', ref_type: 'Inbound', amount: 248000 },
      ],
      paymentRows: [{ id: 6, vendor_code: '1011', ref_type: 'Payment', amount: -265360 }],
      existingLinks: [],
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.links).toHaveLength(2)
      expect(result.links.every((l) => l.paymentId === 6)).toBe(true)
    }
  })

  it('rejects when totals mismatch', () => {
    const result = validatePayableSettlementLinkRequest({
      vendorCode: '1011',
      accrualRows: [{ id: 1, vendor_code: '1011', ref_type: 'Inbound', amount: 10000 }],
      paymentRows: [{ id: 6, vendor_code: '1011', ref_type: 'Payment', amount: -20000 }],
      existingLinks: [],
    })
    expect(result.ok).toBe(false)
  })

  it('groups manual N:1 as settled', () => {
    const groups = groupPayableLedgerRowsWithLinks(
      [
        { id: 1, ref_type: 'Inbound', amount: 17360, trans_date: '2026-03-20' },
        { id: 2, ref_type: 'Inbound', amount: 248000, trans_date: '2026-03-20' },
        { id: 6, ref_type: 'Payment', amount: -265360, trans_date: '2026-05-21' },
      ],
      [
        { payment_id: 6, accrual_id: 1 },
        { payment_id: 6, accrual_id: 2 },
      ]
    )
    expect(groups).toHaveLength(1)
    expect(groups[0]?.status).toBe('settled')
    expect(groups[0]?.accruals).toHaveLength(2)
    expect(groups[0]?.settlements[0]?.id).toBe(6)
  })

  it('matches totals within one satang', () => {
    expect(payableLinkTotalsMatch(265360, 265360.004)).toBe(true)
  })

  it('accepts a net bank payment plus withholding against the gross invoice', () => {
    const result = validatePayableSettlementLinkRequest({
      vendorCode: '1026',
      accrualRows: [{ id: 1, vendor_code: '1026', ref_type: 'Inbound', amount: 104860 }],
      paymentRows: [
        { id: 2, vendor_code: '1026', ref_type: 'Payment', amount: -101920, bank_transaction_id: 9656 },
      ],
      withholdingRows: [
        { id: 3, ref_type: 'Withholding', amount: -2940, bank_transaction_id: 9656 },
      ],
      existingLinks: [],
    })
    expect(result.ok).toBe(true)
    expect(payableLinkCoverageMatches(104860, 101920, 2940)).toBe(true)
    expect(payableLinkCoverageMatches(104860, 101920, 0)).toBe(false)
  })

  it('accepts split net payments that already add up to the gross, even if WHT is also stored', () => {
    const result = validatePayableSettlementLinkRequest({
      vendorCode: '1026',
      accrualRows: [{ id: 1, vendor_code: '1026', ref_type: 'Inbound', amount: 15408 }],
      paymentRows: [
        { id: 2, vendor_code: '1026', ref_type: 'Payment', amount: -6163.2, bank_transaction_id: 11 },
        { id: 3, vendor_code: '1026', ref_type: 'Payment', amount: -9244.8, bank_transaction_id: 12 },
      ],
      withholdingRows: [
        { id: 4, ref_type: 'Withholding', amount: -177.78, bank_transaction_id: 11 },
        { id: 5, ref_type: 'Withholding', amount: -266.68, bank_transaction_id: 12 },
      ],
      existingLinks: [],
    })
    expect(result.ok).toBe(true)
  })

  it('keeps a bank payment on the receipt it was linked to, not an older same-amount invoice', () => {
    const rows = [
      { id: 9, ref_type: 'Inbound', ref_id: 80, amount: 6163.2, trans_date: '2026-10-01', bank_transaction_id: null },
      { id: 1, ref_type: 'Inbound', ref_id: 90, amount: 15408, trans_date: '2026-11-27', bank_transaction_id: null },
      { id: 2, ref_type: 'Payment', amount: -6163.2, trans_date: '2026-11-04', bank_transaction_id: 11 },
      { id: 3, ref_type: 'Payment', amount: -9244.8, trans_date: '2026-11-26', bank_transaction_id: 12 },
      { id: 4, ref_type: 'Withholding', amount: -177.78, trans_date: '2026-11-04', bank_transaction_id: 11 },
      { id: 5, ref_type: 'Withholding', amount: -266.68, trans_date: '2026-11-26', bank_transaction_id: 12 },
    ]
    const links = settlementLinksFromInboundBatchLinks(rows, [
      { bank_transaction_id: 11, inbound_batch_id: 90 },
      { bank_transaction_id: 12, inbound_batch_id: 90 },
    ])
    const groups = groupPayableLedgerRowsWithLinks(rows, links)
    const november = groups.find((g) => g.accrual?.id === 1 || g.accruals?.some((row) => row.id === 1))
    const october = groups.find((g) => g.accrual?.id === 9)
    expect(november?.status).toBe('settled')
    expect(november?.openAmount).toBe(0)
    expect(november?.settlements.map((row) => row.id).sort()).toEqual([2, 3, 4, 5])
    expect(october?.status).toBe('open')
  })
})
