import 'server-only'

import type { NextRequest } from 'next/server'
import { normalizePosOrderTypeKey, type PosOrderTypeValue } from '@/lib/pos-sales-order-type-filter'
import {
  fetchPosSalesOrdersForBusinessRange,
  POS_SALES_DELIVERY_ROW_SELECT,
} from '@/lib/pos-sales-fetch-rows'
import { groupPosSalesRowsByCanonicalStore } from '@/lib/pos-sales-period-aggregate'
import { resolveOrderDeliveryAppCode } from '@/lib/pos-delivery-order-meta'
import { mapWithConcurrency } from '@/lib/map-with-concurrency'
import {
  tryFetchPosSalesAnalyticsAgg,
} from '@/lib/pos-sales-analytics-rpc-server'
import {
  mapAnalyticsAggToStoreChannelResults,
  mapAnalyticsAggToStoreDeliveryPlatformResults,
  mapAnalyticsAggToStoreMonthChannelResults,
} from '@/lib/pos-sales-analytics-rpc-map'
import {
  listPosSalesMonthSpans,
  mergeStoreMonthChannelParts,
  type PosSalesStoreMonthChannelRow,
} from '@/lib/pos-sales-store-month-channel'

function bucketChannel(raw: string): 'dineIn' | 'takeout' | 'delivery' | null {
  const t = normalizePosOrderTypeKey(raw)
  if (t === 'dine_in' || t === '') return 'dineIn'
  if (t === 'takeout') return 'takeout'
  if (t === 'delivery') return 'delivery'
  return null
}

async function fetchMonthChannelAndPlatform(params: {
  request: NextRequest
  startStr: string
  endStr: string
  storeCodes?: string[]
  orderTypes?: PosOrderTypeValue[] | null
}): Promise<{
  channel: { storeName: string; dineIn: number; takeout: number; delivery: number }[]
  platforms: { storeName: string; platforms: { code: string; sales: number }[]; deliveryTotal: number }[]
  truncated: boolean
  source: 'rpc' | 'fetch'
}> {
  const rpcCommon = {
    request: params.request,
    startStr: params.startStr,
    endStr: params.endStr,
    storeCodes: params.storeCodes,
    orderTypes: params.orderTypes,
  }
  const [channelRpc, platformRpc] = await Promise.all([
    tryFetchPosSalesAnalyticsAgg({ ...rpcCommon, aggMode: 'store_channel' }),
    tryFetchPosSalesAnalyticsAgg({ ...rpcCommon, aggMode: 'store_delivery_platform' }),
  ])

  if (channelRpc && platformRpc && (channelRpc.length > 0 || platformRpc.length > 0)) {
    return {
      channel: mapAnalyticsAggToStoreChannelResults(channelRpc),
      platforms: mapAnalyticsAggToStoreDeliveryPlatformResults(platformRpc),
      truncated: false,
      source: 'rpc',
    }
  }

  if (channelRpc && platformRpc) {
    return { channel: [], platforms: [], truncated: false, source: 'rpc' }
  }

  const { rows, truncated } = await fetchPosSalesOrdersForBusinessRange({
    request: params.request,
    startStr: params.startStr,
    endStr: params.endStr,
    storeCodes: params.storeCodes,
    select: POS_SALES_DELIVERY_ROW_SELECT,
    queryLabel: 'posSalesByStoreMonthChannel',
  })
  const grouped = groupPosSalesRowsByCanonicalStore(rows, params.orderTypes ?? null)
  const channel: { storeName: string; dineIn: number; takeout: number; delivery: number }[] = []
  const platforms: {
    storeName: string
    platforms: { code: string; sales: number }[]
    deliveryTotal: number
  }[] = []

  for (const [storeName, subset] of grouped.entries()) {
    const buckets = { dineIn: 0, takeout: 0, delivery: 0 }
    const byPlatform = new Map<string, number>()
    for (const r of subset) {
      const ch = bucketChannel(String(r.order_type ?? ''))
      const amt = Number(r.total) || 0
      if (ch) buckets[ch] += amt
      if (ch !== 'delivery') continue
      const plat =
        resolveOrderDeliveryAppCode(
          r as { delivery_app_code?: string | null; items_json?: string | null }
        ) || '_unspecified'
      byPlatform.set(plat, (byPlatform.get(plat) || 0) + amt)
    }
    channel.push({ storeName, ...buckets })
    const platRows = Array.from(byPlatform.entries())
      .map(([code, sales]) => ({ code, sales }))
      .sort((a, b) => b.sales - a.sales)
    const deliveryTotal = platRows.reduce((s, p) => s + p.sales, 0)
    if (deliveryTotal > 0) platforms.push({ storeName, platforms: platRows, deliveryTotal })
  }

  return { channel, platforms, truncated, source: 'fetch' }
}

export async function loadPosSalesStoreMonthChannel(params: {
  request: NextRequest
  startStr: string
  endStr: string
  storeCodes?: string[]
  orderTypes?: PosOrderTypeValue[] | null
}): Promise<{
  rows: PosSalesStoreMonthChannelRow[]
  truncated: boolean
  source: 'rpc' | 'rpc-month' | 'fetch'
}> {
  const mixRows = await tryFetchPosSalesAnalyticsAgg({
    request: params.request,
    startStr: params.startStr,
    endStr: params.endStr,
    storeCodes: params.storeCodes,
    orderTypes: params.orderTypes,
    aggMode: 'store_month_mix',
  })
  if (mixRows && mixRows.length > 0) {
    return {
      rows: mapAnalyticsAggToStoreMonthChannelResults(mixRows),
      truncated: false,
      source: 'rpc',
    }
  }

  const months = listPosSalesMonthSpans(params.startStr, params.endStr)
  const parts = await mapWithConcurrency(months, 2, async (span) => {
    const got = await fetchMonthChannelAndPlatform({
      request: params.request,
      startStr: span.startStr,
      endStr: span.endStr,
      storeCodes: params.storeCodes,
      orderTypes: params.orderTypes,
    })
    return { month: span.month, ...got }
  })

  const truncated = parts.some((p) => p.truncated)
  const usedFetch = parts.some((p) => p.source === 'fetch')
  return {
    rows: mergeStoreMonthChannelParts(parts),
    truncated,
    source: usedFetch ? 'fetch' : 'rpc-month',
  }
}
