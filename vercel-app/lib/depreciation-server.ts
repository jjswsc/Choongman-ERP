/**
 * 고정자산·감가상각 서버 로직
 */
import {
  supabaseSelectFilter,
  supabaseInsert,
  supabaseUpdate,
} from '@/lib/supabase-server'
import { postDepreciationJournal } from '@/lib/accounting-posting'
import { proRateMonthAmount } from '@/lib/fixed-asset-types'

export type FixedAsset = {
  id: number
  asset_code: string
  name: string
  store_name: string
  acquisition_date: string
  acquisition_cost: number
  residual_rate: number
  useful_life_months: number
  depreciation_method: string
  status: string
  disposed_at?: string | null
  memo?: string | null
  asset_account_code?: string | null
  accumulated_depreciation_account_code?: string | null
  depreciation_expense_account_code?: string | null
  asset_type?: string | null
  ready_to_use_date?: string | null
}

/** 정액법 월 상각액 */
function straightLineMonthly(
  acquisitionCost: number,
  residualRate: number,
  usefulLifeMonths: number
): number {
  const depreciable = acquisitionCost * (1 - residualRate / 100)
  return usefulLifeMonths > 0 ? Math.round((depreciable / usefulLifeMonths) * 100) / 100 : 0
}

function assetStartDate(a: FixedAsset): string {
  const ready = String(a.ready_to_use_date || '').slice(0, 10)
  if (/^\d{4}-\d{2}-\d{2}$/.test(ready)) return ready
  return String(a.acquisition_date || '').slice(0, 10)
}

/** 해당 월에 상각 가능한 자산 목록 + 이미 상각된 월 제외 */
export async function getDepreciableAssetsForMonth(yearMonth: string): Promise<
  (FixedAsset & { monthly_amount: number; already_posted: boolean })[]
> {
  const [y, m] = yearMonth.split('-').map(Number)
  const lastDay = new Date(y, m, 0).getDate()
  const lastDayStr = `${yearMonth}-${String(lastDay).padStart(2, '0')}`

  let assets: FixedAsset[]
  try {
    assets = (await supabaseSelectFilter(
      'fixed_assets',
      `status=eq.active&or=(ready_to_use_date.lte.${lastDayStr},and(ready_to_use_date.is.null,acquisition_date.lte.${lastDayStr}))`,
      { select: '*', limit: 500 }
    )) as FixedAsset[]
  } catch {
    assets = (await supabaseSelectFilter(
      'fixed_assets',
      `status=eq.active&acquisition_date=lte.${lastDayStr}`,
      { select: '*', limit: 500 }
    )) as FixedAsset[]
  }

  const existing = (await supabaseSelectFilter(
    'depreciation_entries',
    `year_month=eq.${yearMonth}`,
    { select: 'fixed_asset_id', limit: 500 }
  )) as { fixed_asset_id?: number }[] | null
  const postedIds = new Set((existing || []).map((r) => r.fixed_asset_id).filter(Boolean))

  const result: (FixedAsset & { monthly_amount: number; already_posted: boolean })[] = []
  for (const a of assets || []) {
    const startDate = assetStartDate(a)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) continue
    if (startDate > lastDayStr) continue
    const startY = Number(startDate.slice(0, 4))
    const startM = Number(startDate.slice(5, 7))
    const monthsFromStart =
      startY < y ? (y - startY) * 12 + (m - startM) : startY === y ? m - startM : -1
    if (monthsFromStart < 0) continue
    if (monthsFromStart >= (a.useful_life_months || 60)) continue

    const fullMonthly = straightLineMonthly(
      a.acquisition_cost,
      a.residual_rate,
      a.useful_life_months
    )
    if (fullMonthly <= 0) continue
    const monthly =
      monthsFromStart === 0 ? proRateMonthAmount(fullMonthly, startDate, yearMonth) : fullMonthly

    result.push({
      ...a,
      monthly_amount: monthly,
      already_posted: postedIds.has(a.id),
    })
  }
  return result
}

/** 해당 월 감가상각 실행 (분개까지) */
export async function runDepreciationForMonth(params: {
  yearMonth: string
  storeFilter?: string
  dryRun?: boolean
}): Promise<{ created: number; totalAmount: number }> {
  const { yearMonth, storeFilter, dryRun } = params
  const [y, m] = yearMonth.split('-').map(Number)
  const accountingDate = `${yearMonth}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`

  const candidates = await getDepreciableAssetsForMonth(yearMonth)
  let created = 0
  let totalAmount = 0

  for (const asset of candidates) {
    if (asset.already_posted) continue
    if (storeFilter && storeFilter !== 'All' && asset.store_name !== storeFilter) continue

    const amount = asset.monthly_amount
    if (amount <= 0) continue
    totalAmount += amount

    if (!dryRun) {
      const entryRow = {
        fixed_asset_id: asset.id,
        year_month: yearMonth,
        accounting_date: accountingDate,
        amount,
      }
      const inserted = (await supabaseInsert('depreciation_entries', entryRow)) as {
        id?: number
      }[]
      const entryId = inserted?.[0]?.id

      const jeId = await postDepreciationJournal({
        depreciationEntryId: entryId ?? undefined,
        accountingDate,
        amount,
        assetName: asset.name,
        storeName: asset.store_name,
        memo: `감가상각 ${asset.name} (${yearMonth})`,
        accumulatedDepreciationAccountCode: asset.accumulated_depreciation_account_code || null,
        depreciationExpenseAccountCode: asset.depreciation_expense_account_code || null,
      })
      if (entryId && jeId) {
        await supabaseUpdate('depreciation_entries', entryId, { journal_entry_id: jeId })
      }
      created++
    } else {
      created++
    }
  }
  return { created, totalAmount }
}
