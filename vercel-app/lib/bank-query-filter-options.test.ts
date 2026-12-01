import { describe, expect, it } from 'vitest'
import {
  bankRowMatchesAmountFilter,
  bankRowMatchesKeywordFilter,
  clearAccountSubjectIfNotInOptions,
  resolveBankQueryFilterAccountSubjects,
  resolveBankQueryFilterCategories,
  withSelectedAccountSubjectOption,
} from '@/lib/bank-query-filter-options'

describe('bank-query-filter-options', () => {
  it('lists withdraw categories when trans type is withdraw', () => {
    expect(resolveBankQueryFilterCategories('withdraw')).toContain('expense')
    expect(resolveBankQueryFilterCategories('withdraw')).toContain('tax')
    expect(resolveBankQueryFilterCategories('withdraw')).not.toContain('receivable_receive')
  })

  it('lists deposit categories when trans type is deposit', () => {
    expect(resolveBankQueryFilterCategories('deposit')).toContain('receivable_receive')
    expect(resolveBankQueryFilterCategories('deposit')).toContain('other_income')
    expect(resolveBankQueryFilterCategories('deposit')).toContain('cash_to_bank')
    expect(resolveBankQueryFilterCategories('deposit')).not.toContain('purchase_payment')
  })

  it('returns class 1-5 subjects for expense category filter', () => {
    const rows = resolveBankQueryFilterAccountSubjects({
      filterTransType: 'withdraw',
      filterCategory: 'expense',
      accountSubjectOptions: [
        { id: 1, code: '1110', name: '이체', type: 'transfer', sortOrder: 1 },
        { id: 2, code: '5520', name: '기타경비', type: 'expense', sortOrder: 2 },
        { id: 3, code: '1490', name: '기타유형자산', type: 'asset', sortOrder: 3 },
        { id: 4, code: '2100', name: '매입채무', type: 'liability', sortOrder: 4 },
      ],
      revenueAccountOptions: [],
    })
    expect(rows.map((r) => r.code)).toEqual(['5520', '1490', '2100'])
  })

  it('matches amount filter by absolute value', () => {
    expect(bankRowMatchesAmountFilter(1500.5, '')).toBe(true)
    expect(bankRowMatchesAmountFilter(1500.5, '1500.50')).toBe(true)
    expect(bankRowMatchesAmountFilter(-1500.5, '1,500.5')).toBe(true)
    expect(bankRowMatchesAmountFilter(1500.5, '1501')).toBe(false)
  })

  it('matches keyword filter case-insensitively across haystacks', () => {
    expect(bankRowMatchesKeywordFilter(['Grab Food', 'note'], '')).toBe(true)
    expect(bankRowMatchesKeywordFilter(['Grab Food', 'note'], 'grab')).toBe(true)
    expect(bankRowMatchesKeywordFilter(['Grab Food', 'note'], 'memo')).toBe(false)
  })

  it('prepends orphan current subject so Select value stays valid', () => {
    const expenseOnly = [
      { id: 2, code: '5520', name: '기타', type: 'expense', sortOrder: 2 },
    ]
    const catalog = [
      { id: 1, code: '1110', name: 'Cash', type: 'transfer', sortOrder: 1 },
      ...expenseOnly,
    ]
    const withOrphan = withSelectedAccountSubjectOption(expenseOnly, 1, catalog)
    expect(withOrphan.map((r) => r.code)).toEqual(['1110', '5520'])
    expect(clearAccountSubjectIfNotInOptions({ accountSubjectId: 1, options: expenseOnly })).toBe('')
    expect(clearAccountSubjectIfNotInOptions({ accountSubjectId: 2, options: expenseOnly })).toBe('2')
  })
})
