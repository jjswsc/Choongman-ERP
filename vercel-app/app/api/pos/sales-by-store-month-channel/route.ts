/**
 * 매장×월×홀·포장·배달앱 매출. pos_orders 기반.
 * 우선 RPC get_pos_sales_analytics_agg (store_month_mix) → 미배포 시 월별 store_channel + store_delivery_platform.
 */
import { NextRequest, NextResponse } from 'next/server'
import { parseOrderTypesParam } from '@/lib/pos-sales-order-type-filter'
import { resolveStoresFromParams } from '@/lib/pos-sales-store-filter'
import { resolvePosSalesStoresFromRequest } from '@/lib/pos-sales-request-scope'
import {
  isPosSalesAnalyticsRpcTimeoutError,
  respondPosSalesAnalyticsTimeout,
} from '@/lib/pos-sales-analytics-rpc-server'
import { applyPosSalesCacheControl } from '@/lib/pos-sales-response-cache'
import { loadPosSalesStoreMonthChannel } from '@/lib/pos-sales-store-month-channel-server'

export const maxDuration = 60

export async function GET(request: NextRequest) {
  const headers = new Headers()
  headers.set('Access-Control-Allow-Origin', '*')
  const { searchParams } = new URL(request.url)
  applyPosSalesCacheControl(headers, searchParams)

  try {
    const startStr = searchParams.get('startStr')?.trim()
    const endStr = searchParams.get('endStr')?.trim()
    const pos = searchParams.get('pos')?.trim()
    const stores = await resolvePosSalesStoresFromRequest(
      request,
      resolveStoresFromParams(pos, searchParams.get('stores'))
    )
    const orderTypesAllowed = parseOrderTypesParam(searchParams.get('orderTypes'))

    if (!startStr || !endStr) {
      return NextResponse.json({ success: false, message: 'startStr, endStr 필요' }, { headers })
    }

    const result = await loadPosSalesStoreMonthChannel({
      request,
      startStr,
      endStr,
      storeCodes: stores.length > 0 ? stores : undefined,
      orderTypes: orderTypesAllowed,
    })

    if (result.truncated) headers.set('X-Sales-Truncated', '1')
    headers.set('X-Pos-Sales-Source', result.source)
    return NextResponse.json(result.rows, { headers })
  } catch (e) {
    if (isPosSalesAnalyticsRpcTimeoutError(e)) return respondPosSalesAnalyticsTimeout(headers)
    console.error('pos/sales-by-store-month-channel:', e)
    return NextResponse.json([], { headers })
  }
}
