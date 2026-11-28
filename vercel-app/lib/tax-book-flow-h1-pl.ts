/**
 * FlowAccount 2026-01-01~06-30 손익계산서 → 세무 장부 손익 분개.
 * 7/1 Flow 기초(RE에 H1 실적 포함)와 이중계상을 막기 위해
 * 발생(6/30) + 역분개(7/1)로 쓴다. 1~6월 조회에는 발생만, 7월 이후에는 상쇄된다.
 */
import { accountLine } from '@/lib/chart-of-accounts-mapping'
import { roundTaxAmount, taxJournalBalanced, type TaxJournalLineDraft } from '@/lib/tax-book'

export type FlowH1IncomeStatementTotals = {
  /** รวมรายได้สุทธิ */
  netSales: number
  /** รวมรายได้อื่น */
  otherIncome: number
  /** รวมต้นทุนขายสุทธิ */
  costOfSales: number
  /** รวมค่าใช้จ่ายในการขาย (+ บริหาร + อื่น) → 5520 */
  sellingAdminOther: number
  /** รวมค่าเสื่อมราคา ด้อยค่า และการตีราคา → 5500 */
  depreciation: number
  /** กำไร(ขาดทุน) สุทธิ — 검증용 */
  netIncome: number
}

function cellStr(v: unknown): string {
  if (v == null) return ''
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  return String(v).trim()
}

function firstNumberInRow(row: unknown[]): number | null {
  for (const v of row) {
    if (typeof v === 'number' && Number.isFinite(v)) return v
  }
  return null
}

/** Flow งบกำไรขาดทุน 시트(요약)에서 합계 행만 뽑는다. */
export function parseFlowIncomeStatementH1(rows: unknown[][]): FlowH1IncomeStatementTotals | null {
  const byExact = new Map<string, number>()
  let netIncome: number | null = null
  for (const raw of rows) {
    const row = (raw || []) as unknown[]
    const label = cellStr(row[0])
    if (!label) continue
    const n = firstNumberInRow(row)
    if (n == null) continue
    if (label.startsWith('กำไร') || label.includes('ขาดทุน) สุทธิ') || label.includes('กำไร(ขาดทุน)')) {
      netIncome = n
      continue
    }
    byExact.set(label, n)
  }

  const netSales = byExact.get('รวมรายได้สุทธิ')
  const otherIncome = byExact.get('รวมรายได้อื่น') ?? 0
  const costOfSales = byExact.get('รวมต้นทุนขายสุทธิ')
  const sell = byExact.get('รวมค่าใช้จ่ายในการขาย') ?? 0
  const admin = byExact.get('รวมค่าใช้จ่ายในการบริหาร') ?? 0
  const otherExp = byExact.get('รวมค่าใช้จ่ายอื่น') ?? 0
  const depreciation = byExact.get('รวมค่าเสื่อมราคา ด้อยค่า และการตีราคา') ?? 0

  if (netSales == null || costOfSales == null || netIncome == null) return null

  const sellingAdminOther = roundTaxAmount(sell + admin + otherExp)
  return {
    netSales: roundTaxAmount(netSales),
    otherIncome: roundTaxAmount(otherIncome),
    costOfSales: roundTaxAmount(costOfSales),
    sellingAdminOther,
    depreciation: roundTaxAmount(depreciation),
    netIncome: roundTaxAmount(netIncome),
  }
}

/**
 * H1 손익 → ERP 계정 분개. 차대 차이는 3120으로 맞춤(순이익/손실).
 * 매출 4110 · 기타수익 4191 · 매출원가 5110 · 판관·기타 5520.
 */
export function buildFlowH1TaxPlLines(pl: FlowH1IncomeStatementTotals): TaxJournalLineDraft[] {
  const buckets: Record<string, { debit: number; credit: number }> = {}
  const add = (code: string, debit: number, credit: number) => {
    if (!buckets[code]) buckets[code] = { debit: 0, credit: 0 }
    buckets[code].debit += debit
    buckets[code].credit += credit
  }

  if (pl.netSales > 0.005) add('4110', 0, pl.netSales)
  else if (pl.netSales < -0.005) add('4110', -pl.netSales, 0)

  if (pl.otherIncome > 0.005) add('4191', 0, pl.otherIncome)
  else if (pl.otherIncome < -0.005) add('4191', -pl.otherIncome, 0)

  if (pl.costOfSales > 0.005) add('5110', pl.costOfSales, 0)
  else if (pl.costOfSales < -0.005) add('5110', 0, -pl.costOfSales)

  if (pl.sellingAdminOther > 0.005) add('5520', pl.sellingAdminOther, 0)
  else if (pl.sellingAdminOther < -0.005) add('5520', 0, -pl.sellingAdminOther)

  if (pl.depreciation > 0.005) add('5500', pl.depreciation, 0)
  else if (pl.depreciation < -0.005) add('5500', 0, -pl.depreciation)

  let debit = 0
  let credit = 0
  for (const b of Object.values(buckets)) {
    const net = b.debit - b.credit
    if (net > 0.005) debit += net
    else if (net < -0.005) credit += -net
  }
  const diff = roundTaxAmount(debit - credit)
  if (Math.abs(diff) >= 0.005) {
    if (!buckets['3120']) buckets['3120'] = { debit: 0, credit: 0 }
    if (diff > 0) buckets['3120'].credit += diff
    else buckets['3120'].debit += -diff
  }

  const lines: TaxJournalLineDraft[] = []
  for (const code of Object.keys(buckets).sort()) {
    const b = buckets[code]
    const net = roundTaxAmount(b.debit - b.credit)
    if (Math.abs(net) < 0.005) continue
    const meta = accountLine(code)
    lines.push({
      accountCode: code,
      accountName: meta.accountName,
      side: net > 0 ? 'debit' : 'credit',
      amount: Math.abs(net),
    })
  }
  if (!taxJournalBalanced(lines)) throw new Error('UNBALANCED_FLOW_H1_PL')
  return lines
}

/** 발생 분개의 차·대 반전 (7/1 역분개). */
export function reverseTaxJournalLines(lines: TaxJournalLineDraft[]): TaxJournalLineDraft[] {
  return lines.map((ln) => ({
    ...ln,
    side: ln.side === 'debit' ? 'credit' : 'debit',
  }))
}

/** 파일 합계와 분개 순이익(수익−비용)이 맞는지 오차(원). */
export function flowH1PlNetIncomeFromLines(lines: TaxJournalLineDraft[]): number {
  let rev = 0
  let exp = 0
  for (const ln of lines) {
    const c = ln.accountCode
    if (c.startsWith('4')) {
      if (ln.side === 'credit') rev += ln.amount
      else rev -= ln.amount
    } else if (c.startsWith('5')) {
      if (ln.side === 'debit') exp += ln.amount
      else exp -= ln.amount
    }
  }
  return roundTaxAmount(rev - exp)
}
