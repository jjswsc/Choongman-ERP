/**
 * 매출 보너스 독립 배치 — draft/submit/approve(월말 발생)/pay
 * 급여 payroll_records.sales_bonus 와 분리. 확정 급여를 덮어쓰지 않음.
 */
import {
  supabaseDeleteByFilter,
  supabaseInsert,
  supabaseSelectFilter,
  supabaseUpdate,
} from '@/lib/supabase-server'
import { postExpenseAccrualJournal } from '@/lib/accounting-posting'
import { assertAccountSubjectNotHeader } from '@/lib/account-subject-header-guard'
import { lastDayOfMonthYmd, ymdForDayOfMonth } from '@/lib/payroll-cycle'
import { shiftYearMonth } from '@/lib/payroll-utils'
import { calcSalesBonusPreviewForStores } from '@/lib/sales-bonus/calc-store-month-server'
import type { NextRequest } from 'next/server'

export type SalesBonusBatchStatus = 'draft' | 'submitted' | 'approved' | 'paid' | 'void'

export type SalesBonusBatchRow = {
  id: number
  company_key?: string | null
  store_code: string
  sales_month: string
  pay_date: string
  status: SalesBonusBatchStatus
  sales_total?: number | null
  total_bonus?: number | null
  accrual_posted_at?: string | null
  paid_at?: string | null
  bank_account_id?: number | null
  notes?: string | null
  created_by?: string | null
  updated_by?: string | null
  created_at?: string
  updated_at?: string
}

export type SalesBonusLineRow = {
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
  explain_json?: unknown
  expense_accrual_id?: number | null
}

export function defaultSalesBonusPayDate(salesMonth: string, payoutDay = 5): string {
  const next = shiftYearMonth(String(salesMonth || '').slice(0, 7), 1)
  if (!next) return ''
  return ymdForDayOfMonth(next, Math.min(28, Math.max(1, Math.floor(payoutDay) || 5)))
}

export function linePayableAmount(line: Pick<SalesBonusLineRow, 'final_amount' | 'edited_amount'>): number {
  if (line.edited_amount != null && Number.isFinite(Number(line.edited_amount))) {
    return Math.max(0, Number(line.edited_amount) || 0)
  }
  return Math.max(0, Number(line.final_amount) || 0)
}

export type SalesBonusLineEditInput = {
  employeeId?: number | null
  employeeCode?: string | null
  editedAmount: number | null
}

/** API body / client → 정규화된 수동 조정 맵 */
export function buildSalesBonusEditMaps(lineEdits?: SalesBonusLineEditInput[] | null): {
  byEmployeeId: Map<number, number | null>
  byEmployeeCode: Map<string, number | null>
} {
  const byEmployeeId = new Map<number, number | null>()
  const byEmployeeCode = new Map<string, number | null>()
  for (const raw of lineEdits || []) {
    if (!raw || typeof raw !== 'object') continue
    const e = raw as SalesBonusLineEditInput & {
      employee_id?: number | null
      employee_code?: string | null
      edited_amount?: number | null
    }
    const amountRaw = e.editedAmount !== undefined ? e.editedAmount : e.edited_amount
    const amount =
      amountRaw == null
        ? null
        : Number.isFinite(Number(amountRaw))
          ? Math.max(0, Number(amountRaw) || 0)
          : null
    const empId = Math.floor(Number(e.employeeId ?? e.employee_id ?? 0))
    const code = String(e.employeeCode ?? e.employee_code ?? '')
      .trim()
      .toLowerCase()
    if (empId > 0) byEmployeeId.set(empId, amount)
    else if (code) byEmployeeCode.set(code, amount)
  }
  return { byEmployeeId, byEmployeeCode }
}

export function resolveEditedAmountForEmployee(params: {
  employeeId?: number | null
  employeeCode?: string | null
  editMaps: ReturnType<typeof buildSalesBonusEditMaps>
  previousEdited?: number | null
}): number | null {
  const empId = Math.floor(Number(params.employeeId || 0))
  const code = String(params.employeeCode || '')
    .trim()
    .toLowerCase()
  if (empId > 0 && params.editMaps.byEmployeeId.has(empId)) {
    return params.editMaps.byEmployeeId.get(empId)!
  }
  if (code && params.editMaps.byEmployeeCode.has(code)) {
    return params.editMaps.byEmployeeCode.get(code)!
  }
  if (params.previousEdited != null && Number.isFinite(Number(params.previousEdited))) {
    return Math.max(0, Number(params.previousEdited) || 0)
  }
  return null
}

export function buildSalesBonusPayeeCode(
  salesMonth: string,
  store: string,
  employeeId: number,
  employeeName: string
): string {
  const ym = String(salesMonth || '').slice(0, 7)
  const st = String(store || '').trim().replace(/\s+/g, '_')
  const token =
    employeeId > 0
      ? `id${employeeId}`
      : String(employeeName || '')
          .trim()
          .replace(/\s+/g, '_')
          .slice(0, 40)
  return `sales-bonus-${ym}-${st}-${token}::wm::expense`
}

export function buildSalesBonusEmployeeVendorCode(
  name: string,
  employeeId: number,
  employeeCode: string
): string {
  if (employeeId > 0) return `emp-id${employeeId}`
  const code = String(employeeCode || '').trim()
  if (code) return `emp-${code}`
  return `emp-${String(name || '').trim().replace(/\s+/g, '_').slice(0, 40)}`
}

/** 해당 매장·매출월이 이미 급여 sales_bonus 에 들어갔는지 */
export async function findPayrollSalesBonusConflict(params: {
  storeCode: string
  salesMonth: string
}): Promise<{ conflict: boolean; sampleMonth?: string; sampleName?: string }> {
  const store = String(params.storeCode || '').trim()
  const salesMonth = String(params.salesMonth || '').slice(0, 7)
  if (!store || !/^\d{4}-\d{2}$/.test(salesMonth)) return { conflict: false }

  // 급여 월은 보통 매출월 또는 익월(지급 귀속). 둘 다 검사.
  const next = shiftYearMonth(salesMonth, 1)
  const months = [salesMonth, next].filter(Boolean) as string[]
  for (const month of months) {
    const rows = (await supabaseSelectFilter(
      'payroll_records',
      `month=eq.${encodeURIComponent(month)}&store=eq.${encodeURIComponent(store)}&sales_bonus=gt.0`,
      { select: 'id,month,name,sales_bonus', limit: 3 }
    )) as { id?: number; month?: string; name?: string; sales_bonus?: number }[] | null
    if (rows && rows.length > 0) {
      return {
        conflict: true,
        sampleMonth: String(rows[0].month || month),
        sampleName: String(rows[0].name || ''),
      }
    }
  }
  return { conflict: false }
}

async function resolveBonusExpenseSubject(): Promise<{
  id: number | null
  code: string
  name: string
}> {
  try {
    const rows = (await supabaseSelectFilter('account_subjects', 'type=eq.expense', {
      select: 'id,code,name,is_header',
      order: 'sort_order.asc,code.asc',
      limit: 400,
    })) as { id?: number; code?: string; name?: string; is_header?: boolean | null }[] | null
    const list = rows || []
    const picked =
      list.find((r) => {
        if (r.is_header === true) return false
        const c = String(r.code || '')
        return c === '5310' || c === '5320'
      }) ||
      list.find((r) => {
        if (r.is_header === true) return false
        const text = `${String(r.code || '')} ${String(r.name || '')}`.toLowerCase()
        return (
          text.includes('보너스') ||
          text.includes('bonus') ||
          text.includes('급여') ||
          text.includes('salary')
        )
      })
    if (picked?.id) {
      return {
        id: Number(picked.id),
        code: String(picked.code || '5310'),
        name: String(picked.name || '인건비'),
      }
    }
  } catch {
    /* ignore */
  }
  return { id: null, code: '5310', name: '인건비' }
}

export async function listSalesBonusBatches(params: {
  salesMonth?: string
  storeCode?: string
  status?: string
  limit?: number
}): Promise<SalesBonusBatchRow[]> {
  const parts: string[] = []
  if (params.salesMonth) parts.push(`sales_month=eq.${encodeURIComponent(params.salesMonth)}`)
  if (params.storeCode && params.storeCode !== '__all__') {
    parts.push(`store_code=eq.${encodeURIComponent(params.storeCode)}`)
  }
  if (params.status) parts.push(`status=eq.${encodeURIComponent(params.status)}`)
  const filter = parts.length ? parts.join('&') : 'id=gt.0'
  const rows = (await supabaseSelectFilter('sales_bonus_batches', filter, {
    select: '*',
    order: 'sales_month.desc,store_code.asc',
    limit: params.limit ?? 200,
  })) as SalesBonusBatchRow[] | null
  return rows || []
}

export async function getSalesBonusBatchWithLines(batchId: number): Promise<{
  batch: SalesBonusBatchRow
  lines: SalesBonusLineRow[]
} | null> {
  const batches = (await supabaseSelectFilter('sales_bonus_batches', `id=eq.${batchId}`, {
    select: '*',
    limit: 1,
  })) as SalesBonusBatchRow[] | null
  const batch = batches?.[0]
  if (!batch?.id) return null
  const lines = (await supabaseSelectFilter('sales_bonus_lines', `batch_id=eq.${batchId}`, {
    select: '*',
    order: 'employee_name.asc',
    limit: 2000,
  })) as SalesBonusLineRow[] | null
  return { batch, lines: lines || [] }
}

export async function upsertDraftSalesBonusBatch(params: {
  companyKey?: string
  storeCode: string
  salesMonth: string
  payDate?: string
  request?: NextRequest
  userName?: string
  lineEdits?: SalesBonusLineEditInput[]
}): Promise<{ batch: SalesBonusBatchRow; lines: SalesBonusLineRow[] }> {
  const storeCode = String(params.storeCode || '').trim()
  const salesMonth = String(params.salesMonth || '').slice(0, 7)
  if (!storeCode) throw new Error('매장을 선택하세요.')
  if (!/^\d{4}-\d{2}$/.test(salesMonth)) throw new Error('매출월은 YYYY-MM 형식이어야 합니다.')

  const conflict = await findPayrollSalesBonusConflict({ storeCode, salesMonth })
  if (conflict.conflict) {
    throw new Error(
      `이미 급여에 매출 보너스가 포함된 달입니다 (${conflict.sampleMonth} ${conflict.sampleName || ''}). 확정 급여를 수정하지 말고, 해당 월은 배치를 만들지 마세요.`
    )
  }

  const previews = await calcSalesBonusPreviewForStores({
    month: salesMonth,
    storeCodes: [storeCode],
    request: params.request,
  })
  const preview = previews[0]
  if (!preview) throw new Error('미리보기를 계산하지 못했습니다.')

  const payDate =
    String(params.payDate || '').slice(0, 10) ||
    preview.period.payYmd ||
    defaultSalesBonusPayDate(salesMonth, preview.settings.payoutDay || 5)

  const existing = (await supabaseSelectFilter(
    'sales_bonus_batches',
    `store_code=eq.${encodeURIComponent(storeCode)}&sales_month=eq.${encodeURIComponent(salesMonth)}&status=neq.void`,
    { select: '*', limit: 1 }
  )) as SalesBonusBatchRow[] | null
  const ex = existing?.[0]
  if (ex && (ex.status === 'approved' || ex.status === 'paid')) {
    throw new Error('이미 승인·지급된 배치입니다. 수정할 수 없습니다.')
  }

  const editMaps = buildSalesBonusEditMaps(params.lineEdits)
  const prevByEmpId = new Map<number, number | null>()
  const prevByCode = new Map<string, number | null>()
  if (ex?.id) {
    const oldLines = (await supabaseSelectFilter('sales_bonus_lines', `batch_id=eq.${ex.id}`, {
      select: 'employee_id,employee_code,edited_amount',
      limit: 2000,
    })) as Pick<SalesBonusLineRow, 'employee_id' | 'employee_code' | 'edited_amount'>[] | null
    for (const ol of oldLines || []) {
      if (ol.edited_amount == null || !Number.isFinite(Number(ol.edited_amount))) continue
      const prev = Math.max(0, Number(ol.edited_amount) || 0)
      const oid = Math.floor(Number(ol.employee_id || 0))
      const ocode = String(ol.employee_code || '')
        .trim()
        .toLowerCase()
      if (oid > 0) prevByEmpId.set(oid, prev)
      else if (ocode) prevByCode.set(ocode, prev)
    }
  }

  const linePayloads = preview.employees
    .map((emp) => {
      const finalAmount = Math.max(0, Number(emp.result.finalAmount) || 0)
      const empId = emp.employeeId > 0 ? emp.employeeId : null
      const empCode = emp.employeeCode || null
      const prevEdited =
        (empId != null && prevByEmpId.has(empId)
          ? prevByEmpId.get(empId)!
          : empCode && prevByCode.has(String(empCode).trim().toLowerCase())
            ? prevByCode.get(String(empCode).trim().toLowerCase())!
            : null) ?? null
      const edited = resolveEditedAmountForEmployee({
        employeeId: empId,
        employeeCode: empCode,
        editMaps,
        previousEdited: prevEdited,
      })
      const payable =
        edited != null && Number.isFinite(edited) ? Math.max(0, Number(edited) || 0) : finalAmount
      return {
        employee_id: empId,
        employee_code: empCode,
        employee_name: emp.name,
        store_code: emp.store || storeCode,
        role: emp.role || null,
        base_amount: emp.result.baseAmount,
        multiplier: emp.result.multiplier,
        role_amount: emp.result.roleAmount,
        absence_days: emp.result.absenceDays,
        penalty_pct: emp.result.penaltyPct,
        penalty_amount: emp.result.penaltyAmount,
        final_amount: finalAmount,
        edited_amount: edited,
        explain_json: emp.result.explain || [],
        _payable: payable,
      }
    })
    .filter((l) => l._payable > 0 || l.final_amount > 0)

  const totalBonus = linePayloads.reduce((s, l) => s + (l._payable > 0 ? l._payable : l.final_amount), 0)
  const now = new Date().toISOString()
  let batchId = Number(ex?.id || 0)

  if (batchId > 0) {
    await supabaseUpdate('sales_bonus_batches', batchId, {
      company_key: String(params.companyKey || '').trim(),
      pay_date: payDate,
      status: 'draft',
      sales_total: preview.salesTotal,
      total_bonus: totalBonus,
      updated_by: params.userName || null,
      updated_at: now,
    })
    await supabaseDeleteByFilter('sales_bonus_lines', `batch_id=eq.${batchId}`)
  } else {
    const inserted = (await supabaseInsert('sales_bonus_batches', {
      company_key: String(params.companyKey || '').trim(),
      store_code: storeCode,
      sales_month: salesMonth,
      pay_date: payDate,
      status: 'draft',
      sales_total: preview.salesTotal,
      total_bonus: totalBonus,
      created_by: params.userName || null,
      updated_by: params.userName || null,
    })) as { id?: number }[]
    batchId = Number(inserted?.[0]?.id || 0)
    if (!batchId) throw new Error('배치 저장에 실패했습니다.')
  }

  for (const l of linePayloads) {
    const { _payable, ...row } = l
    void _payable
    await supabaseInsert('sales_bonus_lines', {
      ...row,
      batch_id: batchId,
    })
  }

  const got = await getSalesBonusBatchWithLines(batchId)
  if (!got) throw new Error('배치를 다시 읽지 못했습니다.')
  return got
}

export async function submitSalesBonusBatch(params: {
  batchId: number
  userName?: string
}): Promise<SalesBonusBatchRow> {
  const got = await getSalesBonusBatchWithLines(params.batchId)
  if (!got) throw new Error('배치를 찾을 수 없습니다.')
  if (got.batch.status !== 'draft' && got.batch.status !== 'submitted') {
    throw new Error('초안·제출 상태에서만 제출할 수 있습니다.')
  }
  await supabaseUpdate('sales_bonus_batches', params.batchId, {
    status: 'submitted',
    updated_by: params.userName || null,
    updated_at: new Date().toISOString(),
  })
  const again = await getSalesBonusBatchWithLines(params.batchId)
  return again!.batch
}

export async function approveSalesBonusBatch(params: {
  batchId: number
  userName?: string
}): Promise<{ batch: SalesBonusBatchRow; lines: SalesBonusLineRow[]; createdAccruals: number }> {
  const got = await getSalesBonusBatchWithLines(params.batchId)
  if (!got) throw new Error('배치를 찾을 수 없습니다.')
  const { batch, lines } = got
  if (batch.status === 'paid') throw Object.assign(new Error('이미 지급된 배치입니다.'), { status: 409 })
  if (batch.status === 'approved' && batch.accrual_posted_at) {
    throw Object.assign(new Error('이미 회계(발생) 반영된 배치입니다.'), { status: 409 })
  }
  if (batch.status !== 'draft' && batch.status !== 'submitted' && batch.status !== 'approved') {
    throw new Error('이 상태에서는 승인할 수 없습니다.')
  }

  const conflict = await findPayrollSalesBonusConflict({
    storeCode: batch.store_code,
    salesMonth: batch.sales_month,
  })
  if (conflict.conflict) {
    throw new Error(
      `이미 급여에 매출 보너스가 포함된 달입니다 (${conflict.sampleMonth}). 이중 계상을 막기 위해 승인할 수 없습니다.`
    )
  }

  const expenseSubject = await resolveBonusExpenseSubject()
  if (expenseSubject.id != null) {
    const hdr = await assertAccountSubjectNotHeader(expenseSubject.id)
    if (!hdr.ok) throw new Error(hdr.message)
  }

  const expenseDate = lastDayOfMonthYmd(batch.sales_month)
  const dueDate = String(batch.pay_date || '').slice(0, 10) || defaultSalesBonusPayDate(batch.sales_month)
  let created = 0

  for (const line of lines) {
    const amount = linePayableAmount(line)
    if (amount <= 0) continue
    if (line.expense_accrual_id && Number(line.expense_accrual_id) > 0) {
      throw Object.assign(new Error('이미 발생 전표가 연결된 라인이 있습니다.'), { status: 409 })
    }
    const empId = Number(line.employee_id || 0)
    const payeeCode = buildSalesBonusPayeeCode(
      batch.sales_month,
      line.store_code || batch.store_code,
      empId,
      line.employee_name
    )
    const existing = (await supabaseSelectFilter(
      'expense_accruals',
      `payee_code=eq.${encodeURIComponent(payeeCode)}`,
      { select: 'id,status', limit: 1 }
    )) as { id?: number; status?: string }[] | null
    if (existing?.[0]?.id) {
      throw Object.assign(
        new Error(`이미 동일 보너스 발생이 있습니다: ${payeeCode}`),
        { status: 409 }
      )
    }

    const memo = `[SALES_BONUS] ${batch.sales_month} ${batch.store_code} ${line.employee_name}`
    const inserted = (await supabaseInsert('expense_accruals', {
      payee_code: payeeCode,
      payee_name: line.employee_name,
      amount,
      expense_date: expenseDate,
      due_date: dueDate,
      memo,
      store_name: line.store_code || batch.store_code,
      account_subject_id: expenseSubject.id,
      created_by: params.userName || null,
      status: 'approved',
      approved_by: params.userName || null,
      approved_at: new Date().toISOString(),
    })) as { id?: number }[]
    const expenseAccrualId = Number(inserted?.[0]?.id || 0)
    if (!expenseAccrualId) throw new Error('지출 발생 저장 실패')

    const vendorCode = buildSalesBonusEmployeeVendorCode(
      line.employee_name,
      empId,
      String(line.employee_code || '')
    )
    await supabaseInsert('payable_transactions', {
      vendor_code: vendorCode,
      amount,
      ref_type: 'Expense',
      ref_id: null,
      trans_date: expenseDate,
      memo: `매출보너스 발생 ${batch.sales_month} ${line.employee_name}`.slice(0, 200),
      expense_accrual_id: expenseAccrualId,
      account_subject_id: expenseSubject.id,
      expense_date: expenseDate,
      due_date: dueDate,
    })

    try {
      await postExpenseAccrualJournal({
        expenseAccrualId,
        accountingDate: expenseDate,
        amountAbs: amount,
        expenseAccountCode: expenseSubject.code,
        expenseAccountName: expenseSubject.name,
        expenseAccountSubjectId: expenseSubject.id,
        memo,
        storeName: line.store_code || batch.store_code,
        postedBy: params.userName || undefined,
      })
    } catch (e) {
      console.error('approveSalesBonusBatch posting:', e)
    }

    await supabaseUpdate('sales_bonus_lines', line.id, {
      expense_accrual_id: expenseAccrualId,
      updated_at: new Date().toISOString(),
    })
    created++
  }

  await supabaseUpdate('sales_bonus_batches', batch.id, {
    status: 'approved',
    accrual_posted_at: new Date().toISOString(),
    updated_by: params.userName || null,
    updated_at: new Date().toISOString(),
  })

  const again = await getSalesBonusBatchWithLines(batch.id)
  return { batch: again!.batch, lines: again!.lines, createdAccruals: created }
}

export async function markSalesBonusBatchPaid(params: {
  batchId: number
  bankAccountId: number
  userName?: string
  /** 이미 executeExpensePayment 로 지급한 accrual id 목록 */
  paidAccrualIds: number[]
}): Promise<SalesBonusBatchRow> {
  const got = await getSalesBonusBatchWithLines(params.batchId)
  if (!got) throw new Error('배치를 찾을 수 없습니다.')
  if (got.batch.status === 'paid') {
    throw Object.assign(new Error('이미 지급 처리된 배치입니다.'), { status: 409 })
  }
  if (got.batch.status !== 'approved') {
    throw new Error('승인(회계 반영) 후에만 지급할 수 있습니다.')
  }
  const expected = got.lines
    .filter((l) => linePayableAmount(l) > 0 && l.expense_accrual_id)
    .map((l) => Number(l.expense_accrual_id))
  const paidSet = new Set(params.paidAccrualIds.map((n) => Number(n)))
  for (const id of expected) {
    if (!paidSet.has(id)) {
      throw new Error('일부 라인 지급이 완료되지 않았습니다.')
    }
  }
  await supabaseUpdate('sales_bonus_batches', params.batchId, {
    status: 'paid',
    paid_at: new Date().toISOString(),
    bank_account_id: params.bankAccountId,
    updated_by: params.userName || null,
    updated_at: new Date().toISOString(),
  })
  const again = await getSalesBonusBatchWithLines(params.batchId)
  return again!.batch
}

/** 세금·리포트: 지급월 기준 paid 라인 합산 */
export async function sumPaidSalesBonusByPayMonth(params: {
  payMonth: string
  storeCode?: string
}): Promise<{ employeeId: number | null; employeeName: string; storeCode: string; amount: number }[]> {
  const payMonth = String(params.payMonth || '').slice(0, 7)
  if (!/^\d{4}-\d{2}$/.test(payMonth)) return []
  const start = `${payMonth}-01`
  const end = lastDayOfMonthYmd(payMonth)
  const batchFilter = [
    `status=eq.paid`,
    `pay_date=gte.${start}`,
    `pay_date=lte.${end}`,
  ]
  if (params.storeCode) {
    batchFilter.push(`store_code=eq.${encodeURIComponent(params.storeCode)}`)
  }
  const batches = (await supabaseSelectFilter('sales_bonus_batches', batchFilter.join('&'), {
    select: 'id,store_code,pay_date',
    limit: 500,
  })) as { id?: number; store_code?: string }[] | null
  const out: { employeeId: number | null; employeeName: string; storeCode: string; amount: number }[] =
    []
  for (const b of batches || []) {
    if (!b.id) continue
    const lines = (await supabaseSelectFilter('sales_bonus_lines', `batch_id=eq.${b.id}`, {
      select: 'employee_id,employee_name,store_code,final_amount,edited_amount',
      limit: 2000,
    })) as SalesBonusLineRow[] | null
    for (const l of lines || []) {
      const amount = linePayableAmount(l)
      if (amount <= 0) continue
      out.push({
        employeeId: l.employee_id != null ? Number(l.employee_id) : null,
        employeeName: String(l.employee_name || ''),
        storeCode: String(l.store_code || b.store_code || ''),
        amount,
      })
    }
  }
  return out
}
