import { describe, expect, it } from 'vitest'
import {
  decodeStoreMonthBucketKey,
  listPosSalesMonthSpans,
  mergeStoreMonthChannelParts,
} from '@/lib/pos-sales-store-month-channel'
import { mapAnalyticsAggToStoreMonthChannelResults } from '@/lib/pos-sales-analytics-rpc-map'

describe('listPosSalesMonthSpans', () => {
  it('splits a full year into 12 business months', () => {
    const spans = listPosSalesMonthSpans('2026-01-01', '2026-12-31')
    expect(spans).toHaveLength(12)
    expect(spans[0]).toEqual({ month: '2026-01', startStr: '2026-01-01', endStr: '2026-01-31' })
    expect(spans[11]).toEqual({ month: '2026-12', startStr: '2026-12-01', endStr: '2026-12-31' })
  })

  it('clips the first and last month to the selected range', () => {
    expect(listPosSalesMonthSpans('2026-01-15', '2026-03-10')).toEqual([
      { month: '2026-01', startStr: '2026-01-15', endStr: '2026-01-31' },
      { month: '2026-02', startStr: '2026-02-01', endStr: '2026-02-28' },
      { month: '2026-03', startStr: '2026-03-01', endStr: '2026-03-10' },
    ])
  })
})

describe('mapAnalyticsAggToStoreMonthChannelResults', () => {
  it('rolls hall, takeout, and delivery apps into one store-month row', () => {
    const rows = mapAnalyticsAggToStoreMonthChannelResults([
      { bucket_key: '2026-01\tCM Silom', bucket_key2: 'ch:dine_in', total: 100 },
      { bucket_key: '2026-01\tCM Silom', bucket_key2: 'ch:takeout', total: 20 },
      { bucket_key: '2026-01\tCM Silom', bucket_key2: 'plat:grab', total: 40 },
      { bucket_key: '2026-01\tCM Silom', bucket_key2: 'plat:lineman', total: 10 },
      { bucket_key: '2026-02\tCM Silom', bucket_key2: 'ch:dine_in', total: 80 },
    ])
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      month: '2026-01',
      dineIn: 100,
      takeout: 20,
      delivery: 50,
      total: 170,
    })
    expect(rows[0]?.platforms).toEqual([
      { code: 'grab', sales: 40 },
      { code: 'lineman', sales: 10 },
    ])
    expect(decodeStoreMonthBucketKey('2026-01\tCM Silom')).toEqual({
      month: '2026-01',
      storeName: 'CM Silom',
    })
  })
})

describe('mergeStoreMonthChannelParts', () => {
  it('combines monthly channel and platform slices', () => {
    const rows = mergeStoreMonthChannelParts([
      {
        month: '2026-01',
        channel: [{ storeName: 's1', dineIn: 10, takeout: 2, delivery: 8 }],
        platforms: [
          {
            storeName: 's1',
            platforms: [{ code: 'grab', sales: 8 }],
            deliveryTotal: 8,
          },
        ],
      },
    ])
    expect(rows).toEqual([
      {
        month: '2026-01',
        storeName: 's1',
        dineIn: 10,
        takeout: 2,
        delivery: 8,
        total: 20,
        platforms: [{ code: 'grab', sales: 8 }],
      },
    ])
  })
})
