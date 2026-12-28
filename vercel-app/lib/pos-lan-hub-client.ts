import type { PosOrder } from '@/lib/api-client/pos-orders'
import { isCmPosHybridShell } from '@/lib/cm-pos-shell'
import { runReachabilityProbe } from '@/lib/offline/network'
export const POS_LAN_HUB_ORIGIN_KEY = 'cm_pos_lan_hub_origin'
export const POS_LAN_HUB_TOKEN_KEY = 'cm_pos_lan_hub_token'
export const POS_LAN_HUB_PORT = 17881

type HubShell = {
  lanHubListOrders?: () => Promise<unknown[]>
  lanHubPendingPrint?: () => Promise<unknown[]>
  lanHubPendingSync?: () => Promise<unknown[]>
  lanHubMarkSynced?: (payload: { localOrderNo?: string; serverOrderId?: number }) => Promise<{ ok: boolean }>
  lanHubMarkPrinted?: (payload: { localOrderNo?: string }) => Promise<{ ok: boolean }>
  lanHubStatus?: () => Promise<{ running?: boolean; urls?: string[]; token?: string }>
}

function shell(): HubShell | null {
  if (typeof window === 'undefined') return null
  return (window as Window & { cmPosShell?: HubShell }).cmPosShell ?? null
}

export function rememberLanHubFromLocation(): void {
  if (typeof window === 'undefined') return
  try {
    const port = window.location.port
    if (port !== String(POS_LAN_HUB_PORT)) return
    window.localStorage.setItem(POS_LAN_HUB_ORIGIN_KEY, window.location.origin)
    const token = new URLSearchParams(window.location.search).get('hubToken')
    if (token) window.localStorage.setItem(POS_LAN_HUB_TOKEN_KEY, token)
  } catch {
    /* ignore */
  }
}

export function readStoredLanHubOrigin(): string {
  if (typeof window === 'undefined') return ''
  try {
    return String(window.localStorage.getItem(POS_LAN_HUB_ORIGIN_KEY) || '').trim()
  } catch {
    return ''
  }
}

export function readStoredLanHubToken(): string {
  if (typeof window === 'undefined') return ''
  try {
    const fromQuery = new URLSearchParams(window.location.search).get('hubToken')
    if (fromQuery) return fromQuery
    return String(window.localStorage.getItem(POS_LAN_HUB_TOKEN_KEY) || '').trim()
  } catch {
    return ''
  }
}

export function isLanHubPageOrigin(): boolean {
  if (typeof window === 'undefined') return false
  return window.location.port === String(POS_LAN_HUB_PORT)
}

function asPosOrders(raw: unknown): PosOrder[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((row) => row && typeof row === 'object') as PosOrder[]
}

export async function listLanHubPosOrders(): Promise<PosOrder[]> {
  const s = shell()
  if (s?.lanHubListOrders) {
    try {
      return asPosOrders(await s.lanHubListOrders())
    } catch {
      return []
    }
  }
  const origin = isLanHubPageOrigin() ? window.location.origin : readStoredLanHubOrigin()
  if (!origin || typeof window === 'undefined') return []
  if (!isLanHubPageOrigin() && window.location.protocol === 'https:') {
    return []
  }
  try {
    const token = readStoredLanHubToken()
    const res = await fetch(`${origin}/api/getPosOrders`, {
      headers: token ? { 'X-CM-Lan-Hub': token } : {},
    })
    const data = await res.json().catch(() => null)
    return asPosOrders(data)
  } catch {
    return []
  }
}

export async function mergeLanHubPosOrders(rows: PosOrder[]): Promise<PosOrder[]> {
  const hub = await listLanHubPosOrders()
  if (!hub.length) return rows
  const byKey = new Map<string, PosOrder>()
  for (const row of rows) {
    const key = `${row.id}|${row.orderNo || ''}`
    byKey.set(key, row)
  }
  for (const row of hub) {
    const localNo = String(row.orderNo || '').trim()
    const already = rows.some(
      (r) =>
        (localNo && String(r.orderNo || '') === localNo) ||
        (Number(r.id) > 0 && Number(r.id) === Number(row.id))
    )
    if (already) continue
    byKey.set(`${row.id}|${localNo}`, row)
  }
  return Array.from(byKey.values())
}

export async function tryLanHubPosWrite(
  path: string,
  body: Record<string, unknown>
): Promise<Record<string, unknown> | null> {
  if (typeof window === 'undefined') return null
  const origin = isLanHubPageOrigin() ? window.location.origin : readStoredLanHubOrigin()
  if (!origin) return null
  if (!isLanHubPageOrigin() && window.location.protocol === 'https:' && !isCmPosHybridShell()) {
    return null
  }
  if (isCmPosHybridShell() && !isLanHubPageOrigin()) {
    return null
  }
  try {
    const token = readStoredLanHubToken()
    const res = await fetch(`${origin}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { 'X-CM-Lan-Hub': token } : {}),
      },
      body: JSON.stringify(body),
    })
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null
    return data
  } catch {
    return null
  }
}

export async function maybeRedirectPosToLanHub(): Promise<boolean> {
  if (typeof window === 'undefined') return false
  rememberLanHubFromLocation()
  if (isCmPosHybridShell()) return false
  if (isLanHubPageOrigin()) return false
  const origin = readStoredLanHubOrigin()
  if (!origin) return false
  const cloudOk = await runReachabilityProbe()
  if (cloudOk) return false
  const token = readStoredLanHubToken()
  const next = new URL(window.location.href)
  const hub = new URL(origin)
  next.protocol = hub.protocol
  next.host = hub.host
  if (token) next.searchParams.set('hubToken', token)
  window.location.replace(next.toString())
  return true
}

