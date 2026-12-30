import { apiFetch } from '../api/fetch'
import { apiFetchWithOffline } from '../api/fetch-offline'
import type {
  OnboardingCaseStatus,
  OnboardingCheckResult,
  OnboardingDueSettings,
  OnboardingPhase,
  OnboardingTrack,
} from '@/lib/employee-onboarding'

export type OnboardingItemDto = {
  id: number
  itemCode: string
  track: OnboardingTrack
  phase: OnboardingPhase
  mainCat: string
  name: string
  description: string
  required: boolean
  useFlag: boolean
  sortOrder: number
}

export type OnboardingCheckDto = {
  itemId: number
  result: OnboardingCheckResult
  checkedBy: string
  checkedAt: string
  memo: string
}

export type OnboardingListRowDto = {
  employeeId: number
  store: string
  name: string
  nick: string
  job: string
  join: string
  track: OnboardingTrack
  status: OnboardingCaseStatus
  trainDone: number
  trainTotal: number
  trainPct: number
  trainDue: string
  verifyDue: string
  trainOverdue: boolean
  verifyOverdue: boolean
  hqAttention: boolean
  coachName: string
  memo: string
  verifiedAt: string
  verifiedBy: string
}

export type OnboardingCaseDetailDto = OnboardingListRowDto & {
  items: OnboardingItemDto[]
  checks: OnboardingCheckDto[]
  canWrite: boolean
}

async function readJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { success?: boolean; msg?: string }
  if (!res.ok || data.success === false) {
    throw new Error(data.msg || `요청 실패 (${res.status})`)
  }
  return data
}

export async function getOnboardingList(params?: {
  store?: string
  track?: string
  status?: string
  hq?: boolean
}): Promise<{
  schemaReady: boolean
  settings: OnboardingDueSettings
  list: OnboardingListRowDto[]
  canWrite: boolean
}> {
  const q = new URLSearchParams()
  if (params?.store) q.set('store', params.store)
  if (params?.track) q.set('track', params.track)
  if (params?.status) q.set('status', params.status)
  if (params?.hq) q.set('hq', '1')
  const res = await apiFetch(`/api/hr/onboarding?${q}`)
  const data = await readJson<{
    schemaReady?: boolean
    settings?: OnboardingDueSettings
    list?: OnboardingListRowDto[]
    canWrite?: boolean
  }>(res)
  return {
    schemaReady: data.schemaReady !== false,
    settings: data.settings || { trainDueDays: 14, verifyDueDays: 30 },
    list: Array.isArray(data.list) ? data.list : [],
    canWrite: data.canWrite === true,
  }
}

export async function getOnboardingDetail(employeeId: number): Promise<OnboardingCaseDetailDto> {
  const res = await apiFetch(`/api/hr/onboarding?employeeId=${encodeURIComponent(String(employeeId))}`)
  const data = await readJson<{ detail: OnboardingCaseDetailDto }>(res)
  return data.detail
}

export async function saveOnboardingCheckApi(input: {
  employeeId: number
  itemId: number
  result: OnboardingCheckResult
  memo?: string
  coachName?: string
}): Promise<OnboardingCaseDetailDto> {
  const res = await apiFetchWithOffline('/api/hr/onboarding', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'check', ...input }),
  })
  const data = await readJson<{ detail: OnboardingCaseDetailDto }>(res)
  return data.detail
}

export async function saveOnboardingMetaApi(input: {
  employeeId: number
  coachName?: string
  memo?: string
}): Promise<OnboardingCaseDetailDto> {
  const res = await apiFetchWithOffline('/api/hr/onboarding', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'meta', ...input }),
  })
  const data = await readJson<{ detail: OnboardingCaseDetailDto }>(res)
  return data.detail
}

export async function getOnboardingItems(params?: {
  track?: string
  activeOnly?: boolean
}): Promise<{ items: OnboardingItemDto[]; settings: OnboardingDueSettings; canManage: boolean }> {
  const q = new URLSearchParams()
  if (params?.track) q.set('track', params.track)
  if (params?.activeOnly) q.set('activeOnly', '1')
  const res = await apiFetch(`/api/hr/onboarding/items?${q}`)
  const data = await readJson<{
    items?: OnboardingItemDto[]
    settings?: OnboardingDueSettings
    canManage?: boolean
  }>(res)
  return {
    items: Array.isArray(data.items) ? data.items : [],
    settings: data.settings || { trainDueDays: 14, verifyDueDays: 30 },
    canManage: data.canManage === true,
  }
}

export async function saveOnboardingDueSettingsApi(
  settings: OnboardingDueSettings
): Promise<OnboardingDueSettings> {
  const res = await apiFetchWithOffline('/api/hr/onboarding/items', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'settings', ...settings }),
  })
  const data = await readJson<{ settings: OnboardingDueSettings }>(res)
  return data.settings
}

export async function addOnboardingItemApi(input: {
  track: OnboardingTrack
  phase: OnboardingPhase
  mainCat: string
  name: string
  description: string
  required: boolean
}): Promise<OnboardingItemDto> {
  const res = await apiFetchWithOffline('/api/hr/onboarding/items', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'add', ...input }),
  })
  const data = await readJson<{ item: OnboardingItemDto }>(res)
  return data.item
}

export async function saveOnboardingItemsApi(
  updates: {
    id: number
    mainCat: string
    name: string
    description: string
    required: boolean
    useFlag: boolean
    sortOrder: number
  }[]
): Promise<void> {
  const res = await apiFetchWithOffline('/api/hr/onboarding/items', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'save', updates }),
  })
  await readJson(res)
}

export async function deleteOnboardingItemApi(id: number): Promise<void> {
  const res = await apiFetchWithOffline('/api/hr/onboarding/items', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'delete', id }),
  })
  await readJson(res)
}
