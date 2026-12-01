import { describe, expect, it } from 'vitest'
import {
  FY2027_ACCOUNTING_ACTIVATE_FROM,
  FY2027_COA_DRAFT,
  FY2027_EXPENSE_SHORTCUTS,
  bangkokDateGteActivateFrom,
  fy2027CoaRowsForSeed,
} from './fy2027-accounting-presets'

describe('fy2027 accounting presets', () => {
  it('has unique COA codes and shortcut codes that exist in draft', () => {
    const codes = FY2027_COA_DRAFT.map((r) => r.code)
    expect(new Set(codes).size).toBe(codes.length)
    const byCode = new Set(codes)
    for (const s of FY2027_EXPENSE_SHORTCUTS) {
      expect(byCode.has(s.accountSubjectCode)).toBe(true)
    }
  })

  it('seeds only new/clarify rows', () => {
    const seed = fy2027CoaRowsForSeed().map((r) => r.code)
    expect(seed).toEqual(expect.arrayContaining(['1161', '1162', '5491', '5511']))
    expect(seed).not.toContain('5410')
  })

  it('activate-from gate', () => {
    expect(FY2027_ACCOUNTING_ACTIVATE_FROM).toBe('2027-01-01')
    expect(bangkokDateGteActivateFrom('2026-12-31')).toBe(false)
    expect(bangkokDateGteActivateFrom('2027-01-01')).toBe(true)
  })
})
