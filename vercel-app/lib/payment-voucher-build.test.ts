import { describe, expect, it } from 'vitest'
import {
  distinctStoreNames,
  formatPaymentVoucherLineDetail,
  groupAccrualsForPaymentVouchers,
  normalizePayeeKey,
  sumDrCr,
} from './payment-voucher-build'
import { buildPaymentVoucherNo, isPaymentVoucherNo, parsePaymentVoucherNo } from './expense-document-no'

describe('payment voucher grouping', () => {
  const base = {
    amount: 54450,
    vatAmount: 0,
    whtAmount: 0,
    accountCode: '115101',
    accountName: 'Purchase Deposits',
  }

  it('groups same payee into one voucher', () => {
    const groups = groupAccrualsForPaymentVouchers(
      [
        { id: 1, payeeCode: 'NEX', payeeName: 'NEX STEEL', documentNo: 'PV1', ...base },
        { id: 2, payeeCode: 'NEX', payeeName: 'NEX STEEL', documentNo: 'PV2', amount: 3900 },
      ],
      { paymentMethod: 'transfer' }
    )
    expect(groups).toHaveLength(1)
    expect(groups[0].lines).toHaveLength(2)
    expect(groups[0].balanced).toBe(true)
    expect(groups[0].lines[0].sourceDocumentNo).toBe('PV1')
    expect(groups[0].lines[1].vatAmount).toBe(0)
  })

  it('auto-splits different payees', () => {
    const groups = groupAccrualsForPaymentVouchers(
      [
        { id: 1, payeeCode: 'A', payeeName: 'Alpha', ...base },
        { id: 2, payeeCode: 'B', payeeName: 'Beta', amount: 1000 },
      ],
      { paymentMethod: 'transfer' }
    )
    expect(groups).toHaveLength(2)
    expect(groups.every((g) => g.balanced)).toBe(true)
  })

  it('forceSeparatePerItem creates one voucher each', () => {
    const groups = groupAccrualsForPaymentVouchers(
      [
        { id: 1, payeeCode: 'A', payeeName: 'Alpha', ...base },
        { id: 2, payeeCode: 'A', payeeName: 'Alpha', amount: 100 },
      ],
      { forceSeparatePerItem: true }
    )
    expect(groups).toHaveLength(2)
  })

  it('blocks already vouchered accruals', () => {
    expect(() =>
      groupAccrualsForPaymentVouchers([
        { id: 9, payeeName: 'X', amount: 10, paymentVoucherId: 3 },
      ])
    ).toThrow(/ALREADY_VOUCHERED/)
  })

  it('keeps VAT and WHT per line and balances Dr/Cr', () => {
    const groups = groupAccrualsForPaymentVouchers(
      [
        {
          id: 1,
          payeeName: 'Vendor',
          amount: 1070,
          vatAmount: 70,
          whtAmount: 30,
          accountCode: '5410',
          accountName: 'Rent',
          documentNo: 'PV2026110001',
        },
      ],
      { paymentMethod: 'transfer' }
    )
    expect(groups).toHaveLength(1)
    const line = groups[0].lines[0]
    expect(line.vatAmount).toBe(70)
    expect(line.whtAmount).toBe(30)
    expect(line.netPayAmount).toBe(1040)
    expect(groups[0].balanced).toBe(true)
    const { drTotal, crTotal } = sumDrCr(groups[0].glLines)
    expect(drTotal).toBe(crTotal)
  })

  it('normalizePayeeKey prefers payee name so same person merges', () => {
    expect(normalizePayeeKey('ABC', 'Mr. Khun')).toBe('name:mr. khun')
    expect(normalizePayeeKey('XYZ', 'Mr.  Khun')).toBe('name:mr. khun')
    expect(normalizePayeeKey('ABC', '')).toBe('code:abc')
    expect(normalizePayeeKey('auto_1', 'Name')).toBe('name:name')
  })

  it('merges same display name even when payee codes differ', () => {
    const groups = groupAccrualsForPaymentVouchers(
      [
        { id: 1, payeeCode: 'C1', payeeName: 'Mr. Khun Soe Myint', amount: 1000 },
        { id: 2, payeeCode: 'C2', payeeName: 'Mr. Khun Soe Myint', amount: 1000 },
      ],
      { paymentMethod: 'transfer' }
    )
    expect(groups).toHaveLength(1)
    expect(groups[0].lines).toHaveLength(2)
  })

  it('uses selected branch bank label on credit for transfer', () => {
    const groups = groupAccrualsForPaymentVouchers(
      [{ id: 1, payeeName: 'Vendor', amount: 1000, accountCode: '5520' }],
      {
        paymentMethod: 'transfer',
        bankCredit: { code: '1110', name: 'Kasikorn · 123-4-56789-0' },
      }
    )
    const cr = groups[0].glLines.find((l) => l.cr > 0)
    expect(cr?.accountCode).toBe('1110')
    expect(cr?.accountName).toBe('Kasikorn · 123-4-56789-0')
    expect(groups[0].balanced).toBe(true)
  })

  it('combine_all keeps each source document no on its own line', () => {
    const groups = groupAccrualsForPaymentVouchers(
      [
        { id: 1, payeeName: 'A', documentNo: 'PP1', amount: 1000, memo: 'one' },
        { id: 2, payeeName: 'B', documentNo: 'PP2', amount: 2000, memo: 'two' },
      ],
      { groupMode: 'combine_all', paymentMethod: 'transfer' }
    )
    expect(groups).toHaveLength(1)
    expect(groups[0].lines).toHaveLength(2)
    expect(groups[0].lines[0].sourceDocumentNo).toBe('PP1')
    expect(groups[0].lines[1].sourceDocumentNo).toBe('PP2')
    expect(groups[0].payeeCode).toBe('')
    expect(groups[0].balanced).toBe(true)
  })

  it('auto-splits same payee across stores', () => {
    const groups = groupAccrualsForPaymentVouchers(
      [
        { id: 1, payeeName: 'Vendor', storeName: 'CM Silom', amount: 1000 },
        { id: 2, payeeName: 'Vendor', storeName: 'CM Asoke', amount: 2000 },
      ],
      { groupMode: 'by_payee', paymentMethod: 'transfer' }
    )
    expect(groups).toHaveLength(2)
    expect(groups.map((g) => g.storeName).sort()).toEqual(['CM Asoke', 'CM Silom'])
    expect(groups.every((g) => g.balanced)).toBe(true)
  })

  it('combine_all across stores becomes one voucher per store', () => {
    const groups = groupAccrualsForPaymentVouchers(
      [
        { id: 1, payeeName: 'A', storeName: 'CM Silom', documentNo: 'PP1', amount: 1000 },
        { id: 2, payeeName: 'B', storeName: 'CM Silom', documentNo: 'PP2', amount: 500 },
        { id: 3, payeeName: 'C', storeName: 'CM Asoke', documentNo: 'PP3', amount: 800 },
      ],
      { groupMode: 'combine_all', paymentMethod: 'transfer' }
    )
    expect(groups).toHaveLength(2)
    const silom = groups.find((g) => g.storeName === 'CM Silom')
    const asoke = groups.find((g) => g.storeName === 'CM Asoke')
    expect(silom?.lines).toHaveLength(2)
    expect(asoke?.lines).toHaveLength(1)
  })

  it('does not double-prefix detail when memo already starts with payee', () => {
    expect(
      formatPaymentVoucherLineDetail({
        payeeName: 'Vendor',
        lineMemo: 'Vendor — rent',
      })
    ).toBe('Vendor — rent')
    expect(
      formatPaymentVoucherLineDetail({
        payeeName: 'Vendor',
        lineMemo: 'rent',
      })
    ).toBe('Vendor — rent')
  })

  it('distinctStoreNames ignores blanks', () => {
    expect(
      distinctStoreNames([
        { storeName: 'CM Silom' },
        { storeName: ' CM Silom ' },
        { storeName: 'CM Asoke' },
        { storeName: '' },
      ])
    ).toEqual(['CM Silom', 'CM Asoke'])
  })
})

describe('PMV document no', () => {
  it('builds and parses PMV numbers', () => {
    const no = buildPaymentVoucherNo('202611', 1)
    expect(no).toBe('PMV2026110001')
    expect(isPaymentVoucherNo(no)).toBe(true)
    expect(parsePaymentVoucherNo(no)).toEqual({ prefix: 'PMV', yyyymm: '202611', seq: 1 })
  })
})
