import { describe, expect, it } from 'vitest'
import { isQrGuestCompactHeaderEnabled } from '@/lib/qr-table-guest-compact-header'

describe('isQrGuestCompactHeaderEnabled', () => {
  it('is on for every store, including ones outside the office pilot', () => {
    expect(isQrGuestCompactHeaderEnabled('office')).toBe(true)
    expect(isQrGuestCompactHeaderEnabled('Office')).toBe(true)
    expect(isQrGuestCompactHeaderEnabled('본사')).toBe(true)
    expect(isQrGuestCompactHeaderEnabled('HQ')).toBe(true)
    expect(isQrGuestCompactHeaderEnabled('silom')).toBe(true)
    expect(isQrGuestCompactHeaderEnabled('CM Rama2')).toBe(true)
    expect(isQrGuestCompactHeaderEnabled('')).toBe(true)
    expect(isQrGuestCompactHeaderEnabled(null)).toBe(true)
  })
})
