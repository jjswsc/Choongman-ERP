import { describe, expect, it } from 'vitest'
import {
  buildOrphanPurchasePaymentRows,
  isYmSubjectToOrphanPurchaseCheck,
  PL_ORPHAN_PURCHASE_CUTOFF_YM,
  plDateToYm,
  suggestOrphanPurchasePaymentAction,
  summarizeOrphanPurchasePaymentRows,
} from './accounting-pl-orphan-purchase-payment'

describe('isYmSubjectToOrphanPurchaseCheck', () => {
  it(`starts at ${PL_ORPHAN_PURCHASE_CUTOFF_YM}`, () => {
    expect(isYmSubjectToOrphanPurchaseCheck('2026-09')).toBe(false)
    expect(isYmSubjectToOrphanPurchaseCheck('2026-10')).toBe(true)
    expect(isYmSubjectToOrphanPurchaseCheck('2026-11')).toBe(true)
  })
})

describe('suggestOrphanPurchasePaymentAction', () => {
  it('suggests expense for platform/logistics', () => {
    expect(suggestOrphanPurchasePaymentAction('Shopee', 'SHOPEEPAY')).toBe('expense')
    expect(suggestOrphanPurchasePaymentAction('LX Pantos (Thailand) Co.,Ltd.', '')).toBe('expense')
  })

  it('suggests inbound for food/ice suppliers', () => {
    expect(suggestOrphanPurchasePaymentAction('MEATAS Co., Ltd.', '')).toBe('inbound')
    expect(suggestOrphanPurchasePaymentAction('ICE STORE', '')).toBe('inbound')
    expect(suggestOrphanPurchasePaymentAction('มารศรี', 'เส้นมันเทศ 10 ลัง')).toBe('inbound')
  })

  it('defaults to review', () => {
    expect(suggestOrphanPurchasePaymentAction('Unknown Co', 'Transfer')).toBe('review')
  })
})

describe('buildOrphanPurchasePaymentRows', () => {
  const resolveVendorKey = (raw: string) => raw
  const isHqVendorKey = (key: string) => key === 'HQ'
  const vendorLabelForKey = (key: string) => key

  it('drops HQ, pre-cutoff, inbound vendors, and keeps orphans', () => {
    const inboundVendorKeysByYm = new Map<string, Set<string>>([
      ['2026-11', new Set(['HAS_INBOUND'])],
    ])
    const expenseVendorKeysByYm = new Map<string, Set<string>>([
      ['2026-11', new Set(['Shopee'])],
    ])
    const rows = buildOrphanPurchasePaymentRows({
      bankLines: [
        {
          bankId: 1,
          plDate: '2026-09-15',
          store: 'CM Silom',
          vendorRaw: 'OLD',
          netAmount: 1000,
          memo: '',
        },
        {
          bankId: 2,
          plDate: '2026-11-10',
          store: 'CM Office',
          vendorRaw: 'HQ',
          netAmount: 5000,
          memo: '',
        },
        {
          bankId: 3,
          plDate: '2026-11-11',
          store: 'CM Silom',
          vendorRaw: 'HAS_INBOUND',
          netAmount: 2000,
          memo: '',
        },
        {
          bankId: 4,
          plDate: '2026-11-12',
          store: 'Asia Commerce',
          vendorRaw: 'Shopee',
          netAmount: 12000,
          memo: 'SHOPEEPAY',
        },
        {
          bankId: 5,
          plDate: '2026-11-13',
          store: 'CM Office',
          vendorRaw: 'MEATAS',
          netAmount: 4000,
          memo: '',
        },
      ],
      inboundVendorKeysByYm,
      expenseVendorKeysByYm,
      resolveVendorKey,
      isHqVendorKey,
      vendorLabelForKey,
    })
    expect(rows.map((r) => r.bankId)).toEqual([4, 5])
    expect(rows[0].suggest).toBe('expense')
    expect(rows[0].sameVendorHasExpense).toBe(true)
    expect(rows[1].suggest).toBe('inbound')
    expect(rows[1].sameVendorHasExpense).toBe(false)
    expect(summarizeOrphanPurchasePaymentRows(rows)).toEqual({ totalNet: 16000, count: 2 })
  })
})

describe('plDateToYm', () => {
  it('slices YYYY-MM', () => {
    expect(plDateToYm('2026-11-25')).toBe('2026-11')
  })
})
