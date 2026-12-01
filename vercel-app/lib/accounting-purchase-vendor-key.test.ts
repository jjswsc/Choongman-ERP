import { describe, expect, it } from 'vitest'
import {
  bankPurchasePaymentsForStoreIncomeStatement,
  buildVendorPurchaseKeyIndex,
  excludeBankPurchasesWhenDirectInboundPresent,
  normalizeVendorAmountMap,
  purchaseVendorKeyMatchesRaw,
  resolvePurchaseVendorKey,
  STORE_PL_BANK_PURCHASE_EXCLUDED_FROM_YM,
  storeIncomeStatementIncludesBankPurchasePayments,
} from './accounting-purchase-vendor-key'

const index = buildVendorPurchaseKeyIndex([
  { code: 'KLEVER', name: 'Klever Goods Co., Ltd.', gps_name: null },
  { code: 'NICE', name: 'Nice Choice Co., Ltd.' },
])

describe('resolvePurchaseVendorKey', () => {
  it('maps vendor name and code to canonical code', () => {
    expect(resolvePurchaseVendorKey('Klever Goods Co., Ltd.', index)).toBe('KLEVER')
    expect(resolvePurchaseVendorKey('klever', index)).toBe('KLEVER')
  })
})

describe('normalizeVendorAmountMap', () => {
  it('merges inbound name and bank code into one vendor row', () => {
    const merged = normalizeVendorAmountMap(
      {
        'Klever Goods Co., Ltd.': 886_692,
        KLEVER: 394_531,
      },
      index
    )
    expect(merged).toEqual({ KLEVER: 1_281_223 })
  })
})

describe('excludeBankPurchasesWhenDirectInboundPresent', () => {
  it('drops bank when inbound exists for same normalized key', () => {
    const inbound = { KLEVER: 886_692 }
    const bank = { KLEVER: 394_531, NICE: 12_480 }
    expect(excludeBankPurchasesWhenDirectInboundPresent(inbound, bank)).toEqual({ NICE: 12_480 })
  })
})

describe('storeIncomeStatementIncludesBankPurchasePayments', () => {
  it(`includes bank purchase payments before ${STORE_PL_BANK_PURCHASE_EXCLUDED_FROM_YM}`, () => {
    expect(storeIncomeStatementIncludesBankPurchasePayments('2026-09')).toBe(true)
    expect(storeIncomeStatementIncludesBankPurchasePayments('2026-06')).toBe(true)
    expect(storeIncomeStatementIncludesBankPurchasePayments('2025-12')).toBe(true)
  })

  it(`excludes bank purchase payments from ${STORE_PL_BANK_PURCHASE_EXCLUDED_FROM_YM}`, () => {
    expect(storeIncomeStatementIncludesBankPurchasePayments('2026-10')).toBe(false)
    expect(storeIncomeStatementIncludesBankPurchasePayments('2026-11')).toBe(false)
  })
})

describe('bankPurchasePaymentsForStoreIncomeStatement', () => {
  const inbound = { KLEVER: 100 }
  const bank = { NICE: 12_480, KLEVER: 50 }

  it('uses legacy bank-fill for months before cutoff', () => {
    expect(bankPurchasePaymentsForStoreIncomeStatement(inbound, bank, '2026-09')).toEqual({
      NICE: 12_480,
    })
    expect(bankPurchasePaymentsForStoreIncomeStatement({}, bank, '2026-09')).toEqual({
      NICE: 12_480,
      KLEVER: 50,
    })
  })

  it('never includes bank purchase payments from cutoff month', () => {
    expect(bankPurchasePaymentsForStoreIncomeStatement(inbound, bank, '2026-10')).toEqual({})
    expect(bankPurchasePaymentsForStoreIncomeStatement({}, bank, '2026-11')).toEqual({})
  })
})

describe('purchaseVendorKeyMatchesRaw', () => {
  it('matches drill-down rows across name vs code', () => {
    expect(purchaseVendorKeyMatchesRaw('KLEVER', 'Klever Goods Co., Ltd.', index)).toBe(true)
    expect(purchaseVendorKeyMatchesRaw('KLEVER', 'KLEVER', index)).toBe(true)
    expect(purchaseVendorKeyMatchesRaw('KLEVER', 'NICE', index)).toBe(false)
  })
})
