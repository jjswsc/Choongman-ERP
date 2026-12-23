import {
  canAccessAllSalesBonusStores,
  canAccessSalesBonus,
  type PermissionBrandKey,
} from '@/lib/permissions'
import { storesMatchForGradeLookup } from '@/lib/grade-store-key-variants'
import { getAppBrandConfigFromEnv } from '@/lib/app-brand'

export type SalesBonusStoreAuth = {
  role?: string | null
  store?: string | null
  allowedStores?: string[] | null
  canViewStorePayroll?: boolean | null
}

export function collectSalesBonusAllowedStores(auth: SalesBonusStoreAuth): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const push = (raw: unknown) => {
    const s = String(raw || '').trim()
    if (!s) return
    const key = s.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    out.push(s)
  }
  push(auth.store)
  for (const s of Array.isArray(auth.allowedStores) ? auth.allowedStores : []) push(s)
  return out
}

export function salesBonusStoreAllowed(
  auth: SalesBonusStoreAuth,
  storeCode: string,
  brandKey?: PermissionBrandKey
): boolean {
  const brand = brandKey ?? getAppBrandConfigFromEnv().key
  const role = String(auth.role || '')
  if (!canAccessSalesBonus(role, brand, { canViewStorePayroll: auth.canViewStorePayroll === true })) {
    return false
  }
  if (canAccessAllSalesBonusStores(role, brand)) return true
  const want = String(storeCode || '').trim()
  if (!want) return false
  return collectSalesBonusAllowedStores(auth).some((s) => storesMatchForGradeLookup(s, want))
}

export function filterSalesBonusStoreCodes(
  auth: SalesBonusStoreAuth,
  storeCodes: string[],
  brandKey?: PermissionBrandKey
): string[] {
  const brand = brandKey ?? getAppBrandConfigFromEnv().key
  const role = String(auth.role || '')
  if (canAccessAllSalesBonusStores(role, brand)) {
    return storeCodes.map((s) => String(s || '').trim()).filter(Boolean)
  }
  return storeCodes.filter((code) => salesBonusStoreAllowed(auth, code, brand))
}

export function filterSalesBonusStoreOptions(
  stores: string[],
  auth: SalesBonusStoreAuth,
  brandKey?: PermissionBrandKey
): string[] {
  const brand = brandKey ?? getAppBrandConfigFromEnv().key
  const role = String(auth.role || '')
  if (canAccessAllSalesBonusStores(role, brand)) return stores
  const allowed = collectSalesBonusAllowedStores(auth)
  if (allowed.length === 0) return []
  return stores.filter((code) => allowed.some((s) => storesMatchForGradeLookup(s, code)))
}
