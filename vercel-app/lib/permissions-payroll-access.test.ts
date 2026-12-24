import { describe, expect, it } from 'vitest'
import {
  canAccessAdminPayroll,
  canAccessSalesBonus,
  canManagerAccessPath,
  canViewEmployeePayrollFields,
} from '@/lib/permissions'

describe('canAccessAdminPayroll', () => {
  it('allows office, accounting, and supervisor', () => {
    expect(canAccessAdminPayroll('director')).toBe(true)
    expect(canAccessAdminPayroll('officer')).toBe(true)
    expect(canAccessAdminPayroll('accounting')).toBe(true)
    expect(canAccessAdminPayroll('회계')).toBe(true)
    expect(canAccessAdminPayroll('supervisor')).toBe(true)
    expect(canAccessAdminPayroll('Supervisor')).toBe(true)
  })

  it('denies store manager and franchisee on Choongman', () => {
    expect(canAccessAdminPayroll('manager', 'choongman')).toBe(false)
    expect(canAccessAdminPayroll('Manager', 'choongman')).toBe(false)
    expect(canAccessAdminPayroll('franchisee', 'choongman')).toBe(false)
    expect(canAccessAdminPayroll('staff', 'choongman')).toBe(false)
  })

  it('allows Omni franchisee always', () => {
    expect(canAccessAdminPayroll('franchisee', 'omnifoodtech')).toBe(true)
    expect(canViewEmployeePayrollFields('franchisee', 'omnifoodtech')).toBe(true)
  })

  it('allows Omni manager payroll without a store flag', () => {
    expect(canAccessAdminPayroll('manager', 'omnifoodtech')).toBe(true)
    expect(canAccessAdminPayroll('Manager', 'omnifoodtech')).toBe(true)
    expect(canViewEmployeePayrollFields('manager', 'omnifoodtech')).toBe(true)
  })
})

describe('canAccessSalesBonus', () => {
  it('allows office, accounting, and supervisor', () => {
    expect(canAccessSalesBonus('officer')).toBe(true)
    expect(canAccessSalesBonus('accounting')).toBe(true)
    expect(canAccessSalesBonus('supervisor')).toBe(true)
  })

  it('denies Choongman store manager and franchisee', () => {
    expect(canAccessSalesBonus('manager', 'choongman')).toBe(false)
    expect(canAccessSalesBonus('franchisee', 'choongman')).toBe(false)
  })

  it('allows Omni manager and franchisee without payroll flag', () => {
    expect(canAccessSalesBonus('manager', 'omnifoodtech')).toBe(true)
    expect(canAccessSalesBonus('franchisee', 'omnifoodtech')).toBe(true)
  })
})

describe('canManagerAccessPath payroll', () => {
  it('blocks manager path /admin/payroll on Choongman', () => {
    expect(canManagerAccessPath('/admin/payroll', 'choongman', { role: 'manager' })).toBe(false)
    expect(canManagerAccessPath('/admin/payroll/', 'choongman', { role: 'franchisee' })).toBe(
      false
    )
    expect(canManagerAccessPath('/admin/employees')).toBe(true)
  })

  it('allows Omni franchisee payroll path', () => {
    expect(
      canManagerAccessPath('/admin/payroll', 'omnifoodtech', { role: 'franchisee' })
    ).toBe(true)
  })

  it('allows Omni manager payroll path', () => {
    expect(canManagerAccessPath('/admin/payroll', 'omnifoodtech', { role: 'manager' })).toBe(
      true
    )
  })

  it('allows Omni manager and franchisee sales bonus path without payroll flag', () => {
    expect(canManagerAccessPath('/admin/hr-sales-bonus', 'omnifoodtech', { role: 'manager' })).toBe(
      true
    )
    expect(
      canManagerAccessPath('/admin/hr-sales-bonus', 'omnifoodtech', { role: 'franchisee' })
    ).toBe(true)
  })

  it('blocks Choongman manager sales bonus path', () => {
    expect(canManagerAccessPath('/admin/hr-sales-bonus', 'choongman', { role: 'manager' })).toBe(
      false
    )
  })
})
