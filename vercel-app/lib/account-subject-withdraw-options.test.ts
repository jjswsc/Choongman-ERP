import { describe, expect, it } from 'vitest'
import {
  filterExpenseWithdrawAccountSubjects,
  filterFixedAssetAccountSubjects,
  filterPurchaseWithdrawAccountSubjects,
  filterTransferWithdrawAccountSubjects,
  groupExpenseWithdrawAccountSubjects,
} from '@/lib/account-subject-withdraw-options'

describe('account-subject-withdraw-options', () => {
  const rows = [
    { id: 1, code: '1110', name: '이체', type: 'transfer', sortOrder: 1 },
    { id: 2, code: '5111', name: '식품원재료', type: 'expense', pAndLSection: 'cost', sortOrder: 2 },
    { id: 3, code: '5520', name: '기타경비', type: 'expense', pAndLSection: 'expense', sortOrder: 3 },
    { id: 4, code: '5410', name: '임차료', type: 'expense', pAndLSection: 'fixed', sortOrder: 4 },
    { id: 5, code: '1490', name: '기타유형자산', type: 'asset', sortOrder: 5 },
    { id: 6, code: '1460', name: '재고자산', type: 'asset', sortOrder: 6 },
    { id: 7, code: '5110', name: '매출원가', type: 'expense', pAndLSection: 'cost', isHeader: true, sortOrder: 7 },
    { id: 8, code: '5112', name: '포장재', type: 'expense', pAndLSection: 'cost', sortOrder: 8 },
    { id: 9, code: '5210', name: '식품원재료', type: 'expense', pAndLSection: 'cost', sortOrder: 9 },
    { id: 10, code: '2100', name: '매입채무', type: 'liability', sortOrder: 10 },
    { id: 11, code: '3100', name: '자본금', type: 'equity', sortOrder: 11 },
    { id: 12, code: '4110', name: '매출', type: 'revenue', sortOrder: 12 },
  ]

  it('allows COA classes 1-5 for withdraw expense picker (cost leaves in, header/5210/transfer out)', () => {
    expect(filterExpenseWithdrawAccountSubjects(rows).map((r) => r.code)).toEqual([
      '1460',
      '1490',
      '2100',
      '3100',
      '4110',
      '5111',
      '5112',
      '5410',
      '5520',
    ])
  })

  it('sorts expense withdraw subjects by account code', () => {
    const shuffled = [
      { id: 1, code: '5421', name: 'Common area', type: 'expense', sortOrder: 1 },
      { id: 2, code: '1460', name: 'Inventory', type: 'asset', sortOrder: 2 },
      { id: 3, code: '5491', name: 'Deposit expense', type: 'expense', sortOrder: 3 },
      { id: 4, code: '1461', name: 'Office Equipment', type: 'asset', sortOrder: 4 },
    ]
    expect(filterExpenseWithdrawAccountSubjects(shuffled).map((r) => r.code)).toEqual([
      '1460',
      '1461',
      '5421',
      '5491',
    ])
  })

  it('groups expense withdraw subjects by class 1-5 order', () => {
    expect(groupExpenseWithdrawAccountSubjects(rows).map((g) => [g.type, g.items.map((i) => i.code)])).toEqual([
      ['asset', ['1460', '1490']],
      ['liability', ['2100']],
      ['equity', ['3100']],
      ['revenue', ['4110']],
      ['expense', ['5111', '5112', '5410', '5520']],
    ])
  })

  it('keeps cost leaves for purchase payment and hides duplicate 5210', () => {
    expect(filterPurchaseWithdrawAccountSubjects(rows).map((r) => r.code)).toEqual(['5111', '5112'])
  })

  it('keeps transfer accounts only for transfer picker', () => {
    expect(filterTransferWithdrawAccountSubjects(rows).map((r) => r.code)).toEqual(['1110'])
  })

  it('keeps asset accounts only for fixed-asset picker', () => {
    expect(filterFixedAssetAccountSubjects(rows).map((r) => r.code)).toEqual(['1490', '1460'])
  })
})
