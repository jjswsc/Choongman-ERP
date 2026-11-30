import { NextRequest, NextResponse } from 'next/server'
import { supabaseDeleteByFilter, supabaseInsert, supabaseSelectFilter } from '@/lib/supabase-server'
import { getBangkokTodayDateString } from '@/lib/bangkok-time'
import { deleteJournalEntriesBySource, postExpenseAccrualJournal } from '@/lib/accounting-posting'
import { assertAccountSubjectNotHeader } from '@/lib/account-subject-header-guard'
import { isAllowedPurchaseAccountSubject } from '@/lib/account-subject-withdraw-options'
import { expenseAccrualNetPayable } from '@/lib/expense-accrual-net'
import {
  isMissingWhtItemsColumnError,
  parseExpenseWhtItemsFromBody,
  serializeExpenseWhtItems,
  sumExpenseWhtTax,
} from '@/lib/expense-wht-items'
import { moneyEqual, parseMoneyAmount } from '@/lib/money-amount'
import { syncExpenseAccrualInputVatLedger } from '@/lib/expense-input-vat-ledger'
import { isPrepaymentAccrualCategory, parseCardAccountIdFromPayeeCode } from '@/lib/prepayment-accrual-categories'
import { isAccountingRole, isOfficeRole } from '@/lib/permissions'
import { requireAuth } from '@/lib/verify-auth'
import { storesMatchForGradeLookup } from '@/lib/grade-store-key-variants'
import { canonicalOfficeStore } from '@/lib/office-store-canonical'
import { normalizeExpenseAttachmentUrlsInput } from '@/lib/expense-attachment-urls'
import {
  assertSaasTenantWritable,
  isMissingSaasTenantColumnError,
  markSaasTenantColumnMissing,
  resolveSaasTenantScope,
  stampSaasTenantId,
} from '@/lib/saas-tenant-scope'
import { allocateExpenseDocumentNo } from '@/lib/expense-document-no-server'
import {
  invoiceReceivedFromDocumentType,
  parseExpenseDocumentTypeInput,
} from '@/lib/expense-document-type'
import {
  loadVendorBankByCode,
  syncVendorBankFromExpense,
} from '@/lib/expense-vendor-bank-sync'
import {
  DEFAULT_FIXED_ASSET_ACCOUNT_CODES,
  insertFixedAssetFromExpense,
  resolveAccountSubjectByCodes,
} from '@/lib/fixed-asset-from-expense'
import { linkFixedAssetToExpenseAccrual } from '@/lib/fixed-asset-expense-accrual'
import { isTaxSettlementWithdrawalCategory } from '@/lib/bank-transaction-note-meta'
import { resolvePayableVendorCode } from '@/lib/payable-vendor-code'

function callerSeesAllAccrualStores(role: string): boolean {
  return isOfficeRole(role) || isAccountingRole(role)
}

type AccountSubjectRow = { id?: number; code?: string; name?: string; name_en?: string }

function normalizeWithdrawalCategory(mainRaw: string, subRaw: string, explicitRaw: string): string {
  const explicit = String(explicitRaw || '').trim().toLowerCase()
  if (explicit) return explicit
  const main = String(mainRaw || '').trim().toLowerCase()
  const sub = String(subRaw || '').trim().toLowerCase()
  if (main === 'purchase') return sub === 'advance' ? 'purchase_advance' : 'purchase_payment'
  if (main === 'expense') return sub === 'advance' ? 'expense_advance' : 'expense'
  if (main === 'fixed_asset') return 'fixed_asset'
  if (main === 'transfer') {
    const ex = String(explicitRaw || '').trim().toLowerCase()
    if (ex === 'transfer_to_petty' || ex === 'bank_card_bill') return ex
    return 'transfer'
  }
  if (main === 'loan') return sub === 'given' ? 'loan_given' : 'loan_repayment'
  if (main === 'tax') {
    if (sub === 'vat') return 'tax_vat'
    if (sub === 'corporate') return 'tax_corporate'
    if (sub === 'sso') return 'tax_sso'
    return 'tax_withholding'
  }
  if (main === 'correction') return 'correction'
  if (main === 'dividend') return 'dividend'
  return 'expense'
}

function encodePayeeCode(payeeCode: string, withdrawalCategory: string): string {
  const base = String(payeeCode || '').trim()
  const cat = String(withdrawalCategory || '').trim().toLowerCase() || 'expense'
  if (!base) return `auto_${cat}::wm::${cat}`
  if (base.includes('::wm::')) return base
  return `${base}::wm::${cat}`
}

function autoPayeeNameByCategory(withdrawalCategory: string): string {
  const cat = String(withdrawalCategory || '').toLowerCase()
  const map: Record<string, string> = {
    purchase_payment: '매입 대금',
    purchase_advance: '매입 선급',
    expense: '경비',
    expense_advance: '경비 선급',
    fixed_asset: '고정자산',
    transfer: '이체',
    transfer_to_petty: '패티캐시 보충 청구',
    bank_card_bill: '카드 대금 청구',
    loan_repayment: '대출 상환',
    loan_given: '대여',
    tax_vat: '부가세',
    tax_withholding: '원천세',
    tax_corporate: '법인세',
    tax_sso: '사회보험(SSO)',
    correction: '정정',
    dividend: '배당/사유 인출',
  }
  return map[cat] || '지출'
}

async function rollbackNewExpenseAccrual(expenseAccrualId: number): Promise<void> {
  const id = Number(expenseAccrualId || 0)
  if (!id) return
  try {
    await supabaseDeleteByFilter('payable_transactions', `expense_accrual_id=eq.${id}`)
  } catch {
    /* payable 미생성일 수 있음 */
  }
  try {
    await deleteJournalEntriesBySource('expense_accrual', id)
  } catch {
    /* 분개 미생성일 수 있음 */
  }
  await supabaseDeleteByFilter('expense_accruals', `id=eq.${id}`)
}

function isPayableNotNullError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err)
  return /\b23502\b/.test(msg) || /null value in column "?vendor_code"?/i.test(msg)
}

export async function POST(request: NextRequest) {
  const headers = new Headers()
  headers.set('Access-Control-Allow-Origin', '*')
  headers.set('Content-Type', 'application/json')

  try {
    const authResult = await requireAuth(request, 'manager')
    if (authResult.errorResponse) {
      authResult.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
      authResult.errorResponse.headers.set('Content-Type', 'application/json')
      return authResult.errorResponse
    }
    const auth = authResult.auth
    const tenantScope = await resolveSaasTenantScope({ auth })
    const tenantError =
      assertSaasTenantWritable(tenantScope, {
        tableHint: 'expense_accruals',
        label: '지출 발생',
      }) ||
      assertSaasTenantWritable(tenantScope, {
        tableHint: 'payable_transactions',
        label: '미지급 거래',
      })
    if (tenantError) {
      return NextResponse.json({ success: false, message: tenantError }, { status: 400, headers })
    }
    const body = await request.json()
    const userName = String(auth.name || body.userName || body.user_name || '').trim()

    const categoryMain = String(body.categoryMain || body.category_main || '').trim().toLowerCase()
    const categorySub = String(body.categorySub || body.category_sub || '').trim().toLowerCase()
    const withdrawalCategory = normalizeWithdrawalCategory(
      categoryMain,
      categorySub,
      String(body.withdrawalCategory || body.withdrawal_category || '')
    )
    const inputPayeeCode = String(body.payeeCode || body.payee_code || body.vendorCode || body.vendor_code || '').trim()
    const inputPayeeName = String(body.payeeName || body.payee_name || '').trim()
    const payeeName = inputPayeeName || inputPayeeCode || autoPayeeNameByCategory(withdrawalCategory)
    const payeeCode = inputPayeeCode || `auto_${withdrawalCategory}`
    const encodedPayeeCode = encodePayeeCode(payeeCode, withdrawalCategory)
    const amount = parseMoneyAmount(body.amount)
    const vatAmount = Math.max(0, parseMoneyAmount(body.vatAmount ?? body.vat_amount ?? 0))
    const parsedWhtItems = parseExpenseWhtItemsFromBody(body as { withholdingTaxItems?: unknown; withholding_tax_items?: unknown })
    const withholdingTaxAmountRaw = Math.max(0, parseMoneyAmount(body.withholdingTaxAmount ?? body.withholding_tax_amount ?? 0))
    const withholdingTaxAmount =
      parsedWhtItems && parsedWhtItems.length > 0 ? sumExpenseWhtTax(parsedWhtItems) : withholdingTaxAmountRaw
    const withholdingTaxItemsJson = serializeExpenseWhtItems(parsedWhtItems || [])
    const netPayable = expenseAccrualNetPayable(amount, withholdingTaxAmount)
    const expenseDate = String(body.expenseDate || body.expense_date || getBangkokTodayDateString()).slice(0, 10)
    const dueDateRaw = String(body.dueDate || body.due_date || '').trim()
    const dueDate = dueDateRaw ? dueDateRaw.slice(0, 10) : null
    const memo = String(body.memo || '').trim()
    const storeName = canonicalOfficeStore(String(body.storeName || body.store_name || '').trim())
    const accountSubjectIdRaw = body.accountSubjectId ?? body.account_subject_id
    let accountSubjectId =
      accountSubjectIdRaw != null && !isNaN(Number(accountSubjectIdRaw)) ? Number(accountSubjectIdRaw) : null
    const userRole = String(auth.role || '').trim()
    const callerStore = String(auth.store || '').trim()
    const allowedStores = (
      Array.isArray(auth.allowedStores) ? auth.allowedStores : []
    )
      .map((s) => String(s || '').trim())
      .filter(Boolean)
      .concat(callerStore)

    if (!callerSeesAllAccrualStores(userRole)) {
      if (!storeName) {
        return NextResponse.json({ success: false, message: '매장을 선택해 주세요.' }, { status: 400, headers })
      }
      const storeAllowed = allowedStores.some((s) => storesMatchForGradeLookup(s, storeName))
      if (!storeAllowed) {
        return NextResponse.json(
          { success: false, message: '선택한 매장에 대한 등록 권한이 없습니다.' },
          { status: 403, headers }
        )
      }
    }

    if ((withdrawalCategory === 'purchase_payment' || withdrawalCategory === 'purchase_advance') && !inputPayeeCode) {
      return NextResponse.json({ success: false, message: '매입처를 입력해 주세요.' }, { status: 400, headers })
    }
    if (
      (withdrawalCategory === 'expense' ||
        withdrawalCategory === 'expense_advance' ||
        withdrawalCategory === 'fixed_asset') &&
      !inputPayeeCode &&
      !inputPayeeName
    ) {
      return NextResponse.json({ success: false, message: '지급처 코드/식별값을 입력해 주세요.' }, { status: 400, headers })
    }
    if (withdrawalCategory === 'transfer_to_petty' && !storeName) {
      return NextResponse.json({ success: false, message: '패티캐시 매장을 선택해 주세요.' }, { status: 400, headers })
    }
    if (withdrawalCategory === 'bank_card_bill' && !parseCardAccountIdFromPayeeCode(inputPayeeCode)) {
      return NextResponse.json({ success: false, message: '카드를 선택해 주세요.' }, { status: 400, headers })
    }
    if (amount <= 0) {
      return NextResponse.json({ success: false, message: '금액을 입력해 주세요.' }, { status: 400, headers })
    }
    if (netPayable <= 0) {
      return NextResponse.json(
        {
          success: false,
          message: '실제 지급액이 0 이하입니다. 총액(세금포함)이 원천징수 이상인지 확인해 주세요.',
        },
        { status: 400, headers }
      )
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) {
      return NextResponse.json({ success: false, message: '비용 발생일 형식이 올바르지 않습니다.' }, { status: 400, headers })
    }
    if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      return NextResponse.json({ success: false, message: '지급예정일 형식이 올바르지 않습니다.' }, { status: 400, headers })
    }

    const isPurchaseAccrual =
      withdrawalCategory === 'purchase_payment' || withdrawalCategory === 'purchase_advance'
    if (isPurchaseAccrual && (accountSubjectId == null || Number(accountSubjectId) <= 0)) {
      return NextResponse.json(
        { success: false, message: '매입 계정과목을 선택해 주세요.' },
        { status: 400, headers }
      )
    }

    if (accountSubjectId != null && !isNaN(Number(accountSubjectId))) {
      const hdr = await assertAccountSubjectNotHeader(Number(accountSubjectId))
      if (!hdr.ok) {
        return NextResponse.json({ success: false, message: hdr.message }, { status: hdr.status, headers })
      }
      if (isPurchaseAccrual) {
        const purchaseRows = (await supabaseSelectFilter(
          'account_subjects',
          `id=eq.${Number(accountSubjectId)}`,
          { select: 'id,code,type,p_and_l_section,is_header', limit: 1 }
        )) as { code?: string; type?: string; p_and_l_section?: string | null; is_header?: boolean }[] | null
        const purchaseSubject = purchaseRows?.[0]
        if (
          !purchaseSubject ||
          !isAllowedPurchaseAccountSubject({
            code: purchaseSubject.code,
            type: purchaseSubject.type,
            pAndLSection: purchaseSubject.p_and_l_section,
            isHeader: purchaseSubject.is_header,
          })
        ) {
          return NextResponse.json(
            { success: false, message: '매입 대금은 매출원가 계정(5111 식품원재료 등)만 선택할 수 있습니다.' },
            { status: 400, headers }
          )
        }
      }
    } else if (withdrawalCategory === 'fixed_asset') {
      const resolvedAsset = await resolveAccountSubjectByCodes(DEFAULT_FIXED_ASSET_ACCOUNT_CODES)
      if (resolvedAsset) accountSubjectId = resolvedAsset.id
    }

    const attachmentRaw = (body as { attachmentUrls?: unknown; attachment_urls?: unknown }).attachmentUrls
      ?? (body as { attachmentUrls?: unknown; attachment_urls?: unknown }).attachment_urls
    let attachmentUrlsJson: string | null = null
    if (attachmentRaw != null) {
      const attachmentResult = normalizeExpenseAttachmentUrlsInput(attachmentRaw)
      if (!attachmentResult.ok) {
        return NextResponse.json({ success: false, message: attachmentResult.message }, { status: 400, headers })
      }
      attachmentUrlsJson = attachmentResult.json
    }

    const invoiceReceived = body.invoiceReceived ?? body.invoice_received
    const documentTypeParsed = parseExpenseDocumentTypeInput(
      (body as { documentType?: unknown; document_type?: unknown }).documentType ??
        (body as { documentType?: unknown; document_type?: unknown }).document_type
    )
    const invoiceNoRaw = body.invoiceNo ?? body.invoice_no
    const invoicePhotoRaw = body.invoicePhotoUrl ?? body.invoice_photo_url ?? body.invoice_photo

    const taxSettlement = isTaxSettlementWithdrawalCategory(withdrawalCategory)
    if (taxSettlement && storeName) {
      const reuseRows = (await supabaseSelectFilter(
        'expense_accruals',
        `expense_date=eq.${expenseDate}&status=eq.planned&store_name=eq.${encodeURIComponent(storeName)}`,
        {
          select: 'id,payee_code,amount,memo,document_no',
          order: 'id.asc',
          limit: 50,
        }
      )) as {
        id?: number
        payee_code?: string
        amount?: number
        memo?: string | null
        document_no?: string | null
      }[] | null
      const reuse = (reuseRows || []).find((r) => {
        if (Number(r.id || 0) <= 0) return false
        if (String(r.payee_code || '').trim() !== encodedPayeeCode) return false
        if (!moneyEqual(parseMoneyAmount(r.amount), amount)) return false
        const existingMemo = String(r.memo || '').trim()
        if (memo && existingMemo && existingMemo !== memo) return false
        return true
      })
      const reuseId = Number(reuse?.id || 0)
      if (reuseId) {
        const existingPayables = (await supabaseSelectFilter(
          'payable_transactions',
          `expense_accrual_id=eq.${reuseId}`,
          { select: 'id,bank_transaction_id', limit: 20 }
        )) as { id?: number; bank_transaction_id?: number | null }[] | null
        const alreadyLinked = (existingPayables || []).some((p) => Number(p.bank_transaction_id || 0) > 0)
        if (!alreadyLinked) {
          if (!(existingPayables || []).length) {
            try {
              await supabaseInsert(
                'payable_transactions',
                stampSaasTenantId(
                  {
                    vendor_code: resolvePayableVendorCode(payeeCode),
                    amount: Math.abs(netPayable),
                    ref_type: 'Expense',
                    ref_id: null,
                    trans_date: expenseDate,
                    memo: memo ? `지출발생: ${memo.slice(0, 200)}` : '지출발생',
                    expense_accrual_id: reuseId,
                    account_subject_id:
                      accountSubjectId != null && !isNaN(Number(accountSubjectId))
                        ? Number(accountSubjectId)
                        : null,
                    expense_date: expenseDate,
                    due_date: dueDate,
                  },
                  tenantScope,
                  'payable_transactions'
                )
              )
            } catch (payErr) {
              console.error('addExpenseAccrual reuse payable:', payErr)
              return NextResponse.json(
                {
                  success: false,
                  message:
                    payErr instanceof Error ? payErr.message : '미지급 등록에 실패했습니다.',
                },
                { status: 400, headers }
              )
            }
          }
          return NextResponse.json(
            {
              success: true,
              message: '지출 발생이 등록되었습니다.',
              id: reuseId,
              documentNo: reuse?.document_no || null,
              reused: true,
            },
            { headers }
          )
        }
      }
    }

    let documentNo: string | null = null
    try {
      documentNo = await allocateExpenseDocumentNo(expenseDate, { vatAmount })
    } catch (docErr) {
      console.error('addExpenseAccrual document_no:', docErr)
      return NextResponse.json(
        { success: false, message: '문서번호 발급에 실패했습니다. expense_document_no SQL을 확인해 주세요.' },
        { status: 500, headers }
      )
    }

    const accrualRow = stampSaasTenantId<Record<string, unknown>>({
      payee_code: encodedPayeeCode,
      payee_name: payeeName || payeeCode,
      amount,
      vat_amount: vatAmount > 0 ? vatAmount : null,
      withholding_tax_amount: withholdingTaxAmount > 0 ? withholdingTaxAmount : null,
      withholding_tax_items: withholdingTaxItemsJson,
      expense_date: expenseDate,
      due_date: dueDate,
      memo: memo || null,
      store_name: storeName || null,
      created_by: userName || null,
      status: 'planned',
      document_no: documentNo,
      ...(attachmentUrlsJson ? { attachment_urls: attachmentUrlsJson } : {}),
    }, tenantScope, 'expense_accruals')
    if (documentTypeParsed !== undefined) {
      accrualRow.document_type = documentTypeParsed
      accrualRow.invoice_received =
        typeof invoiceReceived === 'boolean'
          ? invoiceReceived
          : invoiceReceivedFromDocumentType(documentTypeParsed)
    } else if (typeof invoiceReceived === 'boolean') {
      accrualRow.invoice_received = invoiceReceived
      if (invoiceReceived) accrualRow.document_type = 'tax_invoice'
    }
    if (invoiceNoRaw !== undefined) accrualRow.invoice_no = String(invoiceNoRaw || '').trim() || null
    if (invoicePhotoRaw !== undefined) {
      const photo = String(invoicePhotoRaw || '').trim()
      accrualRow.invoice_photo_url = photo || null
    }
    let payeeAccountHolder = String(
      (body as { payeeAccountHolder?: unknown; payee_account_holder?: unknown }).payeeAccountHolder ??
        (body as { payeeAccountHolder?: unknown; payee_account_holder?: unknown }).payee_account_holder ??
        ''
    ).trim()
    let payeeBankName = String(
      (body as { payeeBankName?: unknown; payee_bank_name?: unknown }).payeeBankName ??
        (body as { payeeBankName?: unknown; payee_bank_name?: unknown }).payee_bank_name ??
        ''
    ).trim()
    let payeeBankAccountNo = String(
      (body as { payeeBankAccountNo?: unknown; payee_bank_account_no?: unknown }).payeeBankAccountNo ??
        (body as { payeeBankAccountNo?: unknown; payee_bank_account_no?: unknown }).payee_bank_account_no ??
        ''
    ).trim()
    // 폼에 계좌가 비어 있으면 거래처 마스터에서 가져와 스냅샷에 넣음
    if (!payeeBankName || !payeeBankAccountNo || !payeeAccountHolder) {
      const vendorBank = await loadVendorBankByCode(payeeCode)
      if (vendorBank) {
        if (!payeeAccountHolder) {
          payeeAccountHolder = String(vendorBank.name || payeeName || '').trim()
        }
        if (!payeeBankName) payeeBankName = String(vendorBank.bank_name || '').trim()
        if (!payeeBankAccountNo) payeeBankAccountNo = String(vendorBank.bank_account_no || '').trim()
      }
    }
    if (payeeAccountHolder) accrualRow.payee_account_holder = payeeAccountHolder
    if (payeeBankName) accrualRow.payee_bank_name = payeeBankName
    if (payeeBankAccountNo) accrualRow.payee_bank_account_no = payeeBankAccountNo
    let subjectCode = withdrawalCategory === 'fixed_asset' ? '1490' : '5520'
    let subjectName = withdrawalCategory === 'fixed_asset' ? '기타유형자산' : '기타경비'
    if (accountSubjectId != null && Number(accountSubjectId) > 0) {
      const asId = Number(accountSubjectId)
      accrualRow.account_subject_id = asId
      const subject = (await supabaseSelectFilter(
        'account_subjects',
        `id=eq.${asId}`,
        { select: 'id,code,name,name_en', limit: 1 }
      )) as AccountSubjectRow[] | null
      const first = subject?.[0]
      if (first?.code) subjectCode = String(first.code)
      if (first?.name) subjectName = String(first.name)
    }

    let inserted: { id?: number }[] | undefined
    let bankFieldsSkipped = false
    const insertAccrual = async () =>
      (await supabaseInsert('expense_accruals', accrualRow)) as { id?: number }[]
    try {
      inserted = await insertAccrual()
    } catch (insertErr) {
      let lastErr: unknown = insertErr
      const msg = insertErr instanceof Error ? insertErr.message : String(insertErr)
      if (isMissingWhtItemsColumnError(insertErr) || /withholding_tax_items/i.test(msg)) {
        delete accrualRow.withholding_tax_items
        try {
          inserted = await insertAccrual()
        } catch (retryErr) {
          lastErr = retryErr
        }
      }
      if (!inserted) {
        const retryMsg = lastErr instanceof Error ? lastErr.message : String(lastErr)
        if (/payee_bank|payee_account|column/i.test(retryMsg)) {
          delete accrualRow.payee_account_holder
          delete accrualRow.payee_bank_name
          delete accrualRow.payee_bank_account_no
          bankFieldsSkipped = !!(payeeAccountHolder || payeeBankName || payeeBankAccountNo)
          inserted = await insertAccrual()
        } else {
          throw lastErr
        }
      }
    }
    const expenseAccrualId = Number(inserted?.[0]?.id || 0)
    if (!expenseAccrualId) {
      return NextResponse.json({ success: false, message: '지출 발생 등록에 실패했습니다.' }, { status: 500, headers })
    }

    if (withdrawalCategory === 'fixed_asset') {
      const assetName = String(body.assetName || body.asset_name || memo || payeeName || '고정자산').trim()
      const assetCode = String(body.assetCode || body.asset_code || '').trim()
      const usefulLifeMonths = Math.max(1, Math.min(600, Number(body.usefulLifeMonths || body.useful_life_months) || 60))
      try {
        const faId = await insertFixedAssetFromExpense({
          assetCode,
          name: assetName,
          storeName: storeName || 'All',
          acquisitionDate: expenseDate,
          acquisitionCost: amount,
          usefulLifeMonths,
          usefulLifeYears: body.usefulLifeYears != null ? Number(body.usefulLifeYears) : undefined,
          assetType: body.assetType || body.asset_type || null,
          readyToUseDate: String(body.readyToUseDate || body.ready_to_use_date || expenseDate).slice(0, 10),
          memo: memo || null,
          assetAccountCode: subjectCode || '1490',
        })
        if (faId) {
          await linkFixedAssetToExpenseAccrual(faId, expenseAccrualId)
        }
      } catch (faErr) {
        console.error('addExpenseAccrual fixed_assets:', faErr)
      }
    }

    const prepaymentAccrual = isPrepaymentAccrualCategory(withdrawalCategory)
    const payableMemo = prepaymentAccrual
      ? withdrawalCategory === 'transfer_to_petty'
        ? memo
          ? `패티보충청구: ${memo.slice(0, 200)}`
          : '패티보충청구'
        : memo
          ? `카드대금청구: ${memo.slice(0, 200)}`
          : '카드대금청구'
      : memo
        ? `지출발생: ${memo.slice(0, 200)}`
        : '지출발생'

    try {
      await supabaseInsert(
        'payable_transactions',
        stampSaasTenantId(
          {
            vendor_code: resolvePayableVendorCode(payeeCode),
            amount: Math.abs(netPayable),
            ref_type: 'Expense',
            ref_id: null,
            trans_date: expenseDate,
            memo: payableMemo,
            expense_accrual_id: expenseAccrualId,
            account_subject_id:
              accountSubjectId != null && !isNaN(Number(accountSubjectId))
                ? Number(accountSubjectId)
                : null,
            expense_date: expenseDate,
            due_date: dueDate,
          },
          tenantScope,
          'payable_transactions'
        )
      )
    } catch (payErr) {
      console.error('addExpenseAccrual payable:', payErr)
      try {
        await rollbackNewExpenseAccrual(expenseAccrualId)
      } catch (rbErr) {
        console.error('addExpenseAccrual rollback:', rbErr)
      }
      return NextResponse.json(
        {
          success: false,
          message: isPayableNotNullError(payErr)
            ? '미지급 거래처 코드가 비어 등록할 수 없습니다. 지급처를 확인한 뒤 다시 시도해 주세요.'
            : payErr instanceof Error
              ? payErr.message
              : '미지급 등록에 실패했습니다.',
        },
        { status: 400, headers }
      )
    }

    if (!prepaymentAccrual && !taxSettlement) {
      try {
        await postExpenseAccrualJournal({
          expenseAccrualId,
          accountingDate: expenseDate,
          amountAbs: amount,
          vatAmount,
          expenseAccountCode: subjectCode,
          expenseAccountName: subjectName,
          expenseAccountSubjectId:
            accountSubjectId != null && !isNaN(Number(accountSubjectId)) ? Number(accountSubjectId) : null,
          entryNo: documentNo,
          memo: memo || `지출 발생 ${payeeName || payeeCode}`,
          storeName: storeName || undefined,
          postedBy: userName || undefined,
        })
      } catch (postingErr) {
        console.error('addExpenseAccrual posting:', postingErr)
      }

      try {
        await syncExpenseAccrualInputVatLedger(expenseAccrualId)
      } catch (vatLedgerErr) {
        console.error('addExpenseAccrual vat input ledger:', vatLedgerErr)
      }
    }

    if (withholdingTaxAmount > 0) {
      try {
        const { syncTaxWithholdingLedgerForExpenseAccrual } = await import('@/lib/tax-ledger-auto-sync')
        await syncTaxWithholdingLedgerForExpenseAccrual(expenseAccrualId)
      } catch (whtErr) {
        console.error('addExpenseAccrual wht ledger:', whtErr)
      }
    }

    let vendorSyncWarning: string | null = null
    if (!bankFieldsSkipped && (payeeBankName || payeeBankAccountNo)) {
      const sync = await syncVendorBankFromExpense({
        payeeCode,
        bankName: payeeBankName,
        bankAccountNo: payeeBankAccountNo,
      })
      vendorSyncWarning = sync.warning
    }

    const baseMessage = bankFieldsSkipped
      ? '지출 발생이 등록되었습니다. 이체 계좌 컬럼이 없어 계좌는 저장되지 않았습니다. sql/expense_payee_bank_transfer_fields.sql 을 실행해 주세요.'
      : prepaymentAccrual
        ? '전도금 보충 청구가 지급예정에 등록되었습니다. 승인 후 통장 거래와 연동하세요.'
        : '지출 발생이 등록되었습니다.'

    return NextResponse.json(
      {
        success: true,
        message: vendorSyncWarning ? `${baseMessage} ${vendorSyncWarning}` : baseMessage,
        id: expenseAccrualId,
        documentNo,
        ...(bankFieldsSkipped ? { bankFieldsSkipped: true } : {}),
        ...(vendorSyncWarning ? { vendorSyncWarning } : {}),
      },
      { headers }
    )
  } catch (e) {
    console.error('addExpenseAccrual:', e)
    if (isMissingSaasTenantColumnError(e)) {
      markSaasTenantColumnMissing('expense_accruals')
      markSaasTenantColumnMissing('payable_transactions')
      return NextResponse.json(
        { success: false, message: '회계 tenant_id 스키마가 없습니다. Omni DB 마이그레이션 SQL을 실행해 주세요.' },
        { status: 400, headers }
      )
    }
    return NextResponse.json(
      { success: false, message: e instanceof Error ? e.message : '처리 실패' },
      { status: isPayableNotNullError(e) ? 400 : 500, headers }
    )
  }
}
