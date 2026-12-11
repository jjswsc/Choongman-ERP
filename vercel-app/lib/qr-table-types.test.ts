import { describe, expect, it } from 'vitest'
import {
  defaultQrOrderStoreSettings,
  isEmptyQrTableShellOrder,
  mergeQrHiddenMenuIds,
  normalizeQrHiddenMenuIds,
} from '@/lib/qr-table-types'

describe('isEmptyQrTableShellOrder', () => {
  const base = { memo: '[QR Table] à la carte / 2pax', status: 'pending', items: [], paymentsSum: 0 }

  it('treats a QR-opened order with no lines and no payment as an empty table', () => {
    expect(isEmptyQrTableShellOrder(base)).toBe(true)
    expect(isEmptyQrTableShellOrder({ ...base, memo: '', createdBy: 'qr_table:12' })).toBe(true)
    expect(isEmptyQrTableShellOrder({ ...base, items: [{ cancelledAt: '2026-12-11 20:00:00' }] })).toBe(true)
  })

  it('keeps tables with live lines, payment, buffet entry or non-QR orders occupied', () => {
    expect(isEmptyQrTableShellOrder({ ...base, items: [{}] })).toBe(false)
    expect(isEmptyQrTableShellOrder({ ...base, paymentsSum: 100 })).toBe(false)
    expect(isEmptyQrTableShellOrder({ ...base, status: 'paid' })).toBe(false)
    expect(isEmptyQrTableShellOrder({ ...base, memo: 'walk-in' })).toBe(false)
  })
})

describe('normalizeQrHiddenMenuIds', () => {
  it('accepts arrays from PostgREST bigint[] and dedupes/sorts', () => {
    expect(normalizeQrHiddenMenuIds([12, '5', 12, 0, -1, 'x', 3.7])).toEqual([3, 5, 12])
  })

  it('accepts JSON and postgres array literals', () => {
    expect(normalizeQrHiddenMenuIds('[7,2]')).toEqual([2, 7])
    expect(normalizeQrHiddenMenuIds('{9,4}')).toEqual([4, 9])
  })

  it('returns empty for null/blank/garbage', () => {
    expect(normalizeQrHiddenMenuIds(null)).toEqual([])
    expect(normalizeQrHiddenMenuIds(undefined)).toEqual([])
    expect(normalizeQrHiddenMenuIds('')).toEqual([])
    expect(normalizeQrHiddenMenuIds('[bad')).toEqual([])
    expect(normalizeQrHiddenMenuIds({})).toEqual([])
  })

  it('defaults to no hidden menus', () => {
    expect(defaultQrOrderStoreSettings('S1').hiddenMenuIds).toEqual([])
  })
})

describe('mergeQrHiddenMenuIds', () => {
  it('adds hide ids and keeps store-only hidden menus', () => {
    expect(mergeQrHiddenMenuIds([9], [3, 5], [])).toEqual([3, 5, 9])
  })

  it('removes show ids even if already hidden in that store', () => {
    expect(mergeQrHiddenMenuIds([3, 9], [5], [3])).toEqual([5, 9])
  })

  it('show wins when the same id is in both lists', () => {
    expect(mergeQrHiddenMenuIds([], [4], [4])).toEqual([])
  })
})
