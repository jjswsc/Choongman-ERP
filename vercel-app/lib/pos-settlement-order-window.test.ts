import { describe, expect, it, vi, beforeEach } from 'vitest'

vi.mock('@/lib/supabase-pgrst204-retry', () => ({
  supabaseSelectFilterAllPagesStrippingUnknownColumns: vi.fn(),
}))

import { supabaseSelectFilterAllPagesStrippingUnknownColumns } from '@/lib/supabase-pgrst204-retry'
import {
  buildPosSettlementOrdersDateFilters,
  fetchMergedPosSettlementOrders,
  isEmptySettlementSecondaryFilter,
  mergeSettlementOrderRowsById,
} from '@/lib/pos-settlement-order-window'

describe('buildPosSettlementOrdersDateFilters', () => {
  it('uses created_at open-day window (cash = sale day)', () => {
    const start = '2026-10-23T22:00:00.000Z'
    const end = '2026-10-24T22:00:00.000Z'
    const { paidAtFilter, nullPaidCreatedFallbackFilter } = buildPosSettlementOrdersDateFilters(
      start,
      end,
      'CM MBK'
    )
    expect(paidAtFilter).toContain('created_at=gte.')
    expect(paidAtFilter).toContain('created_at=lt.')
    expect(paidAtFilter).not.toContain('paid_at=')
    expect(paidAtFilter).toContain('store_code=ilike.')
    expect(nullPaidCreatedFallbackFilter).toContain('id=eq.-1')
    expect(decodeURIComponent(paidAtFilter)).toContain(start)
    expect(decodeURIComponent(paidAtFilter)).toContain(end)
  })
})

describe('mergeSettlementOrderRowsById', () => {
  it('dedupes by id and keeps primary over fallback', () => {
    const merged = mergeSettlementOrderRowsById(
      [
        { id: 1, total: 100 },
        { id: 2, total: 200 },
      ],
      [
        { id: 2, total: 999 },
        { id: 3, total: 300 },
      ]
    )
    expect(merged).toEqual([
      { id: 1, total: 100 },
      { id: 2, total: 200 },
      { id: 3, total: 300 },
    ])
  })

  it('concats when rows have no id', () => {
    const merged = mergeSettlementOrderRowsById([{ total: 1 }], [{ total: 2 }])
    expect(merged).toEqual([{ total: 1 }, { total: 2 }])
  })
})

describe('isEmptySettlementSecondaryFilter', () => {
  it('detects id=eq.-1 empty secondary', () => {
    expect(isEmptySettlementSecondaryFilter('id=eq.-1&store_code=ilike.CM')).toBe(true)
    expect(isEmptySettlementSecondaryFilter('created_at=gte.x')).toBe(false)
  })
})

describe('fetchMergedPosSettlementOrders', () => {
  beforeEach(() => {
    vi.mocked(supabaseSelectFilterAllPagesStrippingUnknownColumns).mockReset()
  })

  it('pages primary with id.asc and skips empty secondary', async () => {
    vi.mocked(supabaseSelectFilterAllPagesStrippingUnknownColumns).mockResolvedValueOnce([
      { id: 203888, payment_cash: 358 },
      { id: 204041, payment_cash: 308 },
    ])
    const rows = await fetchMergedPosSettlementOrders({
      paidAtFilter: 'created_at=gte.a&created_at=lt.b&store_code=ilike.x',
      nullPaidCreatedFallbackFilter: 'id=eq.-1&store_code=ilike.x',
      select: 'id,payment_cash',
      logLabel: 'testSettlement',
    })
    expect(supabaseSelectFilterAllPagesStrippingUnknownColumns).toHaveBeenCalledTimes(1)
    expect(supabaseSelectFilterAllPagesStrippingUnknownColumns).toHaveBeenCalledWith(
      'pos_orders',
      'created_at=gte.a&created_at=lt.b&store_code=ilike.x',
      expect.objectContaining({ order: 'id.asc', select: 'id,payment_cash' }),
      'testSettlementPrimary'
    )
    expect(rows).toEqual([
      { id: 203888, payment_cash: 358 },
      { id: 204041, payment_cash: 308 },
    ])
  })
})
