/**
 * งบทดลอง 확장: 기초 / 당기발생 / 기말 (각 Dr·Cr) + 5분류 그룹
 */
import { roundTaxAmount } from '@/lib/tax-book'
import type { TrialBalanceRow } from '@/lib/trial-balance-report'

export type TrialBalanceSection =
  | 'assets'
  | 'liabilities'
  | 'equity'
  | 'revenue'
  | 'expenses'
  | 'other'

export type ExtendedTrialBalanceRow = {
  accountCode: string
  accountName: string | null
  section: TrialBalanceSection
  beginDebit: number
  beginCredit: number
  periodDebit: number
  periodCredit: number
  endDebit: number
  endCredit: number
}

export type ExtendedTrialBalanceSectionBlock = {
  section: TrialBalanceSection
  rows: ExtendedTrialBalanceRow[]
  totals: {
    beginDebit: number
    beginCredit: number
    periodDebit: number
    periodCredit: number
    endDebit: number
    endCredit: number
  }
}

export type ExtendedTrialBalanceResult = {
  sections: ExtendedTrialBalanceSectionBlock[]
  flatRows: ExtendedTrialBalanceRow[]
  grand: {
    beginDebit: number
    beginCredit: number
    periodDebit: number
    periodCredit: number
    endDebit: number
    endCredit: number
  }
  balanceChecks: {
    begin: { balanced: boolean; diff: number }
    period: { balanced: boolean; diff: number }
    end: { balanced: boolean; diff: number }
  }
}

type AggLine = { account_code?: string; account_name?: string | null; side?: string; amount?: number | string }

function round2(n: number): number {
  return roundTaxAmount(n)
}

/** 계정코드·유형으로 5대 분류 */
export function classifyTrialAccount(
  accountCode: string,
  subjectType?: string | null
): TrialBalanceSection {
  const t = String(subjectType || '').trim().toLowerCase()
  if (t === 'asset' || t === 'assets') return 'assets'
  if (t === 'liability' || t === 'liabilities') return 'liabilities'
  if (t === 'equity' || t === 'capital') return 'equity'
  if (t === 'revenue' || t === 'income') return 'revenue'
  if (t === 'expense' || t === 'cost') return 'expenses'
  const code = String(accountCode || '').replace(/\D/g, '')
  const first = code.charAt(0)
  if (first === '1') return 'assets'
  if (first === '2') return 'liabilities'
  if (first === '3') return 'equity'
  if (first === '4') return 'revenue'
  if (first === '5') return 'expenses'
  return 'other'
}

function netToSides(netDebit: number): { debit: number; credit: number } {
  const n = round2(netDebit)
  if (n > 0.005) return { debit: n, credit: 0 }
  if (n < -0.005) return { debit: 0, credit: round2(-n) }
  return { debit: 0, credit: 0 }
}

function aggregateRaw(lines: AggLine[]): Map<string, { debit: number; credit: number; name: string | null }> {
  const map = new Map<string, { debit: number; credit: number; name: string | null }>()
  for (const ln of lines) {
    const code = String(ln.account_code || '').trim()
    if (!code) continue
    const amt = Math.abs(Number(ln.amount) || 0)
    if (amt <= 0) continue
    const cur = map.get(code) || { debit: 0, credit: 0, name: ln.account_name != null ? String(ln.account_name) : null }
    const side = String(ln.side || '').toLowerCase()
    if (side === 'credit') cur.credit += amt
    else cur.debit += amt
    if (!cur.name && ln.account_name) cur.name = String(ln.account_name)
    map.set(code, cur)
  }
  return map
}

const SECTION_ORDER: TrialBalanceSection[] = [
  'assets',
  'liabilities',
  'equity',
  'revenue',
  'expenses',
  'other',
]

export function buildExtendedTrialBalance(params: {
  beginLines: AggLine[]
  periodLines: AggLine[]
  subjectTypeByCode?: Record<string, string | null | undefined>
}): ExtendedTrialBalanceResult {
  const beginAgg = aggregateRaw(params.beginLines)
  const periodAgg = aggregateRaw(params.periodLines)
  const codes = new Set([...beginAgg.keys(), ...periodAgg.keys()])
  const flatRows: ExtendedTrialBalanceRow[] = []

  for (const accountCode of [...codes].sort()) {
    const b = beginAgg.get(accountCode) || { debit: 0, credit: 0, name: null }
    const p = periodAgg.get(accountCode) || { debit: 0, credit: 0, name: null }
    const beginNet = round2(b.debit - b.credit)
    const beginSides = netToSides(beginNet)
    const periodDebit = round2(p.debit)
    const periodCredit = round2(p.credit)
    const endNet = round2(beginNet + periodDebit - periodCredit)
    const endSides = netToSides(endNet)
    const name = p.name || b.name
    const section = classifyTrialAccount(
      accountCode,
      params.subjectTypeByCode?.[accountCode]
    )
    flatRows.push({
      accountCode,
      accountName: name,
      section,
      beginDebit: beginSides.debit,
      beginCredit: beginSides.credit,
      periodDebit,
      periodCredit,
      endDebit: endSides.debit,
      endCredit: endSides.credit,
    })
  }

  const sections: ExtendedTrialBalanceSectionBlock[] = []
  for (const section of SECTION_ORDER) {
    const rows = flatRows.filter((r) => r.section === section)
    if (rows.length === 0) continue
    const totals = {
      beginDebit: round2(rows.reduce((s, r) => s + r.beginDebit, 0)),
      beginCredit: round2(rows.reduce((s, r) => s + r.beginCredit, 0)),
      periodDebit: round2(rows.reduce((s, r) => s + r.periodDebit, 0)),
      periodCredit: round2(rows.reduce((s, r) => s + r.periodCredit, 0)),
      endDebit: round2(rows.reduce((s, r) => s + r.endDebit, 0)),
      endCredit: round2(rows.reduce((s, r) => s + r.endCredit, 0)),
    }
    sections.push({ section, rows, totals })
  }

  const grand = {
    beginDebit: round2(flatRows.reduce((s, r) => s + r.beginDebit, 0)),
    beginCredit: round2(flatRows.reduce((s, r) => s + r.beginCredit, 0)),
    periodDebit: round2(flatRows.reduce((s, r) => s + r.periodDebit, 0)),
    periodCredit: round2(flatRows.reduce((s, r) => s + r.periodCredit, 0)),
    endDebit: round2(flatRows.reduce((s, r) => s + r.endDebit, 0)),
    endCredit: round2(flatRows.reduce((s, r) => s + r.endCredit, 0)),
  }

  const check = (dr: number, cr: number) => {
    const diff = round2(dr - cr)
    return { balanced: Math.abs(diff) < 0.015, diff }
  }

  return {
    sections,
    flatRows,
    grand,
    balanceChecks: {
      begin: check(grand.beginDebit, grand.beginCredit),
      period: check(grand.periodDebit, grand.periodCredit),
      end: check(grand.endDebit, grand.endCredit),
    },
  }
}

/** 기존 2열 TrialBalanceRow 로도 쓸 수 있게 기말만 추출 */
export function extendedToLegacyTrialRows(rows: ExtendedTrialBalanceRow[]): TrialBalanceRow[] {
  return rows.map((r) => ({
    accountCode: r.accountCode,
    accountName: r.accountName,
    debit: r.endDebit,
    credit: r.endCredit,
    netDebit: round2(r.endDebit - r.endCredit),
  }))
}

export function sectionLabelTh(section: TrialBalanceSection): string {
  switch (section) {
    case 'assets':
      return 'สินทรัพย์ (Assets)'
    case 'liabilities':
      return 'หนี้สิน (Liabilities)'
    case 'equity':
      return 'ส่วนของผู้ถือหุ้น (Equity)'
    case 'revenue':
      return 'รายได้ (Revenue)'
    case 'expenses':
      return 'ค่าใช้จ่าย (Expenses)'
    default:
      return 'อื่นๆ (Other)'
  }
}
