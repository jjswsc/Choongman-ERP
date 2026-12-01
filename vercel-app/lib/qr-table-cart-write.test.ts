import { describe, expect, it } from 'vitest'
import {
  mergeQrCartItemsForCasWrite,
  qrCartItemsAlreadyContainLines,
  resolveQrCartCasBaseRow,
} from '@/lib/qr-table-cart-write'

describe('resolveQrCartCasBaseRow', () => {
  it('reuses cached order on attempt 0 when ids match', () => {
    const cached = { id: 42, items_json: '[]', updated_at: '2026-12-01 12:00:00' }
    expect(resolveQrCartCasBaseRow({ attempt: 0, billOrderId: 42, cachedOrder: cached })).toBe(cached)
  })

  it('forces re-fetch on retry or id mismatch (concurrent phones)', () => {
    const cached = { id: 42, updated_at: 'a' }
    expect(resolveQrCartCasBaseRow({ attempt: 1, billOrderId: 42, cachedOrder: cached })).toBeNull()
    expect(resolveQrCartCasBaseRow({ attempt: 0, billOrderId: 99, cachedOrder: cached })).toBeNull()
    expect(resolveQrCartCasBaseRow({ attempt: 0, billOrderId: 42, cachedOrder: null })).toBeNull()
  })
})

describe('qrCartItemsAlreadyContainLines', () => {
  it('treats double-submit with same line ids as already applied', () => {
    const lines = [{ id: 'qr-1-10-1-a' }, { id: 'qr-1-11-1-b' }]
    expect(
      qrCartItemsAlreadyContainLines([{ id: 'old' }, { id: 'qr-1-10-1-a' }, { id: 'qr-1-11-1-b' }], lines)
    ).toBe(true)
  })

  it('returns false until every new line id is present', () => {
    expect(
      qrCartItemsAlreadyContainLines([{ id: 'qr-1-10-1-a' }], [{ id: 'qr-1-10-1-a' }, { id: 'qr-1-11-1-b' }])
    ).toBe(false)
  })
})

describe('mergeQrCartItemsForCasWrite', () => {
  it('keeps the other phone lines and appends mine (2-device concurrent)', () => {
    const latest = [
      { id: 'buffet', name: 'entry' },
      { id: 'other-phone-1', name: 'Beef' },
      { id: 'stale-mine', name: 'old' },
    ]
    const mine = [
      { id: 'stale-mine', name: 'Coke' },
      { id: 'mine-2', name: 'Soup' },
    ]
    expect(mergeQrCartItemsForCasWrite(latest, mine)).toEqual([
      { id: 'buffet', name: 'entry' },
      { id: 'other-phone-1', name: 'Beef' },
      { id: 'stale-mine', name: 'Coke' },
      { id: 'mine-2', name: 'Soup' },
    ])
  })
})
