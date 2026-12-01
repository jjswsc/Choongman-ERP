/**
 * 손익계산서 ← 급여(payroll_records) 자연 연동.
 * - 인건비 = net_pay + sso + tax (귀속월 총근로비용, 원천·근로자 SSO 포함)
 * - 귀속월 = payroll_records.month(주기 라벨). 실지급일은 급여 주기 설정(기본 익월 5일)
 * - 같은 스코프에 확정 급여가 있으면 통장/패티의 급여성 출금은 이중 방지를 위해 제외
 */
import { storeMatchesIncomeFilter } from '@/lib/accounting-store-match'
import { looksLikeSsoRemittanceMemo } from '@/lib/bank-transaction-note-meta'
import { isHeadOfficeLikeStoreName } from '@/lib/internal-outbound'
import { isOfficeStore } from '@/lib/permissions'
import { payrollAttributionMonthFromPayYmd } from '@/lib/payroll-utils'
import { supabaseSelectFilterAllPages } from '@/lib/supabase-server'

function isHqPayrollStore(store: string): boolean {
  const s = String(store || '').trim()
  if (!s) return false
  return isOfficeStore(s) || isHeadOfficeLikeStoreName(s) || s.startsWith('Office-')
}

export type PayrollPlAccountMeta = {
  code: string
  name: string
  nameEn?: string | null
  nameTh?: string | null
  type: string
}

export type PayrollPlRecordRow = {
  id?: number
  month?: string
  store?: string
  name?: string
  net_pay?: number
  sso?: number
  tax?: number
  status?: string | null
}

/** net + 근로자 SSO + 원천 = 총인건비. 사업주 SSO는 같은 금액으로 별도 비용 */
export function payrollRecordGrossExpenseBaht(row: {
  net_pay?: number | null
  sso?: number | null
  tax?: number | null
}): number {
  return Math.max(
    0,
    (Number(row.net_pay) || 0) + (Number(row.sso) || 0) + (Number(row.tax) || 0)
  )
}

/** ม.33 사업주 부담 = 근로자 SSO와 동액. 급여 합계(근로자분)와 따로 비용 처리 */
export function employerSsoExpenseFromEmployeeSso(employeeSso: number): number {
  return Math.round(Math.max(0, Number(employeeSso) || 0) * 100) / 100
}

type SsoExpenseSubjectMeta = {
  code: string
  name: string
  nameEn?: string | null
  nameTh?: string | null
  type: string
  pAndLSection?: string | null
}

/**
 * 사업주 SSO 비용 계정.
 * bare `ประกัน`만 보면 5491(เงินประกันที่ตัดเป็นค่าใช้จ่าย)·5490(ค่าเบี้ยประกัน)에 잘못 붙음.
 * ประกันสังคม / SSO / social security / 사회보험 만 인정.
 */
export function isEmployerSsoExpenseAccountText(text: string): boolean {
  const t = String(text || '').toLowerCase()
  if (!t.trim()) return false
  // 보증·보험료·예치금 비용 — SSO 아님
  if (/เงินประกัน|มัดจำ|deposit|ค่าเบี้ยประกัน|insurance\s*premium|prepaid\s*insurance/.test(t)) {
    return false
  }
  return /ประกันสังคม|ประกัน\s*สังคม|sso\b|social\s*security|สังคม|사회보험/.test(t)
}

export function resolveEmployerSsoExpenseSubjectId(
  subjectMeta: Iterable<readonly [number, SsoExpenseSubjectMeta]>
): number | null {
  let named: number | null = null
  for (const [id, meta] of subjectMeta) {
    if (meta.type !== 'expense') continue
    if (meta.pAndLSection === 'cost') continue
    const text = `${meta.code} ${meta.name} ${meta.nameEn || ''} ${meta.nameTh || ''}`
    if (!isEmployerSsoExpenseAccountText(text)) continue
    // 구 시드에서 SSO 비용을 5521로 둔 경우(서비스비 5521과 이름 충돌 시 이름 매칭이 우선 게이트)
    if (String(meta.code || '').trim() === '5521') return id
    if (named == null) named = id
  }
  return named
}

/** 급여에서 사업주 SSO를 비용으로 넣었으면, 같은 납부의 통장·패티는 빼 이중계상을 막는다. */
export function isEmployerSsoCashDuplicate(params: {
  memo?: string | null
  note?: string | null
  accountSubjectId?: number | null
  ssoSubjectId: number | null
  employerSsoOnPayroll: number
}): boolean {
  if (!(params.employerSsoOnPayroll > 0)) return false
  if (looksLikeSsoRemittanceMemo(params.memo) || looksLikeSsoRemittanceMemo(params.note)) return true
  const sid = Number(params.accountSubjectId || 0)
  return params.ssoSubjectId != null && sid > 0 && sid === params.ssoSubjectId
}

export function isPayrollRecordIncludedInPl(status: string | null | undefined): boolean {
  const s = String(status || '').trim()
  if (!s) return true
  if (/취소|cancel|void|삭제|delete|draft|초안|미확정|pending/i.test(s)) return false
  return true
}

const SALARY_MEMO_RE = /급여|salary|월급|ค่าจ้าง|\[payroll\]|payroll-/i

export function isSalaryAccountMeta(meta: PayrollPlAccountMeta | undefined | null): boolean {
  if (!meta) return false
  if (String(meta.code || '').trim() === '5310') return true
  const text = `${meta.code || ''} ${meta.name || ''} ${meta.nameEn || ''} ${meta.nameTh || ''}`.toLowerCase()
  return /급여|salary|wage|ค่าจ้าง|เงินเดือน/.test(text)
}

/** 급여 계정 id 집합 + 대표 계정(5310 우선) */
export function resolveSalaryAccountSubjects(
  subjectMeta: Map<number, PayrollPlAccountMeta>
): { preferredId: number | null; salarySubjectIds: Set<number> } {
  const salarySubjectIds = new Set<number>()
  let preferred5310: number | null = null
  let preferredNamed: number | null = null
  for (const [id, meta] of subjectMeta) {
    if (meta.type !== 'expense') continue
    if (!isSalaryAccountMeta(meta)) continue
    salarySubjectIds.add(id)
    if (String(meta.code || '').trim() === '5310' && preferred5310 == null) preferred5310 = id
    else if (preferredNamed == null) preferredNamed = id
  }
  return { preferredId: preferred5310 ?? preferredNamed, salarySubjectIds }
}

export function isSalaryLikePlExpenseRow(params: {
  accountSubjectId?: number | null
  memo?: string | null
  subjectMeta: Map<number, PayrollPlAccountMeta>
  salarySubjectIds: Set<number>
}): boolean {
  const sid =
    params.accountSubjectId != null && !isNaN(Number(params.accountSubjectId))
      ? Number(params.accountSubjectId)
      : null
  if (sid != null && params.salarySubjectIds.has(sid)) return true
  if (sid != null && isSalaryAccountMeta(params.subjectMeta.get(sid))) return true
  if (params.memo && SALARY_MEMO_RE.test(String(params.memo))) return true
  return false
}

/**
 * 급여성 현금 출금의 손익 귀속월.
 * - 발생일(expense_date)이 지급일(trans_date)과 다른 달이면 발생일 월(이미 귀속 처리된 행)
 * - 같으면 익월 5일 지급 규칙: 1~15일 지급 → 전월
 */
export function salaryCashAttributionYearMonth(params: {
  transDate?: string | null
  expenseDate?: string | null
}): string {
  const exp = String(params.expenseDate || '').slice(0, 10)
  const td = String(params.transDate || '').slice(0, 10)
  const expOk = /^\d{4}-\d{2}-\d{2}$/.test(exp)
  const tdOk = /^\d{4}-\d{2}-\d{2}$/.test(td)
  if (expOk && tdOk && exp.slice(0, 7) !== td.slice(0, 7)) return exp.slice(0, 7)
  const ymd = expOk ? exp : td
  return payrollAttributionMonthFromPayYmd(ymd)
}

export function salaryCashBelongsToPlMonth(params: {
  transDate?: string | null
  expenseDate?: string | null
  plYearMonth: string
}): boolean {
  const pl = String(params.plYearMonth || '').slice(0, 7)
  if (!/^\d{4}-\d{2}$/.test(pl)) return false
  return salaryCashAttributionYearMonth(params) === pl
}

export type SalaryCashPlDecision = 'not-salary' | 'include' | 'skip-payroll-dup' | 'skip-other-month'

export function resolveSalaryCashPlDecision(params: {
  isSalaryLike: boolean
  payrollExpenseThisMonth: number
  transDate?: string | null
  expenseDate?: string | null
  plYearMonth: string
}): SalaryCashPlDecision {
  if (!params.isSalaryLike) return 'not-salary'
  if (!salaryCashBelongsToPlMonth(params)) return 'skip-other-month'
  if (params.payrollExpenseThisMonth > 0) return 'skip-payroll-dup'
  return 'include'
}

export function payrollStoreInIncomeScope(params: {
  store: string
  storeFilter: string
  isHQ: boolean
}): boolean {
  const st = String(params.store || '').trim()
  if (!st) return false
  if (params.isHQ) return isHqPayrollStore(st)
  if (params.storeFilter === 'All') return !isHqPayrollStore(st)
  return storeMatchesIncomeFilter(st, params.storeFilter)
}

export type PayrollPlAggregate = {
  total: number
  /** 직원 부담 사회보험. total(실지급+SSO+원천) 안에 이미 포함 */
  ssoTotal: number
  /** 원천세. total 안에 이미 포함 */
  taxTotal: number
  preferredSubjectId: number | null
  salarySubjectIds: Set<number>
  rowCount: number
  records: {
    id: number
    store: string
    name: string
    amount: number
    netPay: number
    sso: number
    tax: number
  }[]
}

export function aggregatePayrollRecordsForPl(params: {
  rows: PayrollPlRecordRow[]
  storeFilter: string
  isHQ: boolean
  preferredSubjectId: number | null
  salarySubjectIds: Set<number>
}): PayrollPlAggregate {
  const records: PayrollPlAggregate['records'] = []
  let total = 0
  let ssoTotal = 0
  let taxTotal = 0
  for (const r of params.rows) {
    if (!isPayrollRecordIncludedInPl(r.status)) continue
    const store = String(r.store || '').trim()
    if (!payrollStoreInIncomeScope({ store, storeFilter: params.storeFilter, isHQ: params.isHQ })) {
      continue
    }
    const amount = payrollRecordGrossExpenseBaht(r)
    if (!amount) continue
    const id = Number(r.id) || 0
    if (!id) continue
    const sso = Math.max(0, Number(r.sso) || 0)
    const tax = Math.max(0, Number(r.tax) || 0)
    total += amount
    ssoTotal += sso
    taxTotal += tax
    records.push({
      id,
      store,
      name: String(r.name || '').trim() || '—',
      amount,
      netPay: Math.max(0, Number(r.net_pay) || 0),
      sso,
      tax,
    })
  }
  records.sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, 'ko'))
  return {
    total: Math.round(total * 100) / 100,
    ssoTotal: Math.round(ssoTotal * 100) / 100,
    taxTotal: Math.round(taxTotal * 100) / 100,
    preferredSubjectId: params.preferredSubjectId,
    salarySubjectIds: params.salarySubjectIds,
    rowCount: records.length,
    records,
  }
}

export async function loadPayrollAggregateForIncomeStatement(params: {
  yearMonth: string
  storeFilter: string
  isHQ: boolean
  subjectMeta: Map<number, PayrollPlAccountMeta>
}): Promise<PayrollPlAggregate> {
  const { preferredId, salarySubjectIds } = resolveSalaryAccountSubjects(params.subjectMeta)
  const month = String(params.yearMonth || '').slice(0, 7)
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return {
      total: 0,
      ssoTotal: 0,
      taxTotal: 0,
      preferredSubjectId: preferredId,
      salarySubjectIds,
      rowCount: 0,
      records: [],
    }
  }
  let rows: PayrollPlRecordRow[] = []
  try {
    rows = (await supabaseSelectFilterAllPages(
      'payroll_records',
      `month=eq.${encodeURIComponent(month)}`,
      {
        select: 'id,month,store,name,net_pay,sso,tax,status',
        order: 'id.asc',
        pageSize: 8000,
        maxRows: 200_000,
      }
    )) as PayrollPlRecordRow[]
  } catch {
    rows = []
  }
  return aggregatePayrollRecordsForPl({
    rows,
    storeFilter: params.storeFilter,
    isHQ: params.isHQ,
    preferredSubjectId: preferredId,
    salarySubjectIds,
  })
}
