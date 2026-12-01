/**
 * 매장 매출 보너스 — 설정·조회 API 클라이언트
 */
import { apiFetch } from '../api/fetch'
import { apiFetchWithOffline } from '../api/fetch-offline'

export type SalesBonusTierDto = { threshold: number; amount: number }

export type StoreSalesBonusSettingsDto = {
  storeCode: string
  enabled: boolean
  absencePenaltyPctPerDay: number
  managerMultiplier: number
  staffMultiplier: number
  doubleBonusEmployeeId: number | null
  payoutDay: number
  tiers: SalesBonusTierDto[]
  updatedAt?: string
}

export type SalesBonusPreviewEmployeeDto = {
  employeeId: number
  employeeCode: string
  store: string
  name: string
  role: string
  absenceDays: number
  result: {
    baseAmount: number
    multiplier: number
    roleAmount: number
    absenceDays: number
    penaltyPct: number
    penaltyAmount: number
    finalAmount: number
    appliedTiers?: SalesBonusTierDto[]
    isDoubleBonusDesignee?: boolean
  }
}

export type SalesBonusStorePreviewDto = {
  storeCode: string
  settings: StoreSalesBonusSettingsDto
  salesTotal: number
  period: { month: string; start: string; end: string; payYmd: string; payoutDay?: number }
  employees: SalesBonusPreviewEmployeeDto[]
}

export async function getSalesBonusSettings(store?: string): Promise<{
  settings?: StoreSalesBonusSettingsDto
  list?: StoreSalesBonusSettingsDto[]
}> {
  const q = store ? `?store=${encodeURIComponent(store)}` : ''
  const res = await apiFetch(`/api/hr/sales-bonus/settings${q}`)
  const data = (await res.json()) as {
    success?: boolean
    settings?: StoreSalesBonusSettingsDto
    list?: StoreSalesBonusSettingsDto[]
    msg?: string
  }
  if (!res.ok || data.success === false) {
    throw new Error(data.msg || '매출 보너스 설정을 불러오지 못했습니다.')
  }
  return { settings: data.settings, list: data.list }
}

export async function saveSalesBonusSettings(
  input: StoreSalesBonusSettingsDto
): Promise<StoreSalesBonusSettingsDto> {
  const res = await apiFetchWithOffline('/api/hr/sales-bonus/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const data = (await res.json()) as {
    success?: boolean
    settings?: StoreSalesBonusSettingsDto
    msg?: string
  }
  if (!res.ok || data.success === false || !data.settings) {
    throw new Error(data.msg || '매출 보너스 설정 저장에 실패했습니다.')
  }
  return data.settings
}

export async function getSalesBonusPreview(params: {
  month: string
  store?: string
  stores?: string[]
}): Promise<SalesBonusStorePreviewDto[]> {
  const q = new URLSearchParams({ month: params.month })
  if (params.store) q.set('store', params.store)
  if (params.stores && params.stores.length > 0) q.set('stores', params.stores.join(','))
  const res = await apiFetch(`/api/hr/sales-bonus/preview?${q}`)
  const data = (await res.json()) as {
    success?: boolean
    stores?: SalesBonusStorePreviewDto[]
    msg?: string
  }
  if (!res.ok || data.success === false) {
    throw new Error(data.msg || '매출 보너스 미리보기에 실패했습니다.')
  }
  return data.stores || []
}

export type SalesBonusStatsMonthSliceDto = {
  month: string
  salesTotal: number
  bonusTotal: number
  penaltyTotal: number
  paidPeople: number
  empCount: number
}

export type SalesBonusStatsStoreDto = {
  storeCode: string
  enabled: boolean
  salesTotal: number
  bonusTotal: number
  penaltyTotal: number
  paidPeopleSum: number
  empCountMax: number
  months: SalesBonusStatsMonthSliceDto[]
}

export type SalesBonusStatsDto = {
  fromMonth: string
  toMonth: string
  months: string[]
  stores: SalesBonusStatsStoreDto[]
  totals: {
    salesTotal: number
    bonusTotal: number
    penaltyTotal: number
    storeCount: number
    monthCount: number
  }
}

export async function getSalesBonusStats(params: {
  fromMonth: string
  toMonth: string
  store?: string
  stores?: string[]
}): Promise<SalesBonusStatsDto> {
  const q = new URLSearchParams({
    from: params.fromMonth,
    to: params.toMonth,
  })
  if (params.store) q.set('store', params.store)
  if (params.stores && params.stores.length > 0) q.set('stores', params.stores.join(','))
  const res = await apiFetch(`/api/hr/sales-bonus/stats?${q}`)
  const data = (await res.json()) as SalesBonusStatsDto & {
    success?: boolean
    msg?: string
  }
  if (!res.ok || data.success === false) {
    throw new Error(data.msg || '매출 보너스 통계에 실패했습니다.')
  }
  return {
    fromMonth: data.fromMonth,
    toMonth: data.toMonth,
    months: data.months || [],
    stores: data.stores || [],
    totals: data.totals || {
      salesTotal: 0,
      bonusTotal: 0,
      penaltyTotal: 0,
      storeCount: 0,
      monthCount: 0,
    },
  }
}

export type SalesBonusBatchDto = {
  id: number
  company_key?: string | null
  store_code: string
  sales_month: string
  pay_date: string
  status: 'draft' | 'submitted' | 'approved' | 'paid' | 'void'
  sales_total?: number | null
  total_bonus?: number | null
  accrual_posted_at?: string | null
  paid_at?: string | null
  bank_account_id?: number | null
}

export type SalesBonusLineDto = {
  id: number
  batch_id: number
  employee_id?: number | null
  employee_code?: string | null
  employee_name: string
  store_code: string
  role?: string | null
  base_amount?: number | null
  multiplier?: number | null
  role_amount?: number | null
  absence_days?: number | null
  penalty_pct?: number | null
  penalty_amount?: number | null
  final_amount?: number | null
  edited_amount?: number | null
  expense_accrual_id?: number | null
}

export async function listSalesBonusBatches(params?: {
  salesMonth?: string
  store?: string
  status?: string
}): Promise<SalesBonusBatchDto[]> {
  const q = new URLSearchParams()
  if (params?.salesMonth) q.set('salesMonth', params.salesMonth)
  if (params?.store) q.set('store', params.store)
  if (params?.status) q.set('status', params.status)
  const qs = q.toString()
  const res = await apiFetch(`/api/hr/sales-bonus/batches${qs ? `?${qs}` : ''}`)
  const data = (await res.json()) as { success?: boolean; list?: SalesBonusBatchDto[]; msg?: string }
  if (!res.ok || data.success === false) throw new Error(data.msg || '배치 목록 조회 실패')
  return data.list || []
}

export async function getSalesBonusBatch(id: number): Promise<{
  batch: SalesBonusBatchDto
  lines: SalesBonusLineDto[]
}> {
  const res = await apiFetch(`/api/hr/sales-bonus/batches?id=${id}`)
  const data = (await res.json()) as {
    success?: boolean
    batch?: SalesBonusBatchDto
    lines?: SalesBonusLineDto[]
    msg?: string
  }
  if (!res.ok || data.success === false || !data.batch) {
    throw new Error(data.msg || '배치 조회 실패')
  }
  return { batch: data.batch, lines: data.lines || [] }
}

export async function saveSalesBonusBatchDraft(params: {
  companyKey?: string
  storeCode: string
  salesMonth: string
  payDate?: string
  lineEdits?: {
    employeeId?: number | null
    employeeCode?: string | null
    editedAmount: number | null
  }[]
}): Promise<{ batch: SalesBonusBatchDto; lines: SalesBonusLineDto[] }> {
  const res = await apiFetchWithOffline('/api/hr/sales-bonus/batches', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'draft', ...params }),
  })
  const data = (await res.json()) as {
    success?: boolean
    batch?: SalesBonusBatchDto
    lines?: SalesBonusLineDto[]
    msg?: string
  }
  if (!res.ok || data.success === false || !data.batch) {
    throw new Error(data.msg || '초안 저장 실패')
  }
  return { batch: data.batch, lines: data.lines || [] }
}

export async function submitSalesBonusBatch(batchId: number): Promise<SalesBonusBatchDto> {
  const res = await apiFetchWithOffline('/api/hr/sales-bonus/batches', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'submit', batchId }),
  })
  const data = (await res.json()) as { success?: boolean; batch?: SalesBonusBatchDto; msg?: string }
  if (!res.ok || data.success === false || !data.batch) {
    throw new Error(data.msg || '제출 실패')
  }
  return data.batch
}

export async function approveSalesBonusBatch(batchId: number): Promise<{
  batch: SalesBonusBatchDto
  lines: SalesBonusLineDto[]
  createdAccruals?: number
}> {
  const res = await apiFetchWithOffline('/api/hr/sales-bonus/batches/approve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ batchId }),
  })
  const data = (await res.json()) as {
    success?: boolean
    batch?: SalesBonusBatchDto
    lines?: SalesBonusLineDto[]
    createdAccruals?: number
    msg?: string
  }
  if (!res.ok || data.success === false || !data.batch) {
    throw new Error(data.msg || '승인·회계 반영 실패')
  }
  return { batch: data.batch, lines: data.lines || [], createdAccruals: data.createdAccruals }
}

export async function markSalesBonusBatchPaid(params: {
  batchId: number
  bankAccountId: number
  paidAccrualIds?: number[]
}): Promise<SalesBonusBatchDto> {
  const res = await apiFetchWithOffline('/api/hr/sales-bonus/batches/pay', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  const data = (await res.json()) as { success?: boolean; batch?: SalesBonusBatchDto; msg?: string }
  if (!res.ok || data.success === false || !data.batch) {
    throw new Error(data.msg || '지급 마킹 실패')
  }
  return data.batch
}
