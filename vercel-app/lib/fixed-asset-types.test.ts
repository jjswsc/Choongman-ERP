import { describe, expect, it } from 'vitest'
import {
  buildDepreciationSchedule,
  getFixedAssetType,
  proRateMonthAmount,
  straightLineDepreciationRatePct,
  usefulLifeYearsToMonths,
} from './fixed-asset-types'
import { buildExtendedTrialBalance, classifyTrialAccount } from './tax-book-trial-extended'

describe('fixed asset types', () => {
  it('maps office equipment to 1461/1470', () => {
    const t = getFixedAssetType('office_equipment')
    expect(t.assetAccountCode).toBe('1461')
    expect(t.accumDepAccountCode).toBe('1470')
    expect(t.defaultUsefulLifeYears).toBe(5)
  })

  it('maps building improvements to 1464/1474', () => {
    const t = getFixedAssetType('building_improvements')
    expect(t.assetAccountCode).toBe('1464')
    expect(t.accumDepAccountCode).toBe('1474')
    expect(t.defaultUsefulLifeYears).toBe(10)
  })

  it('computes rate from years', () => {
    expect(straightLineDepreciationRatePct(5)).toBe(20)
    expect(usefulLifeYearsToMonths(5)).toBe(60)
  })

  it('pro-rates first month from ready date', () => {
    // Nov 2026 has 30 days; ready on day 16 → 15 days
    const amt = proRateMonthAmount(3000, '2026-11-16', '2026-11')
    expect(amt).toBe(1500)
  })

  it('builds full schedule with NBV', () => {
    const sch = buildDepreciationSchedule({
      acquisitionCost: 12000,
      residualRate: 0,
      usefulLifeMonths: 12,
      readyToUseDate: '2026-01-01',
    })
    expect(sch.rows).toHaveLength(12)
    expect(sch.rows[11].nbv).toBeLessThanOrEqual(0.05)
  })
})

describe('extended trial balance', () => {
  it('splits begin / period / end and groups sections', () => {
    const result = buildExtendedTrialBalance({
      beginLines: [
        { account_code: '1010', account_name: 'Cash', side: 'debit', amount: 1000 },
        { account_code: '2110', account_name: 'AP', side: 'credit', amount: 1000 },
      ],
      periodLines: [
        { account_code: '1010', side: 'debit', amount: 500 },
        { account_code: '1010', side: 'credit', amount: 200 },
        { account_code: '2110', side: 'credit', amount: 300 },
      ],
      subjectTypeByCode: { '1010': 'asset', '2110': 'liability' },
    })
    expect(classifyTrialAccount('1010', 'asset')).toBe('assets')
    const cash = result.flatRows.find((r) => r.accountCode === '1010')!
    expect(cash.beginDebit).toBe(1000)
    expect(cash.periodDebit).toBe(500)
    expect(cash.periodCredit).toBe(200)
    expect(cash.endDebit).toBe(1300)
    expect(result.balanceChecks.period.balanced).toBe(true)
    expect(result.sections.some((s) => s.section === 'assets')).toBe(true)
  })
})
