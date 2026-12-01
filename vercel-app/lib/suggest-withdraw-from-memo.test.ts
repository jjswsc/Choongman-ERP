import { describe, expect, it } from 'vitest'
import { suggestWithdrawFromMemo } from '@/lib/suggest-withdraw-from-memo'

const subjects = [
  { id: 6, code: '5420' },
  { id: 7, code: '5430' },
  { id: 8, code: '5440' },
  { id: 10, code: '1110' },
  { id: 11, code: '5310' },
  { id: 12, code: '5511' },
]

describe('suggestWithdrawFromMemo building utilities', () => {
  it('maps Thai electricity / combined utility memos to 5430 not 5420', () => {
    expect(suggestWithdrawFromMemo('ค่าไฟฟ้า', subjects)?.accountSubjectId).toBe(7)
    expect(suggestWithdrawFromMemo('ค่าแก๊ส,ค่าน้ำประปา,ค่าไฟฟ้า', subjects)?.accountSubjectId).toBe(7)
    expect(suggestWithdrawFromMemo('ค่าแก๊ส,ค่าน้ำประปา,ค่าไฟฟ้า', subjects)?.accountSubjectId).toBe(7)
    expect(suggestWithdrawFromMemo('Utilities July 2026', subjects)?.accountSubjectId).toBe(7)
  })

  it('maps KBANK PAYROLL / Saraly to salary 5310 not transfer 1110', () => {
    const sug = suggestWithdrawFromMemo('การโอนถอน | KBANK PAYROLL Ref M53PUXTN', subjects)
    expect(sug?.category).toBe('expense')
    expect(sug?.accountSubjectId).toBe(11)
    expect(suggestWithdrawFromMemo('Saraly 11-69 S&J', subjects)?.accountSubjectId).toBe(11)
  })

  it('maps bank fee memo to 5511 not 1110', () => {
    const sug = suggestWithdrawFromMemo('ค่าธรรมเนียม | KBANK PAYROLL Ref M53PUXTN', subjects)
    expect(sug?.category).toBe('expense')
    expect(sug?.accountSubjectId).toBe(12)
  })
})
