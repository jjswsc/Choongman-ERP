/**
 * 매출 분석 API - 오프라인 시 캐시 사용, 온라인 시 API 호출 후 캐시 저장
 * POS 매출 관리에서 인터넷 유무와 관계없이 동일 화면 표시
 */

import { isOnline } from './network'
import { getFromCache, setCache, cacheKeyAnalytics } from './cache'

/** 온라인데 조회가 실패했고 이 조건의 캐시도 없으면, 빈 배열을 성공(매출 0)처럼 돌려주지 않는다. */
function cachedOrRethrow<T>(cached: T | null | undefined, err: unknown): T {
  if (cached != null) return cached
  throw err instanceof Error ? err : new Error('매출 집계를 가져오지 못했습니다.')
}
import {
  getPosSalesFilterOptions,
  getPosSalesByPeriod,
  getPosSalesByDeliveryApp,
  getPosSalesByChannel,
  getPosSalesByMenu,
  getPosSalesByPromo,
  type PosSalesByPromoResult,
  getPosSalesByPayment,
  getPosSalesByPaymentBreakdown,
  type PosSalesPaymentBreakdown,
  getPosSalesByStore,
  getPosSalesByStoreChannel,
  getPosSalesByStoreDeliveryPlatform,
  getPosSalesByStoreMonthChannel,
  type PosSalesByPeriodResult,
  type PosSalesPeriodRow,
  type PosSalesStoreDeliveryPlatformRow,
  type PosSalesStoreMonthChannelRow,
} from '@/lib/api-client'

export async function getPosSalesFilterOptionsWithCache(params: {
  startStr: string
  endStr: string
}) {
  const key = cacheKeyAnalytics('posOptions', { ...params })
  if (isOnline()) {
    try {
      const data = await getPosSalesFilterOptions(params)
      await setCache('pos_sales_cache', key, data)
      return data
    } catch {
      const cached = await getFromCache<{ posOptions: string[] }>(
        'pos_sales_cache',
        key
      )
      return cached ?? { posOptions: [] }
    }
  }
  const cached = await getFromCache<{ posOptions: string[] }>(
    'pos_sales_cache',
    key
  )
  return cached ?? { posOptions: [] }
}

export async function getPosSalesByPeriodWithCache(params: {
  startStr: string
  endStr: string
  groupBy: 'year' | 'month' | 'week' | 'day' | 'dow' | 'hour'
  pos?: string
  stores?: string[]
  orderTypes?: string[]
  daysOfWeek?: number[]
  splitByStore?: boolean
}) {
  const key = cacheKeyAnalytics('period', {
    ...params,
    groupBy: params.groupBy,
    pos: params.pos ?? '',
    stores: (params.stores ?? []).slice().sort().join(','),
    orderTypes: (params.orderTypes ?? []).slice().sort().join(','),
    daysOfWeek: (params.daysOfWeek ?? []).slice().sort((a, b) => a - b).join(','),
    splitByStore: params.splitByStore ? '1' : '',
  })
  if (isOnline()) {
    try {
      const data = await getPosSalesByPeriod(params)
      await setCache('pos_sales_cache', key, data)
      return data
    } catch (err) {
      const cached = await getFromCache<unknown>('pos_sales_cache', key)
      if (Array.isArray(cached))
        return { kind: 'aggregate' as const, rows: cached as PosSalesPeriodRow[], truncated: false }
      if (cached != null) return cached as PosSalesByPeriodResult
      throw err instanceof Error ? err : new Error('매출 집계를 가져오지 못했습니다.')
    }
  }
  const cached = await getFromCache<unknown>('pos_sales_cache', key)
  if (Array.isArray(cached))
    return { kind: 'aggregate' as const, rows: cached as PosSalesPeriodRow[], truncated: false }
  const typed = cached as PosSalesByPeriodResult | null
  return typed ?? { kind: 'aggregate' as const, rows: [], truncated: false }
}

export async function getPosSalesByDeliveryAppWithCache(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  orderTypes?: string[]
}) {
  const key = cacheKeyAnalytics('delivery', {
    ...params,
    pos: params.pos ?? '',
    stores: (params.stores ?? []).slice().sort().join(','),
    orderTypes: (params.orderTypes ?? []).slice().sort().join(','),
  })
  if (isOnline()) {
    try {
      const data = await getPosSalesByDeliveryApp(params)
      await setCache('pos_sales_cache', key, data)
      return data
    } catch (err) {
      const cached = await getFromCache<{
        items: {
          channelKey: string
          sales: number
          pct: number
          platforms?: { code: string; sales: number; pct: number }[]
        }[]
        total: number
      }>('pos_sales_cache', key)
      return cachedOrRethrow(cached, err)
    }
  }
  const cached = await getFromCache<{
    items: {
      channelKey: string
      sales: number
      pct: number
      platforms?: { code: string; sales: number; pct: number }[]
    }[]
    total: number
  }>('pos_sales_cache', key)
  return cached ?? { items: [], total: 0 }
}

export async function getPosSalesByChannelWithCache(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  orderTypes?: string[]
}) {
  const key = cacheKeyAnalytics('channel', {
    ...params,
    pos: params.pos ?? '',
    stores: (params.stores ?? []).slice().sort().join(','),
    orderTypes: (params.orderTypes ?? []).slice().sort().join(','),
  })
  if (isOnline()) {
    try {
      const data = await getPosSalesByChannel(params)
      await setCache('pos_sales_cache', key, data)
      return data
    } catch (err) {
      const cached = await getFromCache<
        { channelKey: string; sales: number }[]
      >('pos_sales_cache', key)
      return cachedOrRethrow(cached, err)
    }
  }
  const cached = await getFromCache<
    { channelKey: string; sales: number }[]
  >('pos_sales_cache', key)
  return cached ?? []
}

export async function getPosSalesByMenuWithCache(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  search?: string
  searchMode?: 'or' | 'and'
  orderTypes?: string[]
}) {
  const key = cacheKeyAnalytics('menu', {
    ...params,
    search: params.search ?? '',
    searchMode: params.searchMode ?? 'or',
    stores: (params.stores ?? []).slice().sort().join(','),
    orderTypes: (params.orderTypes ?? []).slice().sort().join(','),
  })
  if (isOnline()) {
    try {
      const data = await getPosSalesByMenu(params)
      await setCache('pos_sales_cache', key, data)
      return data
    } catch (err) {
      const cached = await getFromCache<
        { name: string; qty: number; sales: number }[]
      >('pos_sales_cache', key)
      return cachedOrRethrow(cached, err)
    }
  }
  const cached = await getFromCache<
    { name: string; qty: number; sales: number }[]
  >('pos_sales_cache', key)
  return cached ?? []
}

export async function getPosSalesByPromoWithCache(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  search?: string
  searchMode?: 'or' | 'and'
  orderTypes?: string[]
}): Promise<PosSalesByPromoResult> {
  const empty: PosSalesByPromoResult = {
    rows: [],
    totals: {
      qty: 0,
      saleAmount: 0,
      regularAmount: 0,
      bundleDiscount: 0,
      paymentDiscount: 0,
      totalDiscount: 0,
      periodGrossSales: 0,
      periodOrderCount: 0,
      promoLineSaleSharePct: 0,
      bundleDiscountPctOfGross: 0,
      paymentDiscountPctOfGross: 0,
      totalDiscountPctOfGross: 0,
      estimatedLineQty: 0,
      unresolvedLineQty: 0,
    },
    byKind: [],
    payment: {
      rows: [],
      totals: {
        discountAmount: 0,
        orderCountWithDiscount: 0,
        periodGrossSales: 0,
        periodOrderCount: 0,
        discountPctOfGross: 0,
      },
      byKind: [],
    },
    combined: {
      totals: {
        periodGrossSales: 0,
        periodOrderCount: 0,
        bundleDiscount: 0,
        paymentDiscount: 0,
        totalDiscount: 0,
        bundleDiscountPctOfGross: 0,
        paymentDiscountPctOfGross: 0,
        totalDiscountPctOfGross: 0,
        promoLineSaleSharePct: 0,
        promoLineSaleAmount: 0,
        paymentOrderSharePct: 0,
      },
      byKind: [],
    },
    truncated: false,
  }
  const key = cacheKeyAnalytics('promoBundle', {
    ...params,
    search: params.search ?? '',
    searchMode: params.searchMode ?? 'or',
    stores: (params.stores ?? []).slice().sort().join(','),
    orderTypes: (params.orderTypes ?? []).slice().sort().join(','),
  })
  if (isOnline()) {
    try {
      const data = await getPosSalesByPromo(params)
      await setCache('pos_sales_cache', key, data)
      return data
    } catch (err) {
      const cached = await getFromCache<PosSalesByPromoResult>('pos_sales_cache', key)
      return cachedOrRethrow(cached, err)
    }
  }
  const cached = await getFromCache<PosSalesByPromoResult>('pos_sales_cache', key)
  return cached ?? empty
}

export async function getPosSalesByPaymentWithCache(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  orderTypes?: string[]
}) {
  const key = cacheKeyAnalytics('payment', {
    ...params,
    pos: params.pos ?? '',
    stores: (params.stores ?? []).slice().sort().join(','),
    orderTypes: (params.orderTypes ?? []).slice().sort().join(','),
  })
  if (isOnline()) {
    try {
      const data = await getPosSalesByPayment(params)
      await setCache('pos_sales_cache', key, data)
      return data
    } catch (err) {
      const cached = await getFromCache<
        { paymentKey: string; sales: number }[]
      >('pos_sales_cache', key)
      return cachedOrRethrow(cached, err)
    }
  }
  const cached = await getFromCache<
    { paymentKey: string; sales: number }[]
  >('pos_sales_cache', key)
  return cached ?? []
}

export async function getPosSalesByPaymentBreakdownWithCache(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  orderTypes?: string[]
}): Promise<PosSalesPaymentBreakdown> {
  const empty: PosSalesPaymentBreakdown = {
    deliveryByChannel: [],
    deliveryTotal: 0,
    creditByChannel: [],
    creditTotal: 0,
    summary: [],
  }
  const key = cacheKeyAnalytics('payment_breakdown', {
    ...params,
    pos: params.pos ?? '',
    stores: (params.stores ?? []).slice().sort().join(','),
    orderTypes: (params.orderTypes ?? []).slice().sort().join(','),
  })
  if (isOnline()) {
    try {
      const data = await getPosSalesByPaymentBreakdown(params)
      await setCache('pos_sales_cache', key, data)
      return data
    } catch (err) {
      const cached = await getFromCache<PosSalesPaymentBreakdown>('pos_sales_cache', key)
      return cachedOrRethrow(cached, err)
    }
  }
  const cached = await getFromCache<PosSalesPaymentBreakdown>('pos_sales_cache', key)
  return cached ?? empty
}

export async function getPosSalesByStoreWithCache(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  orderTypes?: string[]
}) {
  const key = cacheKeyAnalytics('store', {
    ...params,
    pos: params.pos ?? '',
    stores: (params.stores ?? []).slice().sort().join(','),
    orderTypes: (params.orderTypes ?? []).slice().sort().join(','),
  })
  if (isOnline()) {
    try {
      const data = await getPosSalesByStore(params)
      await setCache('pos_sales_cache', key, data)
      return data
    } catch (err) {
      const cached = await getFromCache<
        {
          storeName: string
          count: number
          subtotal: number
          vat: number
          discount?: number
          service?: number
          total: number
          guestSum?: number
          dineInOrderCount?: number
          dineInTotal?: number
          dineInGuestSum?: number
          salesPerDineInOrder?: number
          salesPerGuest?: number
          salesPerOrder?: number
        }[]
      >('pos_sales_cache', key)
      return cachedOrRethrow(cached, err)
    }
  }
  const cached = await getFromCache<
    {
      storeName: string
      count: number
      subtotal: number
      vat: number
      discount?: number
      service?: number
      total: number
      guestSum?: number
      dineInOrderCount?: number
      dineInTotal?: number
      dineInGuestSum?: number
      salesPerDineInOrder?: number
      salesPerGuest?: number
      salesPerOrder?: number
    }[]
  >('pos_sales_cache', key)
  return cached ?? []
}

export async function getPosSalesByStoreChannelWithCache(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  orderTypes?: string[]
}) {
  const key = cacheKeyAnalytics('store_channel', {
    ...params,
    pos: params.pos ?? '',
    stores: (params.stores ?? []).slice().sort().join(','),
    orderTypes: (params.orderTypes ?? []).slice().sort().join(','),
  })
  if (isOnline()) {
    try {
      const data = await getPosSalesByStoreChannel(params)
      await setCache('pos_sales_cache', key, data)
      return data
    } catch (err) {
      const cached = await getFromCache<
        { storeName: string; dineIn: number; takeout: number; delivery: number }[]
      >('pos_sales_cache', key)
      return cachedOrRethrow(cached, err)
    }
  }
  const cached = await getFromCache<
    { storeName: string; dineIn: number; takeout: number; delivery: number }[]
  >('pos_sales_cache', key)
  return cached ?? []
}

export async function getPosSalesByStoreDeliveryPlatformWithCache(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  orderTypes?: string[]
}): Promise<PosSalesStoreDeliveryPlatformRow[]> {
  const key = cacheKeyAnalytics('store_delivery_platform', {
    ...params,
    pos: params.pos ?? '',
    stores: (params.stores ?? []).slice().sort().join(','),
    orderTypes: (params.orderTypes ?? []).slice().sort().join(','),
  })
  if (isOnline()) {
    try {
      const data = await getPosSalesByStoreDeliveryPlatform(params)
      await setCache('pos_sales_cache', key, data)
      return data
    } catch (err) {
      const cached = await getFromCache<PosSalesStoreDeliveryPlatformRow[]>('pos_sales_cache', key)
      return cachedOrRethrow(cached, err)
    }
  }
  const cached = await getFromCache<PosSalesStoreDeliveryPlatformRow[]>('pos_sales_cache', key)
  return cached ?? []
}

export async function getPosSalesByStoreMonthChannelWithCache(params: {
  startStr: string
  endStr: string
  pos?: string
  stores?: string[]
  orderTypes?: string[]
}): Promise<PosSalesStoreMonthChannelRow[]> {
  const key = cacheKeyAnalytics('store_month_channel', {
    ...params,
    pos: params.pos ?? '',
    stores: (params.stores ?? []).slice().sort().join(','),
    orderTypes: (params.orderTypes ?? []).slice().sort().join(','),
  })
  if (isOnline()) {
    try {
      const data = await getPosSalesByStoreMonthChannel(params)
      await setCache('pos_sales_cache', key, data)
      return data
    } catch (err) {
      const cached = await getFromCache<PosSalesStoreMonthChannelRow[]>('pos_sales_cache', key)
      return cachedOrRethrow(cached, err)
    }
  }
  const cached = await getFromCache<PosSalesStoreMonthChannelRow[]>('pos_sales_cache', key)
  return cached ?? []
}
