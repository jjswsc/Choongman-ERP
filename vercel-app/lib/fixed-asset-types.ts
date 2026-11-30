/**
 * 고정자산 유형 → 자산/누계상각 계정·기본 내용연수(년)
 * TD 매핑: 1461↔1470, 1462↔1471, 1463↔1473, 1464↔1474 / 레거시 통합 1490
 */

export type FixedAssetTypeCode =
  | 'office_equipment'
  | 'computer'
  | 'office_furniture'
  | 'building_improvements'
  | 'legacy_other'

export type FixedAssetTypeDef = {
  code: FixedAssetTypeCode
  /** 태국어 표시명 */
  nameTh: string
  nameEn: string
  nameKo: string
  assetAccountCode: string
  accumDepAccountCode: string
  expenseAccountCode: string
  /** 기본 내용연수(년) */
  defaultUsefulLifeYears: number
}

export const FIXED_ASSET_TYPES: readonly FixedAssetTypeDef[] = [
  {
    code: 'office_equipment',
    nameTh: 'อุปกรณ์สำนักงาน',
    nameEn: 'Office Equipment',
    nameKo: '사무기기',
    assetAccountCode: '1461',
    accumDepAccountCode: '1470',
    expenseAccountCode: '5500',
    defaultUsefulLifeYears: 5,
  },
  {
    code: 'computer',
    nameTh: 'คอมพิวเตอร์',
    nameEn: 'Computer',
    nameKo: '컴퓨터',
    assetAccountCode: '1462',
    accumDepAccountCode: '1471',
    expenseAccountCode: '5500',
    defaultUsefulLifeYears: 3,
  },
  {
    code: 'office_furniture',
    nameTh: 'เครื่องตกแต่งสำนักงาน',
    nameEn: 'Office Furniture/Fixtures',
    nameKo: '사무 비품·인테리어',
    assetAccountCode: '1463',
    accumDepAccountCode: '1473',
    expenseAccountCode: '5500',
    defaultUsefulLifeYears: 5,
  },
  {
    code: 'building_improvements',
    nameTh: 'ส่วนปรับปรุงอาคาร',
    nameEn: 'Building Improvements',
    nameKo: '건물개량(인테리어·임차개량)',
    assetAccountCode: '1464',
    accumDepAccountCode: '1474',
    expenseAccountCode: '5500',
    defaultUsefulLifeYears: 10,
  },
  {
    code: 'legacy_other',
    nameTh: 'สินทรัพย์ถาวรอื่น (1490)',
    nameEn: 'Other fixed assets (legacy 1490)',
    nameKo: '기타 유형자산(구 1490)',
    assetAccountCode: '1490',
    accumDepAccountCode: '1470',
    expenseAccountCode: '5500',
    defaultUsefulLifeYears: 5,
  },
] as const

export function getFixedAssetType(code: string | null | undefined): FixedAssetTypeDef {
  const c = String(code || '').trim() as FixedAssetTypeCode
  return FIXED_ASSET_TYPES.find((t) => t.code === c) || FIXED_ASSET_TYPES[FIXED_ASSET_TYPES.length - 1]
}

export function resolveFixedAssetTypeByAssetAccount(
  assetAccountCode: string | null | undefined
): FixedAssetTypeDef {
  const code = String(assetAccountCode || '').trim()
  const hit = FIXED_ASSET_TYPES.find((t) => t.assetAccountCode === code)
  return hit || getFixedAssetType('legacy_other')
}

/** 내용연수(년) → 월 */
export function usefulLifeYearsToMonths(years: number): number {
  const y = Math.max(0.083, Number(years) || 0)
  return Math.max(1, Math.round(y * 12))
}

/** 월 → 년(표시용, 소수 1자리) */
export function usefulLifeMonthsToYears(months: number): number {
  const m = Math.max(1, Math.floor(Number(months) || 1))
  return Math.round((m / 12) * 10) / 10
}

/** 정액법 연간 상각률 % = 100 / years (잔존 제외 전 기준 표시용) */
export function straightLineDepreciationRatePct(usefulLifeYears: number): number {
  const y = Math.max(0.083, Number(usefulLifeYears) || 0)
  return Math.round((100 / y) * 100) / 100
}

export function buildDepreciationSchedule(params: {
  acquisitionCost: number
  residualRate: number
  usefulLifeMonths: number
  readyToUseDate: string
}): {
  monthlyFull: number
  yearlyFull: number
  endDate: string
  rows: { yearMonth: string; amount: number; accum: number; nbv: number }[]
} {
  const cost = Math.max(0, Number(params.acquisitionCost) || 0)
  const residualRate = Math.min(100, Math.max(0, Number(params.residualRate) || 0))
  const months = Math.max(1, Math.floor(Number(params.usefulLifeMonths) || 1))
  const depreciable = cost * (1 - residualRate / 100)
  const monthlyFull = months > 0 ? Math.round((depreciable / months) * 100) / 100 : 0
  const yearlyFull = Math.round(monthlyFull * 12 * 100) / 100
  const ready = String(params.readyToUseDate || '').slice(0, 10)
  const startYm = ready.slice(0, 7)
  const rows: { yearMonth: string; amount: number; accum: number; nbv: number }[] = []
  let accum = 0
  let ym = startYm
  for (let i = 0; i < months; i++) {
    let amount = monthlyFull
    if (i === 0 && /^\d{4}-\d{2}-\d{2}$/.test(ready)) {
      amount = proRateMonthAmount(monthlyFull, ready, ym)
    }
    if (i === months - 1) {
      const remain = Math.round((depreciable - accum) * 100) / 100
      amount = Math.max(0, remain)
    }
    accum = Math.round((accum + amount) * 100) / 100
    const nbv = Math.round((cost - accum) * 100) / 100
    rows.push({ yearMonth: ym, amount, accum, nbv })
    ym = nextYearMonth(ym)
  }
  const endDate = monthEndDate(rows[rows.length - 1]?.yearMonth || startYm)
  return { monthlyFull, yearlyFull, endDate, rows }
}

export function proRateMonthAmount(fullMonthly: number, readyYmd: string, yearMonth: string): number {
  const full = Math.max(0, Number(fullMonthly) || 0)
  if (full <= 0) return 0
  const ready = String(readyYmd || '').slice(0, 10)
  const ym = String(yearMonth || '').slice(0, 7)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ready) || ready.slice(0, 7) !== ym) return full
  const y = Number(ym.slice(0, 4))
  const m = Number(ym.slice(5, 7))
  const daysInMonth = new Date(y, m, 0).getDate()
  const day = Number(ready.slice(8, 10))
  const daysUsed = Math.max(0, daysInMonth - day + 1)
  return Math.round(((full * daysUsed) / daysInMonth) * 100) / 100
}

function nextYearMonth(ym: string): string {
  const y = Number(ym.slice(0, 4))
  const m = Number(ym.slice(5, 7))
  if (m === 12) return `${y + 1}-01`
  return `${y}-${String(m + 1).padStart(2, '0')}`
}

function monthEndDate(ym: string): string {
  const y = Number(ym.slice(0, 4))
  const m = Number(ym.slice(5, 7))
  const d = new Date(y, m, 0).getDate()
  return `${ym}-${String(d).padStart(2, '0')}`
}
