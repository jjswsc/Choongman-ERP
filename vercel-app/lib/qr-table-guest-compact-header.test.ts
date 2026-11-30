import { describe, expect, it } from 'vitest'
import { isQrGuestCompactHeaderEnabled } from '@/lib/qr-table-guest-compact-header'

describe('isQrGuestCompactHeaderEnabled', () => {
  it('is on for office / HQ aliases only', () => {
    expect(isQrGuestCompactHeaderEnabled('office')).toBe(true)
    expect(isQrGuestCompactHeaderEnabled('Office')).toBe(true)
    expect(isQrGuestCompactHeaderEnabled('CM Office')).toBe(true)
    expect(isQrGuestCompactHeaderEnabled('본사')).toBe(true)
    expect(isQrGuestCompactHeaderEnabled('HQ')).toBe(true)
    expect(isQrGuestCompactHeaderEnabled('오피스')).toBe(true)
  })

  it('stays off for other stores and empty', () => {
    expect(isQrGuestCompactHeaderEnabled('silom')).toBe(false)
    expect(isQrGuestCompactHeaderEnabled('CM Rama2')).toBe(false)
    expect(isQrGuestCompactHeaderEnabled('')).toBe(false)
    expect(isQrGuestCompactHeaderEnabled(null)).toBe(false)
  })
})
