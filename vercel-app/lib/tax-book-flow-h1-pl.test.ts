import { describe, expect, it } from 'vitest'
import {
  buildFlowH1TaxPlLines,
  flowH1PlNetIncomeFromLines,
  parseFlowIncomeStatementH1,
  reverseTaxJournalLines,
} from './tax-book-flow-h1-pl'
import { taxJournalBalanced } from './tax-book'

describe('tax-book-flow-h1-pl', () => {
  it('parses Flow IS totals and balances to NI', () => {
    const rows = [
      ['งบกำไรขาดทุน'],
      ['รวมรายได้สุทธิ', null, null, null, null, 1000],
      ['รวมรายได้อื่น', null, null, null, null, 50],
      ['รวมต้นทุนขายสุทธิ', null, null, null, null, 400],
      ['รวมค่าใช้จ่ายในการขาย', null, null, null, null, 10],
      ['รวมค่าใช้จ่ายในการบริหาร', null, null, null, null, 200],
      ['รวมค่าใช้จ่ายอื่น', null, null, null, null, 20],
      ['กำไร(ขาดทุน) สุทธิ', null, null, null, null, 420],
    ]
    const pl = parseFlowIncomeStatementH1(rows)
    expect(pl).toEqual({
      netSales: 1000,
      otherIncome: 50,
      costOfSales: 400,
      sellingAdminOther: 230,
      depreciation: 0,
      netIncome: 420,
    })
    const lines = buildFlowH1TaxPlLines(pl!)
    expect(taxJournalBalanced(lines)).toBe(true)
    expect(flowH1PlNetIncomeFromLines(lines)).toBe(420)
    const rev = reverseTaxJournalLines(lines)
    expect(taxJournalBalanced(rev)).toBe(true)
    expect(flowH1PlNetIncomeFromLines(rev)).toBe(-420)
  })

  it('handles net loss', () => {
    const pl = {
      netSales: 100,
      otherIncome: 0,
      costOfSales: 40,
      sellingAdminOther: 90,
      depreciation: 0,
      netIncome: -30,
    }
    const lines = buildFlowH1TaxPlLines(pl)
    expect(flowH1PlNetIncomeFromLines(lines)).toBe(-30)
    // 미마감 손익: 손실이면 3120 대변 플러그(손익계정과 순자본 효과 상쇄)
    expect(lines.find((l) => l.accountCode === '3120')?.side).toBe('credit')
  })
})
