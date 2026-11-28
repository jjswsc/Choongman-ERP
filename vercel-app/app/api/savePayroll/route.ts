import { NextRequest, NextResponse } from 'next/server'
import { postExpenseAccrualJournal } from '@/lib/accounting-posting'
import { syncOfficePayrollExpenseAccruals } from '@/lib/payroll-office-expense-sync'
import { syncPayrollSsoExpenseAccruals } from '@/lib/payroll-sso-expense-sync'
import { syncTaxWithholdingLedgersFromPayroll } from '@/lib/tax-ledger-auto-sync'
import { assertAccountSubjectNotHeader } from '@/lib/account-subject-header-guard'
import {
  supabaseDeleteByFilter,
  supabaseInsert,
  supabaseSelectFilter,
  supabaseUpdate,
} from '@/lib/supabase-server'
import { storeRowFilter, upsertRowsTenantStore } from '@/lib/saas-store-conflict'
import { requireAuth } from '@/lib/verify-auth'
import { forbidUnlessAdminPayroll } from '@/lib/payroll-admin-gate'
import { parseOr400, savePayrollSchema } from '@/lib/api-validate'
import { isAccountingRole, isOfficeRole, isOfficeStore } from '@/lib/permissions'
import { storesMatchForGradeLookup } from '@/lib/grade-store-key-variants'
import { resolveCanManageOfficePayrollAuth } from '@/lib/office-payroll-auth-server'
import { shiftYearMonth } from '@/lib/payroll-utils'
import { findOverlappingNeighborPeriod } from '@/lib/payroll-cycle'
import { payrollPayYmdForSavedMonth, resolvePayrollPeriodForMonth } from '@/lib/payroll-cycle-settings'
import { normalizeMachineCode } from '@/lib/vendor-code-policy'
import {
  appendSaasTenantFilter,
  assertSaasTenantWritable,
  isMissingSaasTenantColumnError,
  markSaasTenantColumnMissing,
  resolveSaasTenantScope,
  stampSaasTenantId,
  type SaasTenantScope,
} from '@/lib/saas-tenant-scope'

const CHUNK = 50

type PayrollExpenseAccrualRow = {
  id?: number
  payee_code?: string
  status?: string
}

type AccountSubjectRow = {
  id?: number
  code?: string
  name?: string
  type?: string
}

export interface PayrollSaveRow {
  employeeId?: number
  employeeCode?: string
  store: string
  name: string
  dept?: string
  role?: string
  salary?: number
  posAllow?: number
  hazAllow?: number
  diligenceAllow?: number
  birthBonus?: number
  holidayPay?: number
  splBonus?: number
  salesBonus?: number
  dutyPerformanceAllow?: number
  ot15?: number
  ot20?: number
  ot30?: number
  otAmt?: number
  lateMin?: number
  lateDed?: number
  earlyMin?: number
  earlyDed?: number
  sso?: number
  tax?: number
  otherDed?: number
  netPay?: number
  status?: string
}

function withoutPeriodDateCols(row: Record<string, unknown>): Record<string, unknown> {
  const { period_start: _s, period_end: _e, pay_date: _d, ...rest } = row
  return rest
}

/** Omni 등 미배포 DB: early_min/early_ded 없으면 지각 열로 합산해 저장(표 Late = late+early). */
function withoutEarlyLeaveCols(row: Record<string, unknown>): Record<string, unknown> {
  const earlyMin = Number(row.early_min) || 0
  const earlyDed = Number(row.early_ded) || 0
  const { early_min: _em, early_ded: _ed, ...rest } = row
  return {
    ...rest,
    late_min: (Number(rest.late_min) || 0) + earlyMin,
    late_ded: (Number(rest.late_ded) || 0) + earlyDed,
  }
}

function withoutSalesBonusCol(row: Record<string, unknown>): Record<string, unknown> {
  const { sales_bonus: _sb, ...rest } = row
  return rest
}

function withoutDutyPerformanceAllowCol(row: Record<string, unknown>): Record<string, unknown> {
  const { duty_performance_allow: _d, ...rest } = row
  return rest
}

function isMissingPayrollColumnError(em: string): boolean {
  return /42703|column|PGRST204/i.test(em)
}

function toMonthDate(monthStr: string, useLastDay: boolean): string {
  const base = new Date(`${monthStr}-01T12:00:00`)
  if (Number.isNaN(base.getTime())) return `${monthStr}-01`
  if (!useLastDay) return `${monthStr}-01`
  const last = new Date(base.getFullYear(), base.getMonth() + 1, 0)
  return last.toISOString().slice(0, 10)
}

function normalizeToken(src: string): string {
  return String(src || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'na'
}

function buildPayrollPayeeCode(monthStr: string, store: string, name: string, employeeToken?: string): string {
  const emp = normalizeToken(employeeToken || '')
  const suffix = emp && emp !== 'na' ? `-${emp}` : ''
  const base = `payroll-${monthStr}-${normalizeToken(store)}-${normalizeToken(name)}${suffix}`
  return `${base}::wm::expense`
}

function buildEmployeeVendorCode(name: string, employeeId: number, employeeCode: string): string {
  if (employeeId > 0) return normalizeMachineCode(`EMPID:${employeeId}`) || `EMPID:${employeeId}`
  const code = String(employeeCode || '').trim().toUpperCase()
  if (code) return normalizeMachineCode(`EMPCODE:${code}`) || `EMPCODE:${code}`
  return normalizeMachineCode(`EMPNAME:${name}`) || 'EMPNAME:UNKNOWN'
}

/** DB unique 가 (month, lower(trim(store)), employee_id) 인 경우 PostgREST on_conflict=month,store,employee_id 와 불일치 → upsert 가 INSERT 만 시도해 23505 발생 */
function normalizePayrollStoreKey(s: unknown): string {
  return String(s || '')
    .trim()
    .toLowerCase()
}

/**
 * payroll_records: employee_id 있으면 월+직원 id 로 기존 행 조회 후 id 기준 갱신(매장명 대소문자·공백 정규화 키 일치).
 * 없으면 month,store,name upsert.
 */
async function savePayrollRecordsChunk(
  monthStr: string,
  chunk: Record<string, unknown>[],
  tenantScope: SaasTenantScope
) {
  const withEid: Record<string, unknown>[] = []
  const withoutEid: Record<string, unknown>[] = []
  for (const r of chunk) {
    const eid = r.employee_id
    if (eid != null && Number.isFinite(Number(eid)) && Number(eid) > 0) {
      withEid.push(r)
    } else {
      withoutEid.push(r)
    }
  }

  if (withEid.length > 0) {
    const dedup = new Map<string, Record<string, unknown>>()
    for (const r of withEid) {
      const eid = Math.floor(Number(r.employee_id))
      const sk = normalizePayrollStoreKey(r.store)
      dedup.set(`${sk}|${eid}`, r)
    }
    const rowsToSave = [...dedup.values()]
    const eidSet = [...new Set(rowsToSave.map((r) => Math.floor(Number(r.employee_id))))]
    const filter = appendSaasTenantFilter(
      `month=eq.${encodeURIComponent(monthStr)}&employee_id=in.(${eidSet.join(',')})`,
      tenantScope,
      'payroll_records'
    )
    let existing: { id: number; month: string; store: string; employee_id: number }[] | null = null
    try {
      existing = (await supabaseSelectFilter('payroll_records', filter, {
        select: 'id,month,store,employee_id',
        limit: Math.max(200, eidSet.length * 4),
      })) as { id: number; month: string; store: string; employee_id: number }[] | null
    } catch (e) {
      if (isMissingSaasTenantColumnError(e)) {
        markSaasTenantColumnMissing('payroll_records')
        existing = (await supabaseSelectFilter(
          'payroll_records',
          `month=eq.${encodeURIComponent(monthStr)}&employee_id=in.(${eidSet.join(',')})`,
          {
            select: 'id,month,store,employee_id',
            limit: Math.max(200, eidSet.length * 4),
          }
        )) as { id: number; month: string; store: string; employee_id: number }[] | null
      } else {
        throw e
      }
    }

    const existingIdByKey = new Map<string, number>()
    for (const ex of existing || []) {
      const m = String(ex.month || '').slice(0, 7)
      if (m !== monthStr) continue
      const eid = Math.floor(Number(ex.employee_id))
      if (!Number.isFinite(eid) || eid <= 0) continue
      const key = `${normalizePayrollStoreKey(ex.store)}|${eid}`
      const id = Number(ex.id)
      if (!Number.isFinite(id) || id <= 0) continue
      const prev = existingIdByKey.get(key)
      if (prev == null || id < prev) existingIdByKey.set(key, id)
    }

    for (const r of rowsToSave) {
      const eid = Math.floor(Number(r.employee_id))
      const key = `${normalizePayrollStoreKey(r.store)}|${eid}`
      const id = existingIdByKey.get(key)
      if (id != null && id > 0) {
        await supabaseUpdate('payroll_records', id, r)
      } else {
        await supabaseInsert('payroll_records', r)
      }
    }
  }

  if (withoutEid.length > 0) {
    try {
      await upsertRowsTenantStore('payroll_records', 'month,store,name', withoutEid, tenantScope)
    } catch (e) {
      const em = e instanceof Error ? e.message : String(e)
      if (/23505|duplicate|unique/i.test(em)) {
        for (const r of withoutEid) {
          const name = String(r.name || '').trim()
          const store = String(r.store || '').trim()
          const cand = (await supabaseSelectFilter(
            'payroll_records',
            storeRowFilter('name', name, tenantScope, 'payroll_records') +
              `&month=eq.${encodeURIComponent(monthStr)}`,
            { select: 'id,store', limit: 30 }
          )) as { id: number; store: string }[] | null
          const hit = (cand || []).find(
            (x) => normalizePayrollStoreKey(x.store) === normalizePayrollStoreKey(store)
          )
          if (hit?.id) await supabaseUpdate('payroll_records', hit.id, r)
          else await supabaseInsert('payroll_records', r)
        }
      } else {
        throw e
      }
    }
  }
}

async function resolvePayrollAccountSubject(): Promise<{ id: number | null; code: string; name: string }> {
  try {
    const rows = (await supabaseSelectFilter('account_subjects', 'type=eq.expense', {
      select: 'id,code,name,type,is_header',
      order: 'sort_order.asc,code.asc',
      limit: 400,
    })) as (AccountSubjectRow & { is_header?: boolean | null })[] | null
    const list = rows || []
    const picked = list.find((r) => {
      if (r.is_header === true) return false
      const text = `${String(r.code || '')} ${String(r.name || '')}`.toLowerCase()
      return text.includes('급여') || text.includes('salary') || text.includes('wage')
    })
    if (picked?.id) {
      return {
        id: Number(picked.id),
        code: String(picked.code || '5520'),
        name: String(picked.name || '인건비'),
      }
    }
  } catch (_) {}
  return { id: null, code: '5520', name: '인건비' }
}

export async function POST(request: NextRequest) {
  const headers = new Headers()
  headers.set('Access-Control-Allow-Origin', '*')
  const authResult = await requireAuth(request, 'manager')
  if (authResult.errorResponse) {
    authResult.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
    return authResult.errorResponse
  }
  const { auth } = authResult
  const payrollGate = forbidUnlessAdminPayroll(auth.role, headers)
  if (payrollGate) return payrollGate

  const tenantScope = await resolveSaasTenantScope({ auth })
  const tenantWriteErr = assertSaasTenantWritable(tenantScope, {
    tableHint: 'payroll_records',
    label: '급여',
  })
  if (tenantWriteErr) {
    return NextResponse.json({ success: false, msg: tenantWriteErr }, { status: 403, headers })
  }

  try {
    const body = await request.json()
    const bodyForValidation = {
      ...body,
      list: body.list || body.rows || [],
      month: (body.month || body.monthStr || '').slice(0, 7),
    }
    const validated = parseOr400(savePayrollSchema, bodyForValidation, headers)
    if (validated.errorResponse) {
      validated.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
      return validated.errorResponse
    }
    const { list: rawList, month: m, monthStr: ms } = validated.parsed
    const monthStr = (m || ms || '').slice(0, 7)
    let list = rawList as unknown as PayrollSaveRow[]
    const userStore = (auth.store || '').trim()
    const userRole = (auth.role || '').toLowerCase()
    const allowedStores =
      (Array.isArray(auth.allowedStores) ? auth.allowedStores : [])
        .map((s) => String(s || '').trim())
        .filter(Boolean)
        .concat(userStore)
    const isScopedRole =
      !isOfficeRole(userRole) && !isAccountingRole(userRole) &&
      (userRole.includes('manager') || userRole.includes('franchisee'))
    if (isScopedRole) {
      list = list.filter((r) => {
        const rowStore = String(r.store || '').trim()
        return allowedStores.some((s) => storesMatchForGradeLookup(s, rowStore))
      })
    }
    const payrollAuth = await resolveCanManageOfficePayrollAuth(auth)
    const officePayrollAllowed = payrollAuth.canManageOfficePayroll === true
    const officeRows = list.filter((r) => isOfficeStore(String(r.store || '')))
    if (officeRows.length > 0 && !officePayrollAllowed) {
      return NextResponse.json(
        { success: false, msg: '오피스(본사) 급여 저장 권한이 없습니다.' },
        { status: 403, headers }
      )
    }

    const isDraft = String(body.mode || '').toLowerCase() === 'draft'
    const statusValue = isDraft ? '대기' : '확정'
    const cyclePeriod = await resolvePayrollPeriodForMonth(monthStr, tenantScope)

    const neighborMonths = [shiftYearMonth(monthStr, -1), shiftYearMonth(monthStr, 1)].filter(Boolean)
    if (neighborMonths.length > 0 && list.length > 0) {
      const neighborBase = `month=in.(${neighborMonths.map((m) => encodeURIComponent(m)).join(',')})`
      const neighborFilter = appendSaasTenantFilter(neighborBase, tenantScope, 'payroll_records') || neighborBase
      try {
        const neighbors = (await supabaseSelectFilter('payroll_records', neighborFilter, {
          select: 'month,store,name,employee_id,period_start,period_end',
          limit: 10000,
        })) as {
          month?: string
          store?: string
          name?: string
          employee_id?: number | null
          period_start?: string | null
          period_end?: string | null
        }[] | null
        const overlap = findOverlappingNeighborPeriod({
          start: cyclePeriod.start,
          end: cyclePeriod.end,
          employees: list.map((r) => ({
            store: String(r.store || ''),
            name: String(r.name || ''),
            employeeId: r.employeeId,
          })),
          neighbors: (neighbors || []).map((n) => ({
            month: n.month,
            store: String(n.store || ''),
            name: String(n.name || ''),
            employeeId: n.employee_id,
            periodStart: n.period_start,
            periodEnd: n.period_end,
          })),
        })
        if (overlap) {
          return NextResponse.json(
            {
              success: false,
              msg: `${overlap.name}의 근무기간이 ${overlap.month} 급여와 겹칩니다. 주기를 확인한 뒤 다시 저장하세요.`,
            },
            { status: 409, headers }
          )
        }
      } catch (e) {
        const em = e instanceof Error ? e.message : String(e)
        if (!/period_start|period_end|42703|column/i.test(em)) throw e
      }
    }

    const rows: Record<string, unknown>[] = list.map((r) => ({
      month: monthStr,
      store: String(r.store || '').trim(),
      name: String(r.name || '').trim(),
      employee_id:
        r.employeeId != null && Number.isFinite(Number(r.employeeId)) && Number(r.employeeId) > 0
          ? Math.floor(Number(r.employeeId))
          : null,
      employee_code: String(r.employeeCode || '')
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 5),
      dept: String(r.dept || '').trim(),
      role: String(r.role || '').trim(),
      salary: Number(r.salary) || 0,
      pos_allow: Number(r.posAllow) || 0,
      haz_allow: Number(r.hazAllow) || 0,
      diligence_allow: Number(r.diligenceAllow) || 0,
      birth_bonus: Number(r.birthBonus) || 0,
      holiday_pay: Number(r.holidayPay) ?? 0,
      spl_bonus: Number(r.splBonus) || 0,
      sales_bonus: Number(r.salesBonus) || 0,
      duty_performance_allow: Number(r.dutyPerformanceAllow) || 0,
      ot_15: Number(r.ot15) || 0,
      ot_20: Number(r.ot20) || 0,
      ot_30: Number(r.ot30) || 0,
      ot_amt: Number(r.otAmt) || 0,
      late_min: Number(r.lateMin) || 0,
      late_ded: Number(r.lateDed) || 0,
      early_min: Number(r.earlyMin) ?? 0,
      early_ded: Number(r.earlyDed) ?? 0,
      sso: Number(r.sso) || 0,
      tax: Number(r.tax) || 0,
      other_ded: Number(r.otherDed) || 0,
      net_pay: Number(r.netPay) || 0,
      status: statusValue,
      period_start: cyclePeriod.start || null,
      period_end: cyclePeriod.end || null,
      pay_date: cyclePeriod.payYmd || null,
      // 임시저장만 공개 해제. 확정 재저장은 published_at 미포함 → 이미 공지된 슬립 유지
      ...(isDraft ? { published_at: null } : {}),
    })).map((r) => stampSaasTenantId(r, tenantScope, 'payroll_records'))

    for (let j = 0; j < rows.length; j += CHUNK) {
      const chunk = rows.slice(j, j + CHUNK)
      let payload = chunk
      try {
        await savePayrollRecordsChunk(monthStr, payload, tenantScope)
      } catch (e0) {
        const em0 = e0 instanceof Error ? e0.message : String(e0)
        let e: unknown = e0
        if (isMissingPayrollColumnError(em0) && /duty_performance_allow/i.test(em0)) {
          payload = chunk.map(withoutDutyPerformanceAllowCol)
          try {
            await savePayrollRecordsChunk(monthStr, payload, tenantScope)
            continue
          } catch (eDuty) {
            e = eDuty
          }
        }
        const emAfterDuty = e instanceof Error ? e.message : String(e)
        if (isMissingPayrollColumnError(emAfterDuty) && /sales_bonus/i.test(emAfterDuty)) {
          payload = (Array.isArray(payload) ? payload : chunk).map(withoutSalesBonusCol)
          try {
            await savePayrollRecordsChunk(monthStr, payload, tenantScope)
            continue
          } catch (eSb) {
            e = eSb
          }
        }
        const emAfterSb = e instanceof Error ? e.message : String(e)
        if (isMissingPayrollColumnError(emAfterSb) && /early_min|early_ded/i.test(emAfterSb)) {
          payload = (Array.isArray(payload) ? payload : chunk).map(withoutEarlyLeaveCols)
          try {
            await savePayrollRecordsChunk(monthStr, payload, tenantScope)
            continue
          } catch (eEarly) {
            e = eEarly
          }
        }
        const em = e instanceof Error ? e.message : String(e)
        if (/published_at|period_start|period_end|pay_date|42703|column/i.test(em)) {
          const withoutPublished = payload.map((r) => {
            const { published_at: _p, ...rest } = r
            return rest
          })
          try {
            await savePayrollRecordsChunk(monthStr, withoutPublished, tenantScope)
          } catch (e2) {
            const em2 = e2 instanceof Error ? e2.message : String(e2)
            if (/period_start|period_end|pay_date|42703|column/i.test(em2)) {
              const withoutPeriod = withoutPublished.map(withoutPeriodDateCols)
              try {
                await savePayrollRecordsChunk(monthStr, withoutPeriod, tenantScope)
              } catch (e3) {
                const em3 = e3 instanceof Error ? e3.message : String(e3)
                if (/employee_id|employee_code|42703|column/i.test(em3)) {
                  const fallbackChunk = withoutPeriod.map((r) => {
                    const { employee_id: _eid, employee_code: _ecode, ...rest } = r
                    return rest
                  })
                  await upsertRowsTenantStore('payroll_records', 'month,store,name', fallbackChunk, tenantScope)
                } else if (isMissingPayrollColumnError(em3) && /early_min|early_ded/i.test(em3)) {
                  await upsertRowsTenantStore(
                    'payroll_records',
                    'month,store,name',
                    withoutPeriod.map(withoutEarlyLeaveCols),
                    tenantScope
                  )
                } else {
                  throw e3
                }
              }
            } else if (/employee_id|employee_code|42703|column/i.test(em2)) {
              const fallbackChunk = withoutPublished.map((r) => {
                const { employee_id: _eid, employee_code: _ecode, ...rest } = r
                return rest
              })
              await upsertRowsTenantStore('payroll_records', 'month,store,name', fallbackChunk, tenantScope)
            } else {
              throw e2
            }
          }
        } else if (/employee_id|employee_code|42703|column/i.test(em)) {
          const fallbackChunk = payload.map((r) => {
            const { employee_id: _eid, employee_code: _ecode, published_at: _p, ...rest } = r
            return withoutPeriodDateCols(rest)
          })
          await upsertRowsTenantStore('payroll_records', 'month,store,name', fallbackChunk, tenantScope)
        } else {
          throw e
        }
      }
    }

    if (isDraft) {
      return NextResponse.json(
        {
          success: true,
          draft: true,
          msg: `${monthStr} 급여가 임시 저장되었습니다.`,
        },
        { headers }
      )
    }

    const expenseSubject = await resolvePayrollAccountSubject()
    if (expenseSubject.id != null) {
      const hdr = await assertAccountSubjectNotHeader(expenseSubject.id)
      if (!hdr.ok) {
        return NextResponse.json({ success: false, msg: hdr.message }, { status: hdr.status, headers })
      }
    }
    const expenseDate = toMonthDate(monthStr, false)
    const dueDate =
      (await payrollPayYmdForSavedMonth(monthStr, tenantScope)) ||
      cyclePeriod.payYmd ||
      toMonthDate(monthStr, true)
    const monthlyPrefix = `payroll-${monthStr}-`
    const existingAccrualRows = (await supabaseSelectFilter(
      'expense_accruals',
      `payee_code=ilike.${encodeURIComponent(`${monthlyPrefix}%::wm::expense`)}`,
      { select: 'id,payee_code,status', limit: 5000 }
    )) as PayrollExpenseAccrualRow[] | null
    const existingByPayeeCode = new Map<string, PayrollExpenseAccrualRow>()
    for (const row of existingAccrualRows || []) {
      const key = String(row.payee_code || '').trim()
      if (key) existingByPayeeCode.set(key, row)
    }

    let createdAccrualCount = 0
    let updatedAccrualCount = 0
    /** 오피스(본사)는 직원별 지출 행을 만들지 않고 아래에서 매장 합산 1건만 동기화 */
    for (const r of list) {
      const netPay = Math.max(0, Number(r.netPay) || 0)
      const store = String(r.store || '').trim()
      const name = String(r.name || '').trim()
      const employeeCode = String(r.employeeCode || '').trim()
      const employeeId =
        r.employeeId != null && Number.isFinite(Number(r.employeeId)) ? Math.floor(Number(r.employeeId)) : 0
      /** 직원코드 문자열이 바뀌면 payee_code가 달라져 급여·미지급 행이 중복될 수 있음 → employee_id가 있으면 항상 id{n} 고정 */
      const employeeToken = employeeId > 0 ? `id${employeeId}` : employeeCode
      if (!store || !name || netPay <= 0) continue
      if (isOfficeStore(store)) continue

      const payeeCode = buildPayrollPayeeCode(monthStr, store, name, employeeToken)
      const employeeVendorCode = buildEmployeeVendorCode(name, employeeId, employeeCode)
      const memo = `[PAYROLL] ${monthStr} ${store} ${name} 급여`
      const existing = existingByPayeeCode.get(payeeCode)
      const existingId = Number(existing?.id || 0)
      const existingStatus = String(existing?.status || '').toLowerCase()
      if (existingId > 0) {
        if (existingStatus === 'paid') continue
        await supabaseUpdate('expense_accruals', existingId, {
          amount: netPay,
          expense_date: expenseDate,
          due_date: dueDate,
          memo,
          store_name: store,
          account_subject_id: expenseSubject.id,
          status: existingStatus === 'approved' ? 'approved' : 'planned',
          updated_at: new Date().toISOString(),
        })
        const expenseMemo = `급여 발생 ${monthStr} ${name}`.slice(0, 200)
        const payRows = (await supabaseSelectFilter(
          'payable_transactions',
          `expense_accrual_id=eq.${existingId}&ref_type=eq.Expense`,
          { order: 'id.asc', limit: 30, select: 'id' }
        )) as { id?: number }[]
        if (payRows?.length) {
          const keep = payRows[0].id
          if (keep) {
            await supabaseUpdate('payable_transactions', keep, {
              amount: netPay,
              trans_date: expenseDate,
              memo: expenseMemo,
              vendor_code: employeeVendorCode,
              account_subject_id: expenseSubject.id,
              expense_date: expenseDate,
              due_date: dueDate,
            })
          }
          for (const p of payRows.slice(1)) {
            if (p.id) await supabaseDeleteByFilter('payable_transactions', `id=eq.${p.id}`)
          }
        }
        updatedAccrualCount++
        continue
      }

      const inserted = (await supabaseInsert('expense_accruals', {
        payee_code: payeeCode,
        payee_name: name,
        amount: netPay,
        expense_date: expenseDate,
        due_date: dueDate,
        memo,
        store_name: store,
        account_subject_id: expenseSubject.id,
        created_by: auth.name || null,
        status: 'planned',
      })) as { id?: number }[]
      const expenseAccrualId = Number(inserted?.[0]?.id || 0)
      if (!expenseAccrualId) continue

      await supabaseInsert('payable_transactions', {
        vendor_code: employeeVendorCode,
        amount: netPay,
        ref_type: 'Expense',
        ref_id: null,
        trans_date: expenseDate,
        memo: `급여 발생 ${monthStr} ${name}`.slice(0, 200),
        expense_accrual_id: expenseAccrualId,
        account_subject_id: expenseSubject.id,
        expense_date: expenseDate,
        due_date: dueDate,
      })

      try {
        await postExpenseAccrualJournal({
          expenseAccrualId,
          accountingDate: expenseDate,
          amountAbs: netPay,
          expenseAccountCode: expenseSubject.code,
          expenseAccountName: expenseSubject.name,
          expenseAccountSubjectId: expenseSubject.id ?? null,
          memo,
          storeName: store || undefined,
          postedBy: auth.name || undefined,
        })
      } catch (postingErr) {
        console.error('savePayroll posting:', postingErr)
      }

      createdAccrualCount++
    }

    let officeExpenseSync = {
      created: 0,
      updated: 0,
      skippedPaid: 0,
      deleted: 0,
      stores: [] as { store: string; totalBaht: number; employeeCount: number }[],
    }
    try {
      officeExpenseSync = await syncOfficePayrollExpenseAccruals({
        month: monthStr,
        postedBy: auth.name || undefined,
        expenseSubject,
        tenantScope,
        payrollRows: list.map((r) => ({
          store: String(r.store || '').trim(),
          netPay: Number(r.netPay) || 0,
          name: String(r.name || '').trim(),
        })),
      })
      createdAccrualCount += officeExpenseSync.created
      updatedAccrualCount += officeExpenseSync.updated
    } catch (officeSyncErr) {
      console.error('savePayroll office payroll expense sync:', officeSyncErr)
    }

    let ssoExpenseSync = { created: 0, updated: 0, skippedPaid: 0, deleted: 0, stores: [] as { store: string; totalBaht: number; employeeCount: number }[] }
    try {
      ssoExpenseSync = await syncPayrollSsoExpenseAccruals({
        month: monthStr,
        postedBy: auth.name || undefined,
        payrollRows: list.map((r) => ({
          store: String(r.store || '').trim(),
          sso: Number(r.sso) || 0,
          name: String(r.name || '').trim(),
        })),
      })
    } catch (ssoSyncErr) {
      console.error('savePayroll sso expense sync:', ssoSyncErr)
    }

    let whtLedgerSync = { upserted: 0, deleted: 0 }
    try {
      whtLedgerSync = await syncTaxWithholdingLedgersFromPayroll({ months: [monthStr] })
    } catch (whtSyncErr) {
      console.error('savePayroll withholding sync:', whtSyncErr)
    }

    return NextResponse.json(
      {
        success: true,
        msg: `${monthStr} 급여 내역이 DB에 저장되었습니다.`,
        payrollExpenseSync: {
          created: createdAccrualCount,
          updated: updatedAccrualCount,
          office: officeExpenseSync,
        },
        ssoExpenseSync,
        whtLedgerSync,
      },
      { headers }
    )
  } catch (e) {
    console.error('savePayroll:', e)
    return NextResponse.json(
      { success: false, msg: '저장 실패: ' + (e instanceof Error ? e.message : String(e)) },
      { status: 500, headers }
    )
  }
}
