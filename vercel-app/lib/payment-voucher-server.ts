import {
  supabaseDeleteByFilter,
  supabaseInsert,
  supabaseInsertMany,
  supabaseSelectFilter,
  supabaseUpdate,
  supabaseUpdateByFilter,
} from '@/lib/supabase-server'
import { mergeExpenseAttachmentUrlSources } from '@/lib/expense-attachment-urls'
import {
  bankAccountStoreKeysMatch,
  findBankAccountForStore,
} from '@/lib/bank-account-display'
import { formatPaidBankAccountName } from '@/lib/paid-bank-credit'
import { allocatePaymentVoucherNo } from '@/lib/payment-voucher-allocate'
import {
  distinctStoreNames,
  groupAccrualsForPaymentVouchers,
  type PaymentMethod,
  type PaymentVoucherAccrualInput,
  type PaymentVoucherGroupDraft,
  type PaymentVoucherGroupMode,
} from '@/lib/payment-voucher-build'
import { cleanTaxEntityDisplayName } from '@/lib/tax-entity-scope-label'
import { resolveStoreTaxFilingProfile } from '@/lib/store-tax-filing-profile'
import {
  isAccountingRole,
  isFranchiseeRole,
  isManagerRole,
  isOfficeRole,
} from '@/lib/permissions'

const PMV_ALLOWED_ACCRUAL_STATUS = new Set(['approved', 'partial', 'paid', 'planned'])

export function canAccessPaymentVouchers(role: string): boolean {
  return (
    isOfficeRole(role) ||
    isAccountingRole(role) ||
    isManagerRole(role) ||
    isFranchiseeRole(role)
  )
}

export function paymentVoucherCallerSeesAllStores(role: string): boolean {
  return isOfficeRole(role) || isAccountingRole(role)
}

/** 매장 매니저·가맹은 본인 매장 전표만. 본사·회계는 전체 */
export function paymentVoucherStoreAllowedForCaller(
  storeName: string | null | undefined,
  callerStore: string | null | undefined,
  role: string
): boolean {
  if (paymentVoucherCallerSeesAllStores(role)) return true
  const caller = String(callerStore || '').trim()
  if (!caller) return false
  const store = String(storeName || '')
    .split(',')[0]
    ?.trim() || ''
  if (!store) return false
  return bankAccountStoreKeysMatch(store, caller)
}

export function assertCallerCanAccessPaymentVoucherStore(
  storeName: string | null | undefined,
  callerStore: string | null | undefined,
  role: string
): void {
  if (!paymentVoucherStoreAllowedForCaller(storeName, callerStore, role)) {
    throw new Error('ไม่มีสิทธิ์เข้าถึงใบสำคัญจ่ายของสาขานี้')
  }
}
import {
  buildPaymentVoucherHtml,
  type PaymentVoucherHtmlModel,
} from '@/lib/payment-voucher-html'

export type PaymentVoucherRow = {
  id: number
  voucher_no: string
  payment_date: string
  payee_name: string
  payee_code: string
  store_name: string
  description: string
  payment_method: PaymentMethod
  net_amount: number
  company_name: string
  bank_account_id?: number | null
  bank_account_label?: string | null
  created_by?: string | null
  created_at?: string
  updated_at?: string
}

type BankAccountDbRow = {
  id?: number
  name?: string | null
  bank_name?: string | null
  store?: string | null
}

type ResolvedBankCredit = {
  bankAccountId: number
  label: string
  credit: { code: string; name: string }
}

export type PaymentVoucherDetail = PaymentVoucherRow & {
  lines: {
    id?: number
    expenseAccrualId: number
    sourceDocumentNo: string
    accountCode: string
    accountName: string
    amount: number
    vatAmount: number
    whtAmount: number
    netPayAmount: number
    lineMemo: string
    payeeName?: string
    sortOrder: number
  }[]
  glLines: {
    id?: number
    accountCode: string
    accountName: string
    dr: number
    cr: number
    sortOrder: number
  }[]
  attachmentUrls: string[]
  drTotal: number
  crTotal: number
  balanced: boolean
}

type AccrualDbRow = {
  id?: number
  payee_code?: string | null
  payee_name?: string | null
  store_name?: string | null
  document_no?: string | null
  memo?: string | null
  amount?: number | null
  vat_amount?: number | null
  withholding_tax_amount?: number | null
  account_subject_id?: number | null
  payment_voucher_id?: number | null
  attachment_urls?: string | null
  invoice_photo_url?: string | null
  status?: string | null
}

type SubjectRow = { id?: number; code?: string; name?: string; name_th?: string | null }

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100
}

async function loadSubjectsByIds(ids: number[]): Promise<Map<number, SubjectRow>> {
  const map = new Map<number, SubjectRow>()
  const unique = [...new Set(ids.filter((id) => id > 0))]
  if (unique.length === 0) return map
  const inList = unique.join(',')
  const rows = (await supabaseSelectFilter('account_subjects', `id=in.(${inList})`, {
    select: 'id,code,name,name_th',
    limit: unique.length,
  })) as SubjectRow[]
  for (const r of rows || []) {
    const id = Number(r.id || 0)
    if (id > 0) map.set(id, r)
  }
  return map
}

export async function loadAccrualInputsForVoucher(
  accrualIds: number[]
): Promise<PaymentVoucherAccrualInput[]> {
  const ids = [...new Set(accrualIds.map((n) => Math.floor(Number(n) || 0)).filter((n) => n > 0))]
  if (ids.length === 0) return []
  const inList = ids.join(',')
  let rows: AccrualDbRow[]
  try {
    rows = (await supabaseSelectFilter('expense_accruals', `id=in.(${inList})`, {
      select:
        'id,payee_code,payee_name,store_name,document_no,memo,amount,vat_amount,withholding_tax_amount,account_subject_id,payment_voucher_id,attachment_urls,invoice_photo_url,status',
      limit: ids.length,
    })) as AccrualDbRow[]
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (!/payment_voucher_id|column/i.test(msg)) throw e
    rows = (await supabaseSelectFilter('expense_accruals', `id=in.(${inList})`, {
      select:
        'id,payee_code,payee_name,store_name,document_no,memo,amount,vat_amount,withholding_tax_amount,account_subject_id,attachment_urls,invoice_photo_url,status',
      limit: ids.length,
    })) as AccrualDbRow[]
  }
  const subjectMap = await loadSubjectsByIds(
    (rows || []).map((r) => Number(r.account_subject_id || 0))
  )
  return (rows || []).map((r) => {
    const sid = Number(r.account_subject_id || 0)
    const sub = subjectMap.get(sid)
    const nameTh = String(sub?.name_th || '').trim()
    const nameKo = String(sub?.name || '').trim()
    return {
      id: Number(r.id || 0),
      payeeCode: r.payee_code,
      payeeName: r.payee_name,
      storeName: r.store_name,
      documentNo: r.document_no,
      memo: r.memo,
      amount: Math.abs(Number(r.amount || 0)),
      vatAmount: Math.max(0, Number(r.vat_amount || 0)),
      whtAmount: Math.max(0, Number(r.withholding_tax_amount || 0)),
      accountCode: String(sub?.code || '').trim() || '5520',
      accountName: nameTh || nameKo || String(sub?.code || '5520'),
      paymentVoucherId: r.payment_voucher_id != null ? Number(r.payment_voucher_id) : null,
      status: String(r.status || '').trim().toLowerCase() || null,
    }
  })
}

function bankCreditFromRow(row: BankAccountDbRow): ResolvedBankCredit | null {
  const id = Math.floor(Number(row.id || 0))
  if (id <= 0) return null
  const label = formatPaidBankAccountName({ name: row.name, bankName: row.bank_name })
  if (!label) return null
  return {
    bankAccountId: id,
    label,
    credit: { code: '1110', name: label },
  }
}

async function loadBankAccounts(): Promise<BankAccountDbRow[]> {
  try {
    return ((await supabaseSelectFilter('bank_accounts', 'id=gte.0', {
      select: 'id,name,bank_name,store',
      order: 'store.asc,id.asc',
      limit: 2000,
    })) || []) as BankAccountDbRow[]
  } catch (e) {
    console.warn('loadBankAccounts for PMV:', e)
    return []
  }
}

/** 매장 납세자 프로필 법인명 — Head Office(S&J) 고정 대신 สาขา 기준 */
export async function resolvePaymentVoucherCompanyName(
  storeName: string | null | undefined,
  fallback?: string | null
): Promise<string> {
  const store = String(storeName || '')
    .split(',')[0]
    ?.trim() || ''
  if (store) {
    try {
      const profile = await resolveStoreTaxFilingProfile(store)
      const named = cleanTaxEntityDisplayName(profile.taxpayerName)
      if (named) return named
    } catch (e) {
      console.warn('resolvePaymentVoucherCompanyName:', e)
    }
  }
  return String(fallback || '').trim()
}

async function resolveBankCreditForVoucher(params: {
  paymentMethod: PaymentMethod
  bankAccountId?: number | null
  storeName?: string | null
  accounts: BankAccountDbRow[]
  /** true면 선택 통장이 해당 매장 것이 아닐 때 매장 자동매칭으로 폴백 */
  preferStoreMatchIfBankMismatch?: boolean
}): Promise<ResolvedBankCredit | null> {
  if (params.paymentMethod === 'cash') return null
  const store = String(params.storeName || '').split(',')[0]?.trim() || ''
  const wantId = Math.floor(Number(params.bankAccountId || 0))
  if (wantId > 0) {
    const hit = params.accounts.find((a) => Number(a.id) === wantId)
    if (!hit) throw new Error('ไม่พบบัญชีธนาคารที่เลือก')
    if (
      params.preferStoreMatchIfBankMismatch &&
      store &&
      !bankAccountStoreKeysMatch(hit.store, store)
    ) {
      const matched = findBankAccountForStore(params.accounts, store)
      const resolvedStore = matched ? bankCreditFromRow(matched) : null
      if (resolvedStore) return resolvedStore
    }
    const resolved = bankCreditFromRow(hit)
    if (!resolved) throw new Error('ไม่พบบัญชีธนาคารที่เลือก')
    return resolved
  }
  const matched = findBankAccountForStore(params.accounts, store || params.storeName)
  const resolved = matched ? bankCreditFromRow(matched) : null
  if (!resolved) {
    throw new Error(
      `กรุณาเลือกบัญชีธนาคารสำหรับสาขา ${store || '—'} (โอนเงิน/เช็คต้องระบุเลขบัญชีเครดิต)`
    )
  }
  return resolved
}

async function persistGroup(params: {
  group: PaymentVoucherGroupDraft
  paymentDate: string
  paymentMethod: PaymentMethod
  companyName: string
  descriptionOverride?: string
  createdBy?: string
  bank?: ResolvedBankCredit | null
}): Promise<PaymentVoucherDetail> {
  const { group } = params
  if (!group.balanced) {
    throw new Error(`Dr/Cr ไม่เท่ากัน (ผลต่าง ${round2(group.drTotal - group.crTotal)})`)
  }
  const voucherNo = await allocatePaymentVoucherNo(params.paymentDate)
  const description = String(
    params.descriptionOverride != null ? params.descriptionOverride : group.description || ''
  ).trim()
  const baseRow: Record<string, unknown> = {
    voucher_no: voucherNo,
    payment_date: params.paymentDate,
    payee_name: group.payeeName,
    payee_code: group.payeeCode,
    store_name: group.storeName,
    description,
    payment_method: params.paymentMethod,
    net_amount: group.netAmount,
    company_name: params.companyName || '',
    created_by: params.createdBy || null,
    updated_at: new Date().toISOString(),
  }
  if (params.bank) {
    baseRow.bank_account_id = params.bank.bankAccountId
    baseRow.bank_account_label = params.bank.label
  }
  let inserted: { id?: number }[]
  try {
    inserted = (await supabaseInsert('payment_vouchers', baseRow)) as { id?: number }[]
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (!/bank_account/i.test(msg)) throw e
    delete baseRow.bank_account_id
    delete baseRow.bank_account_label
    inserted = (await supabaseInsert('payment_vouchers', baseRow)) as { id?: number }[]
  }
  const voucherId = Number(inserted?.[0]?.id || 0)
  if (!voucherId) throw new Error('payment_vouchers insert failed')

  await supabaseInsertMany(
    'payment_voucher_lines',
    group.lines.map((l) => ({
      voucher_id: voucherId,
      expense_accrual_id: l.expenseAccrualId,
      source_document_no: l.sourceDocumentNo,
      account_code: l.accountCode,
      account_name: l.accountName,
      amount: l.amount,
      vat_amount: l.vatAmount,
      wht_amount: l.whtAmount,
      net_pay_amount: l.netPayAmount,
      line_memo: l.lineMemo,
      sort_order: l.sortOrder,
    }))
  )
  await supabaseInsertMany(
    'payment_voucher_gl_lines',
    group.glLines.map((l) => ({
      voucher_id: voucherId,
      account_code: l.accountCode,
      account_name: l.accountName,
      dr: l.dr,
      cr: l.cr,
      sort_order: l.sortOrder,
    }))
  )

  for (const line of group.lines) {
    try {
      await supabaseUpdate('expense_accruals', line.expenseAccrualId, {
        payment_voucher_id: voucherId,
        updated_at: new Date().toISOString(),
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (/payment_voucher_id|column/i.test(msg)) {
        throw new Error(
          'payment_voucher_id column missing — run sql/payment_voucher_01_tables.sql first'
        )
      }
      throw e
    }
  }

  return getPaymentVoucherDetail(voucherId)
}

export async function createPaymentVouchersFromAccruals(params: {
  expenseAccrualIds: number[]
  paymentDate: string
  paymentMethod?: PaymentMethod
  forceSeparatePerItem?: boolean
  groupMode?: PaymentVoucherGroupMode
  description?: string
  companyName?: string
  createdBy?: string
  /** โอน/เช็ค 대변 통장. 없으면 그룹 매장으로 자동 매칭 */
  bankAccountId?: number | null
  /** 매장 스코프 — 본사·회계 외에는 본인 매장 건만 */
  callerRole?: string
  callerStore?: string | null
}): Promise<PaymentVoucherDetail[]> {
  const paymentDate = String(params.paymentDate || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) {
    throw new Error('paymentDate must be YYYY-MM-DD')
  }
  const method: PaymentMethod =
    params.paymentMethod === 'cash' || params.paymentMethod === 'cheque'
      ? params.paymentMethod
      : 'transfer'

  const groupMode: PaymentVoucherGroupMode =
    params.groupMode ||
    (params.forceSeparatePerItem === true ? 'separate' : 'combine_all')

  const inputs = await loadAccrualInputsForVoucher(params.expenseAccrualIds)
  if (inputs.length === 0) throw new Error('ไม่พบรายการค่าใช้จ่ายที่เลือก')
  if (inputs.length !== params.expenseAccrualIds.filter((id) => Number(id) > 0).length) {
    const found = new Set(inputs.map((i) => i.id))
    const missing = params.expenseAccrualIds.filter((id) => !found.has(Number(id)))
    throw new Error(`ไม่พบรายการ: ${missing.join(', ')}`)
  }

  const callerRole = String(params.callerRole || '')
  if (callerRole && !paymentVoucherCallerSeesAllStores(callerRole)) {
    const forbidden = inputs.filter(
      (i) => !paymentVoucherStoreAllowedForCaller(i.storeName, params.callerStore, callerRole)
    )
    if (forbidden.length) {
      throw new Error(
        `ไม่มีสิทธิ์สร้างใบสำคัญจ่ายของสาขาอื่น: ${forbidden.map((i) => i.id).join(', ')}`
      )
    }
  }

  const blockedStatus = inputs.filter((i) => {
    const st = String(i.status || '').toLowerCase()
    return st === 'rejected' || (st && !PMV_ALLOWED_ACCRUAL_STATUS.has(st))
  })
  if (blockedStatus.length) {
    throw new Error(
      `มีรายการสถานะไม่อนุญาตให้สร้าง PMV: ${blockedStatus.map((i) => i.id).join(', ')}`
    )
  }
  const zeroAmt = inputs.filter((i) => !(Number(i.amount) > 0))
  if (zeroAmt.length) {
    throw new Error(`มีรายการยอด 0 ไม่สามารถสร้าง PMV: ${zeroAmt.map((i) => i.id).join(', ')}`)
  }

  const stores = distinctStoreNames(inputs)
  const accounts = method === 'cash' ? [] : await loadBankAccounts()
  const forcedBankId = Math.floor(Number(params.bankAccountId || 0)) || null
  const multiStore = stores.length > 1

  let roughGroups: PaymentVoucherGroupDraft[]
  try {
    roughGroups = groupAccrualsForPaymentVouchers(inputs, {
      groupMode,
      paymentMethod: method,
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (msg.startsWith('ALREADY_VOUCHERED:')) {
      throw new Error(`มีรายการที่สร้างใบสำคัญจ่ายแล้ว: ${msg.slice('ALREADY_VOUCHERED:'.length)}`)
    }
    throw e
  }

  const out: PaymentVoucherDetail[] = []
  const createdIds: number[] = []
  const descOverride =
    roughGroups.length === 1 && params.description != null ? String(params.description) : undefined

  try {
    for (const rough of roughGroups) {
      const groupStores = distinctStoreNames(
        rough.lines.map((l) => {
          const src = inputs.find((i) => i.id === l.expenseAccrualId)
          return { storeName: src?.storeName || rough.storeName }
        })
      )
      // build에서 이미 매장 분리 — 혹시 남은 다매장은 스킵 대신 에러(데이터 이상)
      if (groupStores.length > 1) {
        throw new Error(
          'ใบหนึ่งต้องเป็นสาขาเดียวครับ กรุณาแยกสร้างตามสาขา'
        )
      }
      const storeName = groupStores[0] || rough.storeName
      const bank = await resolveBankCreditForVoucher({
        paymentMethod: method,
        bankAccountId: multiStore ? null : forcedBankId,
        storeName,
        accounts,
        preferStoreMatchIfBankMismatch: multiStore,
      })
      const idSet = new Set(rough.lines.map((l) => l.expenseAccrualId))
      const groupInputs = inputs.filter((i) => idSet.has(i.id))
      const rebuilt = groupAccrualsForPaymentVouchers(groupInputs, {
        groupMode: 'combine_all',
        paymentMethod: method,
        bankCredit: bank?.credit || null,
      })
      const group = rebuilt[0]
      if (!group) continue
      if (!(group.netAmount > 0)) {
        throw new Error(`ยอดสุทธิต้องมากกว่า 0 (${group.payeeName})`)
      }
      // 매장 납세 프로필 우선. fallback(본사명)은 프로필 없을 때만 — 잘못된 S&J 고정 방지 위해 빈 값 허용
      const companyName = await resolvePaymentVoucherCompanyName(storeName, params.companyName || '')
      const detail = await persistGroup({
        group: { ...group, storeName },
        paymentDate,
        paymentMethod: method,
        companyName,
        descriptionOverride: descOverride,
        createdBy: params.createdBy,
        bank,
      })
      createdIds.push(detail.id)
      out.push(detail)
    }
  } catch (e) {
    for (const id of createdIds.reverse()) {
      try {
        await deletePaymentVoucher(id)
      } catch (rollbackErr) {
        console.warn('PMV create rollback failed:', id, rollbackErr)
      }
    }
    throw e
  }
  return out
}

export async function listPaymentVouchers(params: {
  startStr?: string
  endStr?: string
  payee?: string
  storeName?: string
  voucherNo?: string
  sourceDocumentNo?: string
  limit?: number
}): Promise<PaymentVoucherRow[]> {
  const limit = Math.min(500, Math.max(1, Number(params.limit) || 200))
  const filters: string[] = []
  if (params.startStr && /^\d{4}-\d{2}-\d{2}$/.test(params.startStr)) {
    filters.push(`payment_date=gte.${params.startStr}`)
  }
  if (params.endStr && /^\d{4}-\d{2}-\d{2}$/.test(params.endStr)) {
    filters.push(`payment_date=lte.${params.endStr}`)
  }
  if (params.voucherNo) {
    filters.push(`voucher_no=ilike.*${encodeURIComponent(String(params.voucherNo).trim())}*`)
  }
  if (params.payee) {
    filters.push(`payee_name=ilike.*${encodeURIComponent(String(params.payee).trim())}*`)
  }
  if (params.storeName) {
    filters.push(`store_name=ilike.*${encodeURIComponent(String(params.storeName).trim())}*`)
  }

  const src = String(params.sourceDocumentNo || '').trim()
  if (src) {
    const lineRows = (await supabaseSelectFilter(
      'payment_voucher_lines',
      `source_document_no=ilike.*${encodeURIComponent(src)}*`,
      { select: 'voucher_id', limit: 500 }
    )) as { voucher_id?: number }[]
    const wantIds = [
      ...new Set(lineRows.map((r) => Number(r.voucher_id || 0)).filter((n) => n > 0)),
    ]
    if (wantIds.length === 0) return []
    filters.push(`id=in.(${wantIds.join(',')})`)
  }

  const filter = filters.length ? filters.join('&') : 'id=gte.0'
  let rows: PaymentVoucherRow[]
  try {
    rows = (await supabaseSelectFilter('payment_vouchers', filter, {
      select:
        'id,voucher_no,payment_date,payee_name,payee_code,store_name,description,payment_method,net_amount,company_name,bank_account_id,bank_account_label,created_by,created_at,updated_at',
      order: 'payment_date.desc,id.desc',
      limit,
    })) as PaymentVoucherRow[]
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (!/bank_account/i.test(msg)) throw e
    rows = (await supabaseSelectFilter('payment_vouchers', filter, {
      select:
        'id,voucher_no,payment_date,payee_name,payee_code,store_name,description,payment_method,net_amount,company_name,created_by,created_at,updated_at',
      order: 'payment_date.desc,id.desc',
      limit,
    })) as PaymentVoucherRow[]
  }
  return rows || []
}

export async function getPaymentVoucherDetail(voucherId: number): Promise<PaymentVoucherDetail> {
  const id = Math.floor(Number(voucherId) || 0)
  if (!id) throw new Error('voucher id required')
  let vouchers: PaymentVoucherRow[]
  try {
    vouchers = (await supabaseSelectFilter('payment_vouchers', `id=eq.${id}`, {
      select:
        'id,voucher_no,payment_date,payee_name,payee_code,store_name,description,payment_method,net_amount,company_name,bank_account_id,bank_account_label,created_by,created_at,updated_at',
      limit: 1,
    })) as PaymentVoucherRow[]
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (!/bank_account/i.test(msg)) throw e
    vouchers = (await supabaseSelectFilter('payment_vouchers', `id=eq.${id}`, {
      select:
        'id,voucher_no,payment_date,payee_name,payee_code,store_name,description,payment_method,net_amount,company_name,created_by,created_at,updated_at',
      limit: 1,
    })) as PaymentVoucherRow[]
  }
  const v = vouchers?.[0]
  if (!v?.id) throw new Error('ไม่พบใบสำคัญจ่าย')

  const lineRows = (await supabaseSelectFilter('payment_voucher_lines', `voucher_id=eq.${id}`, {
    select:
      'id,expense_accrual_id,source_document_no,account_code,account_name,amount,vat_amount,wht_amount,net_pay_amount,line_memo,sort_order',
    order: 'sort_order.asc,id.asc',
    limit: 500,
  })) as Record<string, unknown>[]

  const glRows = (await supabaseSelectFilter('payment_voucher_gl_lines', `voucher_id=eq.${id}`, {
    select: 'id,account_code,account_name,dr,cr,sort_order',
    order: 'sort_order.asc,id.asc',
    limit: 500,
  })) as Record<string, unknown>[]

  const lines = (lineRows || []).map((r) => ({
    id: Number(r.id || 0) || undefined,
    expenseAccrualId: Number(r.expense_accrual_id || 0),
    sourceDocumentNo: String(r.source_document_no || ''),
    accountCode: String(r.account_code || ''),
    accountName: String(r.account_name || ''),
    amount: Number(r.amount || 0),
    vatAmount: Number(r.vat_amount || 0),
    whtAmount: Number(r.wht_amount || 0),
    netPayAmount: Number(r.net_pay_amount || 0),
    lineMemo: String(r.line_memo || ''),
    sortOrder: Number(r.sort_order || 0),
  }))
  const glLines = (glRows || []).map((r) => ({
    id: Number(r.id || 0) || undefined,
    accountCode: String(r.account_code || ''),
    accountName: String(r.account_name || ''),
    dr: Number(r.dr || 0),
    cr: Number(r.cr || 0),
    sortOrder: Number(r.sort_order || 0),
  }))
  const drTotal = round2(glLines.reduce((s, l) => s + l.dr, 0))
  const crTotal = round2(glLines.reduce((s, l) => s + l.cr, 0))

  const accrualIds = lines.map((l) => l.expenseAccrualId).filter((n) => n > 0)
  const attachmentUrls: string[] = []
  const payeeByAccrualId = new Map<number, string>()
  if (accrualIds.length) {
    const accruals = (await supabaseSelectFilter(
      'expense_accruals',
      `id=in.(${accrualIds.join(',')})`,
      {
        select: 'id,attachment_urls,invoice_photo_url,payee_name,payee_code',
        limit: accrualIds.length,
      }
    )) as AccrualDbRow[]
    for (const a of accruals || []) {
      const aid = Number(a.id || 0)
      if (aid > 0) {
        payeeByAccrualId.set(
          aid,
          String(a.payee_name || a.payee_code || '').trim()
        )
      }
      const urls = mergeExpenseAttachmentUrlSources([a.attachment_urls], [
        a.invoice_photo_url ? String(a.invoice_photo_url) : null,
      ])
      for (const u of urls) {
        if (u && !attachmentUrls.includes(u)) attachmentUrls.push(u)
      }
    }
  }

  const linesWithPayee = lines.map((l) => ({
    ...l,
    payeeName: payeeByAccrualId.get(l.expenseAccrualId) || '',
  }))

  // 인쇄·조회는 생성 시점 company_name 고정. 비어 있을 때만 매장 프로필로 보강.
  let companyName = String(v.company_name || '').trim()
  if (!companyName) {
    companyName = await resolvePaymentVoucherCompanyName(v.store_name, '')
  }

  return {
    ...v,
    id,
    company_name: companyName,
    payment_method: (v.payment_method as PaymentMethod) || 'transfer',
    net_amount: Number(v.net_amount || 0),
    lines: linesWithPayee,
    glLines,
    attachmentUrls,
    drTotal,
    crTotal,
    balanced: Math.abs(drTotal - crTotal) < 0.005,
  }
}

/** 설명만 수정 가능 — paymentMethod 변경은 GL과 불일치하므로 금지 */
export async function updatePaymentVoucherMeta(
  voucherId: number,
  patch: { description?: string; paymentMethod?: PaymentMethod; paymentDate?: string }
): Promise<PaymentVoucherDetail> {
  const id = Math.floor(Number(voucherId) || 0)
  if (!id) throw new Error('voucher id required')
  if (patch.paymentMethod != null) {
    throw new Error('ไม่สามารถเปลี่ยนช่องทางชำระเงินหลังสร้างได้ครับ (กระทบ Dr/Cr) กรุณาลบแล้วสร้างใหม่')
  }
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (patch.description != null) row.description = String(patch.description)
  if (patch.paymentDate && /^\d{4}-\d{2}-\d{2}$/.test(patch.paymentDate)) {
    row.payment_date = patch.paymentDate
  }
  await supabaseUpdate('payment_vouchers', id, row)
  return getPaymentVoucherDetail(id)
}

/** PMV 삭제 — 전표 삭제 먼저(CASCADE·SET NULL). 실패 시 잠금 불일치 방지 */
export async function deletePaymentVoucher(voucherId: number): Promise<{ voucherNo: string }> {
  const id = Math.floor(Number(voucherId) || 0)
  if (!id) throw new Error('voucher id required')
  const vouchers = (await supabaseSelectFilter('payment_vouchers', `id=eq.${id}`, {
    select: 'id,voucher_no',
    limit: 1,
  })) as { id?: number; voucher_no?: string }[]
  const v = vouchers?.[0]
  if (!v?.id) throw new Error('ไม่พบใบสำคัญจ่าย')
  const voucherNo = String(v.voucher_no || '')
  await supabaseDeleteByFilter('payment_vouchers', `id=eq.${id}`)
  // FK ON DELETE SET NULL 가 있으면 충분. 없으면 명시 해제.
  try {
    await supabaseUpdateByFilter('expense_accruals', `payment_voucher_id=eq.${id}`, {
      payment_voucher_id: null,
      updated_at: new Date().toISOString(),
    })
  } catch {
    /* ignore — already null via FK or column missing */
  }
  return { voucherNo }
}

export function detailToHtmlModel(detail: PaymentVoucherDetail): PaymentVoucherHtmlModel {
  return {
    companyName: detail.company_name || '',
    voucherNo: detail.voucher_no,
    paymentDate: String(detail.payment_date || '').slice(0, 10),
    payeeName: detail.payee_name,
    storeName: detail.store_name,
    description: detail.description,
    paymentMethod: detail.payment_method || 'transfer',
    bankAccountLabel: String(detail.bank_account_label || '').trim(),
    netAmount: Number(detail.net_amount || 0),
    lines: detail.lines.map((l) => ({
      sourceDocumentNo: l.sourceDocumentNo,
      accountCode: l.accountCode,
      accountName: l.accountName,
      amount: l.amount,
      vatAmount: l.vatAmount,
      whtAmount: l.whtAmount,
      netPayAmount: l.netPayAmount,
      lineMemo: l.lineMemo,
      payeeName: l.payeeName || '',
    })),
    glLines: detail.glLines.map((l) => ({
      accountCode: l.accountCode,
      accountName: l.accountName,
      dr: l.dr,
      cr: l.cr,
    })),
    drTotal: detail.drTotal,
    crTotal: detail.crTotal,
    balanced: detail.balanced,
  }
}

export function paymentVoucherPrintHtml(detail: PaymentVoucherDetail): string {
  return buildPaymentVoucherHtml(detailToHtmlModel(detail))
}
