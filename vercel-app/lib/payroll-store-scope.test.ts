import { describe, expect, it } from 'vitest'
import { isPayrollStoreScopedRole, canEditPayrollRules, canViewAllPayrollStores } from '@/lib/permissions'
import { resolveScopedPayrollStoreFilter } from '@/lib/payroll-store-scope'

describe('payroll store scope', () => {
  it('locks Omni manager and franchisee to own store', () => {
    expect(isPayrollStoreScopedRole('manager')).toBe(true)
    expect(isPayrollStoreScopedRole('franchisee')).toBe(true)
    expect(canViewAllPayrollStores('manager')).toBe(false)
    expect(canViewAllPayrollStores('officer')).toBe(true)
    expect(canEditPayrollRules('manager')).toBe(false)
    expect(canEditPayrollRules('officer')).toBe(true)
  })

  it('rewrites All to the manager store and rejects other stores', () => {
    expect(
      resolveScopedPayrollStoreFilter(
        { role: 'manager', store: '1001' },
        'All'
      )
    ).toEqual({ ok: true, storeFilter: '1001' })
    expect(
      resolveScopedPayrollStoreFilter(
        { role: 'Manager', store: '1001' },
        '1002'
      )
    ).toEqual({ ok: false })
    expect(
      resolveScopedPayrollStoreFilter(
        { role: 'officer', store: 'Office' },
        'All'
      )
    ).toEqual({ ok: true, storeFilter: '' })
  })
})
