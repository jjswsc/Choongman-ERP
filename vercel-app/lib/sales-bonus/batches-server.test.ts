import { describe, expect, it } from 'vitest'
import {
  buildSalesBonusPayeeCode,
  defaultSalesBonusPayDate,
  linePayableAmount,
} from './batches-server'
import { mergePayrollAndSalesBonusIncome } from './tax-by-pay-month'

describe('sales bonus batches helpers', () => {
  it('builds unique payee codes', () => {
    expect(buildSalesBonusPayeeCode('2026-11', 'CM Silom', 12, 'A')).toBe(
      'sales-bonus-2026-11-CM_Silom-id12::wm::expense'
    )
  })

  it('defaults pay date to next month day 5', () => {
    expect(defaultSalesBonusPayDate('2026-11', 5)).toBe('2026-12-05')
  })

  it('uses edited amount when set', () => {
    expect(linePayableAmount({ final_amount: 1000, edited_amount: 800 })).toBe(800)
    expect(linePayableAmount({ final_amount: 1000, edited_amount: null })).toBe(1000)
  })

  it('merges sales bonus into pay-month income map', () => {
    const map = mergePayrollAndSalesBonusIncome({
      payrollGrossByEmployeeId: new Map([[1, 10000]]),
      salesBonusRows: [
        { employeeId: 1, employeeName: 'A', storeCode: 'S', amount: 500 },
        { employeeId: 2, employeeName: 'B', storeCode: 'S', amount: 300 },
      ],
    })
    expect(map.get(1)).toBe(10500)
    expect(map.get(2)).toBe(300)
  })
})
