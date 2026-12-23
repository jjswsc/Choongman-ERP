import { describe, expect, it } from 'vitest'
import { filterSalesBonusStoreOptions, salesBonusStoreAllowed } from '@/lib/sales-bonus/store-scope'

describe('sales bonus store scope', () => {
  it('lets HQ see every store', () => {
    expect(
      salesBonusStoreAllowed({ role: 'officer', store: 'Office' }, 'Branch A', 'omnifoodtech')
    ).toBe(true)
  })

  it('limits Omni manager to own store', () => {
    const auth = { role: 'manager', store: 'Branch A' }
    expect(salesBonusStoreAllowed(auth, 'Branch A', 'omnifoodtech')).toBe(true)
    expect(salesBonusStoreAllowed(auth, 'Branch B', 'omnifoodtech')).toBe(false)
    expect(filterSalesBonusStoreOptions(['Branch A', 'Branch B'], auth, 'omnifoodtech')).toEqual([
      'Branch A',
    ])
  })

  it('lets Omni franchisee use allowedStores', () => {
    const auth = { role: 'franchisee', store: 'Branch A', allowedStores: ['Branch A', 'Branch B'] }
    expect(salesBonusStoreAllowed(auth, 'Branch B', 'omnifoodtech')).toBe(true)
    expect(salesBonusStoreAllowed(auth, 'Branch C', 'omnifoodtech')).toBe(false)
  })

  it('denies Choongman manager even for own store', () => {
    expect(
      salesBonusStoreAllowed({ role: 'manager', store: 'CM Silom' }, 'CM Silom', 'choongman')
    ).toBe(false)
  })
})
