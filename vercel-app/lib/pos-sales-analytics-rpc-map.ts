import {
  canonicalSalesStoreRowKey,
  rowMatchesSalesStoreSelection,
} from '@/lib/pos-sales-store-filter'
import type { PosSalesAnalyticsAggRow } from '@/lib/pos-sales-analytics-rpc-server'
import {
  decodeStoreMonthBucketKey,
  type PosSalesStoreMonthChannelRow,
} from '@/lib/pos-sales-store-month-channel'

type StoreBucket = {
  count: number
  subtotal: number
  vat: number
  discount: number
  service: number
  total: number
  guestSum: number
  dineInOrderCount: number
  dineInTotal: number
  dineInGuestSum: number
}

function num(v: unknown): number {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}

function int(v: unknown): number {
  return Math.max(0, Math.trunc(num(v)))
}

export function mapAnalyticsAggToStoreResults(rows: PosSalesAnalyticsAggRow[]) {
  const byStore: Record<string, StoreBucket> = {}

  for (const r of rows) {
    const rawStore = String(r.bucket_key ?? '').trim()
    if (!rawStore) continue
    const store = canonicalSalesStoreRowKey(rawStore)
    if (!byStore[store]) {
      byStore[store] = {
        count: 0,
        subtotal: 0,
        vat: 0,
        discount: 0,
        service: 0,
        total: 0,
        guestSum: 0,
        dineInOrderCount: 0,
        dineInTotal: 0,
        dineInGuestSum: 0,
      }
    }
    const b = byStore[store]
    b.count += int(r.order_count)
    b.subtotal += num(r.subtotal)
    b.vat += num(r.vat)
    b.discount += num(r.discount)
    b.service += num(r.service_amt)
    b.total += num(r.total)
    b.guestSum += int(r.guest_sum)
    b.dineInOrderCount += int(r.dine_in_order_count)
    b.dineInTotal += num(r.dine_in_total)
    b.dineInGuestSum += int(r.dine_in_guest_sum)
  }

  return Object.entries(byStore)
    .map(([storeName, v]) => ({
      storeName,
      count: v.count,
      subtotal: v.subtotal,
      vat: v.vat,
      discount: v.discount,
      service: v.service,
      total: v.total,
      guestSum: v.guestSum,
      dineInOrderCount: v.dineInOrderCount,
      dineInTotal: v.dineInTotal,
      dineInGuestSum: v.dineInGuestSum,
      salesPerDineInOrder:
        v.dineInOrderCount > 0 ? Math.round((v.dineInTotal / v.dineInOrderCount) * 100) / 100 : 0,
      salesPerGuest:
        v.dineInGuestSum > 0 ? Math.round((v.dineInTotal / v.dineInGuestSum) * 100) / 100 : 0,
      salesPerOrder: v.count > 0 ? Math.round((v.total / v.count) * 100) / 100 : 0,
    }))
    .sort((a, b) => b.total - a.total)
}

export type StoreChannelSalesRow = {
  storeName: string
  dineIn: number
  takeout: number
  delivery: number
}

/** store_channel RPC — 매장×채널(홀·포장·배달) 완료 매출 */
export function mapAnalyticsAggToStoreChannelResults(
  rows: import('@/lib/pos-sales-analytics-rpc-server').PosSalesAnalyticsAggRow[]
): StoreChannelSalesRow[] {
  const byStore = new Map<string, { dineIn: number; takeout: number; delivery: number }>()

  for (const r of rows) {
    const rawStore = String(r.bucket_key ?? '').trim()
    if (!rawStore) continue
    const store = canonicalSalesStoreRowKey(rawStore)
    const ch = String(r.bucket_key2 ?? '').trim()
    const prev = byStore.get(store) || { dineIn: 0, takeout: 0, delivery: 0 }
    const amt = num(r.total)
    if (ch === 'dine_in' || ch === '') prev.dineIn += amt
    else if (ch === 'takeout') prev.takeout += amt
    else if (ch === 'delivery') prev.delivery += amt
    byStore.set(store, prev)
  }

  return Array.from(byStore.entries())
    .map(([storeName, v]) => ({
      storeName,
      dineIn: v.dineIn,
      takeout: v.takeout,
      delivery: v.delivery,
    }))
    .sort(
      (a, b) =>
        b.dineIn + b.takeout + b.delivery - (a.dineIn + a.takeout + a.delivery)
    )
}

export type StoreDeliveryPlatformSalesRow = {
  storeName: string
  platforms: { code: string; sales: number }[]
  deliveryTotal: number
}

/** store_delivery_platform RPC — 매장×배달앱 완료 매출 */
export function mapAnalyticsAggToStoreDeliveryPlatformResults(
  rows: import('@/lib/pos-sales-analytics-rpc-server').PosSalesAnalyticsAggRow[]
): StoreDeliveryPlatformSalesRow[] {
  const byStore = new Map<string, Map<string, number>>()

  for (const r of rows) {
    const rawStore = String(r.bucket_key ?? '').trim()
    if (!rawStore) continue
    const store = canonicalSalesStoreRowKey(rawStore)
    const code = String(r.bucket_key2 ?? '').trim() || '_unspecified'
    const amt = num(r.total)
    if (!byStore.has(store)) byStore.set(store, new Map())
    const plat = byStore.get(store)!
    plat.set(code, (plat.get(code) || 0) + amt)
  }

  return Array.from(byStore.entries())
    .map(([storeName, plat]) => {
      const platforms = Array.from(plat.entries())
        .map(([code, sales]) => ({ code, sales }))
        .sort((a, b) => b.sales - a.sales)
      const deliveryTotal = platforms.reduce((s, p) => s + p.sales, 0)
      return { storeName, platforms, deliveryTotal }
    })
    .sort((a, b) => b.deliveryTotal - a.deliveryTotal)
}

/** store_month_mix RPC — 매장×월×홀·포장·배달앱 */
export function mapAnalyticsAggToStoreMonthChannelResults(
  rows: PosSalesAnalyticsAggRow[]
): PosSalesStoreMonthChannelRow[] {
  const byKey = new Map<
    string,
    {
      month: string
      storeName: string
      dineIn: number
      takeout: number
      delivery: number
      platforms: Map<string, number>
    }
  >()

  for (const r of rows) {
    const decoded = decodeStoreMonthBucketKey(String(r.bucket_key ?? ''))
    if (!decoded) continue
    const store = canonicalSalesStoreRowKey(decoded.storeName)
    const key = `${decoded.month}\t${store}`
    let bucket = byKey.get(key)
    if (!bucket) {
      bucket = {
        month: decoded.month,
        storeName: store,
        dineIn: 0,
        takeout: 0,
        delivery: 0,
        platforms: new Map(),
      }
      byKey.set(key, bucket)
    }
    const mix = String(r.bucket_key2 ?? '').trim()
    const amt = num(r.total)
    if (mix === 'ch:dine_in' || mix === 'dine_in' || mix === '') {
      bucket.dineIn += amt
    } else if (mix === 'ch:takeout' || mix === 'takeout') {
      bucket.takeout += amt
    } else if (mix.startsWith('plat:')) {
      const code = mix.slice('plat:'.length).trim() || '_unspecified'
      bucket.delivery += amt
      bucket.platforms.set(code, (bucket.platforms.get(code) || 0) + amt)
    } else if (mix === 'ch:delivery' || mix === 'delivery') {
      bucket.delivery += amt
    }
  }

  return Array.from(byKey.values())
    .map((v) => {
      const platforms = Array.from(v.platforms.entries())
        .map(([code, sales]) => ({ code, sales }))
        .sort((a, b) => b.sales - a.sales)
      return {
        month: v.month,
        storeName: v.storeName,
        dineIn: v.dineIn,
        takeout: v.takeout,
        delivery: v.delivery,
        total: v.dineIn + v.takeout + v.delivery,
        platforms,
      }
    })
    .filter((row) => row.total > 0)
    .sort((a, b) => {
      const store = a.storeName.localeCompare(b.storeName, undefined, { sensitivity: 'base' })
      if (store !== 0) return store
      return a.month.localeCompare(b.month)
    })
}

/** period_by_store RPC 키 → canonical store key 시리즈 */
export function canonicalizePeriodSeriesKeys(
  series: Record<string, import('@/lib/pos-sales-period-aggregate').PeriodAggRow[]>,
  selectedStores?: string[]
): Record<string, import('@/lib/pos-sales-period-aggregate').PeriodAggRow[]> {
  const out: Record<string, import('@/lib/pos-sales-period-aggregate').PeriodAggRow[]> = {}
  for (const [rawKey, rows] of Object.entries(series)) {
    const canon = canonicalSalesStoreRowKey(rawKey)
    if (selectedStores?.length) {
      const ok = selectedStores.some((code) => rowMatchesSalesStoreSelection(rawKey, code))
      if (!ok) continue
    }
    if (!out[canon]) out[canon] = rows
    else {
      const merged = new Map<string, import('@/lib/pos-sales-period-aggregate').PeriodAggRow>()
      for (const r of [...out[canon], ...rows]) {
        const prev = merged.get(r.key)
        if (!prev) merged.set(r.key, { ...r })
        else {
          merged.set(r.key, {
            ...prev,
            count: prev.count + r.count,
            subtotal: prev.subtotal + r.subtotal,
            vat: prev.vat + r.vat,
            discount: prev.discount + r.discount,
            service: prev.service + r.service,
            total: prev.total + r.total,
            sales: prev.sales + r.sales,
            guestSum: prev.guestSum + r.guestSum,
            dineInOrderCount: prev.dineInOrderCount + r.dineInOrderCount,
            dineInTotal: prev.dineInTotal + r.dineInTotal,
            dineInGuestSum: prev.dineInGuestSum + r.dineInGuestSum,
            salesPerDineInOrder: 0,
            salesPerGuest: 0,
            salesPerOrder: 0,
          })
        }
      }
      out[canon] = [...merged.values()].map((r) => ({
        ...r,
        salesPerDineInOrder:
          r.dineInOrderCount > 0 ? Math.round((r.dineInTotal / r.dineInOrderCount) * 100) / 100 : 0,
        salesPerGuest:
          r.dineInGuestSum > 0 ? Math.round((r.dineInTotal / r.dineInGuestSum) * 100) / 100 : 0,
        salesPerOrder: r.count > 0 ? Math.round((r.total / r.count) * 100) / 100 : 0,
      }))
    }
  }
  return out
}
