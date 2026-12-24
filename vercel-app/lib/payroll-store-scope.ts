import { storesMatchForGradeLookup } from '@/lib/grade-store-key-variants'
import { isPayrollStoreScopedRole } from '@/lib/permissions'

export type PayrollStoreScopeAuth = {
  role?: string | null
  store?: string | null
  allowedStores?: string[] | null
}

export function payrollAllowedStores(auth: PayrollStoreScopeAuth): string[] {
  const userStore = String(auth.store || '').trim()
  const extra = (Array.isArray(auth.allowedStores) ? auth.allowedStores : [])
    .map((s) => String(s || '').trim())
    .filter(Boolean)
  const out = [...extra]
  if (userStore && !out.some((s) => storesMatchForGradeLookup(s, userStore))) {
    out.push(userStore)
  }
  return out
}

/** All/빈 값이면 매장 역할은 자기 매장으로 고정. 다른 매장 요청은 forbidden. */
export function resolveScopedPayrollStoreFilter(
  auth: PayrollStoreScopeAuth,
  requested?: string | null
): { ok: true; storeFilter: string } | { ok: false } {
  const role = String(auth.role || '')
  const raw = String(requested || '').trim()
  const isAll = !raw || raw === 'All' || raw === '전체'
  if (!isPayrollStoreScopedRole(role)) {
    return { ok: true, storeFilter: isAll ? '' : raw }
  }
  const allowed = payrollAllowedStores(auth)
  if (allowed.length === 0) return { ok: false }
  if (!isAll) {
    const match = allowed.some((s) => storesMatchForGradeLookup(s, raw))
    if (!match) return { ok: false }
    return { ok: true, storeFilter: raw }
  }
  const fallback = String(auth.store || allowed[0] || '').trim()
  if (!fallback) return { ok: false }
  return { ok: true, storeFilter: fallback }
}

export function payrollRowInAllowedStores(
  auth: PayrollStoreScopeAuth,
  rowStore: string
): boolean {
  if (!isPayrollStoreScopedRole(String(auth.role || ''))) return true
  const allowed = payrollAllowedStores(auth)
  return allowed.some((s) => storesMatchForGradeLookup(s, String(rowStore || '').trim()))
}
