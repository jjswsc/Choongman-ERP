import { describe, expect, it } from 'vitest'
import { directSettlementVendorKey } from '@/lib/accounting-reports-purchase-sources'

const lookups = {
  identifiers: new Set(['Thai Agro Fresh Co.,Ltd.', '1007']),
  vendorByItem: new Map([
    ['FK004', 'Thai Agro Fresh Co.,Ltd.'],
    ['DRK001', '1007'],
    ['FK003', 'Polar Bear Mission Co.,Ltd.'],
  ]),
  priceByItem: new Map<string, number>(),
}

describe('directSettlementVendorKey', () => {
  it('본사 발주 수령(From HQ)은 직접정산 거래처로 본다', () => {
    expect(directSettlementVendorKey('FK004', lookups, 'From HQ')).toBe('Thai Agro Fresh Co.,Ltd.')
    expect(directSettlementVendorKey('DRK001', lookups, '')).toBe('1007')
  })

  it('직접정산 거래처에서 직접 받은 입고도 직접정산으로 본다', () => {
    expect(directSettlementVendorKey('FK004', lookups, 'Thai Agro Fresh Co.,Ltd.')).toBe(
      'Thai Agro Fresh Co.,Ltd.'
    )
  })

  it('다른 거래처(Polar Bear)에서 직접 산 같은 품목은 옮기지 않는다', () => {
    expect(directSettlementVendorKey('FK004', lookups, 'Polar Bear Mission Co.,Ltd.')).toBeNull()
    expect(directSettlementVendorKey('DRK001', lookups, 'Polar Bear Mission Co.,Ltd.')).toBeNull()
  })

  it('직접정산 품목이 아니면 null', () => {
    expect(directSettlementVendorKey('FK003', lookups, 'From HQ')).toBeNull()
  })
})
