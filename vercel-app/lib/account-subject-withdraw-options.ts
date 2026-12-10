import type { AccountSubjectItem } from '@/lib/api-client'

/**
 * 통장 출금(경비)·지출등록(경비)에서 고르는 계정과목 — 단일 규칙.
 * 범주 1~5(자산·부채·자본·수익·비용) 말단. 이체(transfer)·헤더·중복 5210은 제외.
 * 매출원가(cost) 말단은 포함: 얼음·츄로스처럼 입고 없이 지급하는 원가는 매장 손익(2026-10~)에서
 * 「매입 대금」이 빠지므로 경비 + 원가 계정으로만 매입에 잡힌다.
 */
export const EXPENSE_WITHDRAW_SUBJECT_FETCH = {
  excludeHeaders: true,
} as const

/** 경비 등록·통장 출금(경비) 계정과목 — COA 범주 1~5 */
export const EXPENSE_WITHDRAW_SUBJECT_TYPES = [
  'asset',
  'liability',
  'equity',
  'revenue',
  'expense',
] as const

export type ExpenseWithdrawSubjectType = (typeof EXPENSE_WITHDRAW_SUBJECT_TYPES)[number]

export const TRANSFER_WITHDRAW_SUBJECT_FETCH = {
  forTransfer: true,
  excludeHeaders: true,
} as const

export const FIXED_ASSET_WITHDRAW_SUBJECT_FETCH = {
  type: 'asset' as const,
  excludeHeaders: true,
}

/** 매입 대금(ชำระค่าซื้อ) — 매출원가 계정만. 5111과 중복으로 만든 5210은 제외. */
export const PURCHASE_WITHDRAW_SUBJECT_FETCH = {
  forCost: true,
  excludeHeaders: true,
} as const

const PURCHASE_SUBJECT_CODES_HIDDEN = new Set(['5210'])

const EXPENSE_WITHDRAW_TYPE_SET = new Set<string>(EXPENSE_WITHDRAW_SUBJECT_TYPES)

export function isExpenseWithdrawAccountSubjectType(type: string | null | undefined): boolean {
  return EXPENSE_WITHDRAW_TYPE_SET.has(String(type || '').trim().toLowerCase())
}

/** 경비 용도 드롭다운에서 제외 — 현금·이체 GL (1110 Cash Transfer 등) */
const EXPENSE_WITHDRAW_CODES_HIDDEN = new Set(['1010', '1110'])

function compareAccountSubjectCode(a: AccountSubjectItem, b: AccountSubjectItem): number {
  return String(a.code || '').localeCompare(String(b.code || ''), 'en', { numeric: true })
}

export function filterExpenseWithdrawAccountSubjects(
  items: AccountSubjectItem[]
): AccountSubjectItem[] {
  return items
    .filter((x) => {
      if (x.isHeader) return false
      const code = String(x.code || '').trim()
      if (EXPENSE_WITHDRAW_CODES_HIDDEN.has(code)) return false
      const t = String(x.type || '').trim().toLowerCase()
      if (t === 'transfer') return false
      if (!isExpenseWithdrawAccountSubjectType(t)) return false
      if (t === 'expense' && x.pAndLSection === 'cost' && PURCHASE_SUBJECT_CODES_HIDDEN.has(code)) return false
      return true
    })
    .slice()
    .sort(compareAccountSubjectCode)
}

/** UI SelectGroup용 — 범주 1→5 순, 코드 순 */
export function groupExpenseWithdrawAccountSubjects(
  items: AccountSubjectItem[]
): { type: ExpenseWithdrawSubjectType; items: AccountSubjectItem[] }[] {
  const filtered = filterExpenseWithdrawAccountSubjects(items)
  return EXPENSE_WITHDRAW_SUBJECT_TYPES.map((type) => ({
    type,
    items: filtered
      .filter((x) => String(x.type || '').trim().toLowerCase() === type)
      .slice()
      .sort(compareAccountSubjectCode),
  })).filter((g) => g.items.length > 0)
}

/** 매입 대금에서 고르는 계정 — 매출원가(cost) 말단. 5110 헤더·중복 5210 제외. */
export function filterPurchaseWithdrawAccountSubjects(
  items: AccountSubjectItem[]
): AccountSubjectItem[] {
  return items.filter((x) => {
    if (x.type !== 'expense' || x.pAndLSection !== 'cost' || x.isHeader) return false
    const code = String(x.code || '').trim()
    return !PURCHASE_SUBJECT_CODES_HIDDEN.has(code)
  })
}

export function isAllowedPurchaseAccountSubject(row: {
  code?: string | null
  type?: string | null
  pAndLSection?: string | null
  isHeader?: boolean | null
}): boolean {
  return (
    filterPurchaseWithdrawAccountSubjects([
      {
        code: String(row.code || ''),
        name: '',
        type: String(row.type || 'expense'),
        pAndLSection: row.pAndLSection ?? null,
        isHeader: Boolean(row.isHeader),
        sortOrder: 0,
      },
    ]).length === 1
  )
}

export function filterTransferWithdrawAccountSubjects(
  items: AccountSubjectItem[]
): AccountSubjectItem[] {
  return items.filter((x) => x.type === 'transfer')
}

/** 고정자산 취득 — BS 자산 계정만 (손익 비용 계정 제외) */
export function filterFixedAssetAccountSubjects(
  items: AccountSubjectItem[]
): AccountSubjectItem[] {
  return items.filter((x) => String(x.type || '').toLowerCase() === 'asset')
}
