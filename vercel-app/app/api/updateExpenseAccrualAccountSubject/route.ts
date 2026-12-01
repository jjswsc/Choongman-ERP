import { NextRequest, NextResponse } from 'next/server'
import { supabaseSelectFilter, supabaseUpdate } from '@/lib/supabase-server'
import {
  canEditExpenseAccrualClassification,
  canMutateExpenseAccrualRecord,
  shouldLockExpenseAccrualAmounts,
} from '@/lib/expense-accrual-approve-policy'
import {
  deleteJournalEntriesBySource,
  postExpenseAccrualJournal,
} from '@/lib/accounting-posting'
import { requireAuth } from '@/lib/verify-auth'

type AccrualRow = {
  id?: number
  status?: string | null
  amount?: number | null
  vat_amount?: number | null
  expense_date?: string | null
  memo?: string | null
  payee_code?: string | null
  payee_name?: string | null
  store_name?: string | null
  document_no?: string | null
  created_by?: string | null
  account_subject_id?: number | null
  withdrawal_category?: string | null
}

type PayableRow = {
  id?: number
  amount?: number | null
  bank_transaction_id?: number | null
}

/**
 * 지급계획 목록에서 계정과목만 패치 (분류 수정).
 * 금액·일자는 건드리지 않음. 미지급이면 발생 분개 재전기.
 */
export async function POST(request: NextRequest) {
  const headers = new Headers()
  headers.set('Access-Control-Allow-Origin', '*')
  headers.set('Content-Type', 'application/json')

  try {
    const authResult = await requireAuth(request, 'any')
    if (authResult.errorResponse) {
      authResult.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
      authResult.errorResponse.headers.set('Content-Type', 'application/json')
      return authResult.errorResponse
    }
    const body = await request.json()
    const effectiveRole = String(authResult.auth.role || body.userRole || body.user_role || '').trim()
    if (!canMutateExpenseAccrualRecord(effectiveRole)) {
      return NextResponse.json(
        { success: false, message: '본사 또는 회계 권한이 필요합니다.' },
        { status: 403, headers }
      )
    }

    const expenseAccrualId = Number(body.expenseAccrualId || body.expense_accrual_id || 0)
    if (!expenseAccrualId) {
      return NextResponse.json({ success: false, message: '지급 예정 ID가 필요합니다.' }, { status: 400, headers })
    }

    const accountSubjectIdRaw = body.accountSubjectId ?? body.account_subject_id
    const accountSubjectId =
      accountSubjectIdRaw === null || accountSubjectIdRaw === '' || accountSubjectIdRaw === undefined
        ? null
        : Number(accountSubjectIdRaw)
    if (accountSubjectId != null && (!Number.isFinite(accountSubjectId) || accountSubjectId <= 0)) {
      return NextResponse.json({ success: false, message: '계정과목이 올바르지 않습니다.' }, { status: 400, headers })
    }

    const rows = (await supabaseSelectFilter('expense_accruals', `id=eq.${expenseAccrualId}`, {
      select:
        'id,status,amount,vat_amount,expense_date,memo,payee_code,payee_name,store_name,document_no,created_by,account_subject_id,withdrawal_category',
      limit: 1,
    })) as AccrualRow[] | null
    const row = rows?.[0]
    if (!row?.id) {
      return NextResponse.json({ success: false, message: '지급 예정 데이터를 찾을 수 없습니다.' }, { status: 404, headers })
    }

    if (!canEditExpenseAccrualClassification({ status: row.status ?? undefined })) {
      return NextResponse.json(
        { success: false, message: '이 상태에서는 계정과목을 수정할 수 없습니다.' },
        { status: 400, headers }
      )
    }

    if (accountSubjectId != null) {
      const subjectRows = (await supabaseSelectFilter('account_subjects', `id=eq.${accountSubjectId}`, {
        select: 'id',
        limit: 1,
      })) as { id?: number }[] | null
      if (!subjectRows?.[0]?.id) {
        return NextResponse.json({ success: false, message: '계정과목을 찾을 수 없습니다.' }, { status: 400, headers })
      }
    }

    await supabaseUpdate('expense_accruals', expenseAccrualId, {
      account_subject_id: accountSubjectId,
    })

    const payableForEdit = (await supabaseSelectFilter(
      'payable_transactions',
      `expense_accrual_id=eq.${expenseAccrualId}`,
      { select: 'id,amount,bank_transaction_id', limit: 200 }
    )) as PayableRow[] | null

    const statusLc = String(row.status || '').toLowerCase()
    const paidLocked = shouldLockExpenseAccrualAmounts({
      status: row.status ?? undefined,
      paidAmount: statusLc === 'paid' || statusLc === 'done' || statusLc === 'partial' ? 1 : 0,
    })

    const bankIdsToSync = new Set<number>()
    for (const p of payableForEdit || []) {
      if (!p.id) continue
      const bankId = Number(p.bank_transaction_id || 0)
      if (bankId > 0) bankIdsToSync.add(bankId)
      await supabaseUpdate('payable_transactions', p.id, {
        account_subject_id: accountSubjectId,
      })
    }
    for (const bankId of bankIdsToSync) {
      await supabaseUpdate('bank_transactions', bankId, {
        account_subject_id: accountSubjectId,
      })
    }

    let subjectCode = '5520'
    let subjectName = '기타경비'
    if (accountSubjectId && accountSubjectId > 0) {
      const subjectRows = (await supabaseSelectFilter('account_subjects', `id=eq.${accountSubjectId}`, {
        select: 'id,code,name',
        limit: 1,
      })) as { id?: number; code?: string; name?: string }[] | null
      if (subjectRows?.[0]?.code) subjectCode = String(subjectRows[0].code)
      if (subjectRows?.[0]?.name) subjectName = String(subjectRows[0].name)
    }

    if (!paidLocked) {
      const expenseDate = String(row.expense_date || '').slice(0, 10)
      const finalAmount = Math.abs(Number(row.amount || 0))
      const vatAmount = Math.max(0, Number(row.vat_amount || 0))
      try {
        await deleteJournalEntriesBySource('expense_accrual', expenseAccrualId)
        await postExpenseAccrualJournal({
          expenseAccrualId,
          accountingDate: expenseDate,
          amountAbs: finalAmount,
          vatAmount,
          expenseAccountCode: subjectCode,
          expenseAccountName: subjectName,
          expenseAccountSubjectId: accountSubjectId,
          entryNo: String(row.document_no || '').trim() || null,
          memo:
            String(row.memo || '') ||
            `지출 발생 ${row.payee_name || row.payee_code || ''}`.trim(),
          storeName: String(row.store_name || '') || undefined,
          postedBy: String(row.created_by || '').trim() || undefined,
        })
      } catch (postingErr) {
        console.error('updateExpenseAccrualAccountSubject reposting:', postingErr)
        const postingMsg = postingErr instanceof Error ? postingErr.message : '분개 재처리 실패'
        if (postingMsg === 'ACCOUNTING_PERIOD_CLOSED') {
          return NextResponse.json(
            { success: false, message: '마감된 회계기간이라 분개를 다시 올릴 수 없습니다. 계정만 저장되었습니다.' },
            { status: 400, headers }
          )
        }
        // 계정 패치는 유지, 분개 실패는 경고만
      }
    }

    return NextResponse.json(
      {
        success: true,
        accountSubjectId,
        subjectCode,
        subjectName,
      },
      { headers }
    )
  } catch (e) {
    console.error('updateExpenseAccrualAccountSubject:', e)
    return NextResponse.json(
      { success: false, message: e instanceof Error ? e.message : '저장 실패' },
      { status: 500, headers }
    )
  }
}
