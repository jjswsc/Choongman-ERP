import { NextRequest, NextResponse } from 'next/server'
import { assertCanManageAccountingCompliance } from '@/lib/accounting-auth'
import { resolveTaxBookAsOfRange, resolveTaxBookMonthRange, taxEntityKeyFromScope } from '@/lib/tax-book'
import {
  loadTaxBookJournalHeads,
  loadTaxBookLines,
  loadTaxBookVoucherDetail,
  summarizeTaxBookTrial,
  toTaxBookEntries,
  toTaxBookLedger,
} from '@/lib/tax-book-server'
import { buildExtendedTrialBalance } from '@/lib/tax-book-trial-extended'
import { loadPaidBankCreditForExpenseAccrual } from '@/lib/paid-bank-credit-server'
import { requireAuth } from '@/lib/verify-auth'
import { supabaseSelectFilter } from '@/lib/supabase-server'

function dayBefore(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00+07:00`)
  d.setDate(d.getDate() - 1)
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
}

export async function GET(request: NextRequest) {
  const headers = new Headers()
  headers.set('Access-Control-Allow-Origin', '*')
  const authResult = await requireAuth(request, 'manager')
  if (authResult.errorResponse) {
    authResult.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
    return authResult.errorResponse
  }
  const auth = authResult.auth
  try {
    assertCanManageAccountingCompliance(String(auth.role || ''), String(auth.store || ''))
  } catch (e) {
    if (e instanceof Error && e.message === 'ACCOUNTING_FORBIDDEN') {
      return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403, headers })
    }
    throw e
  }
  const { searchParams } = new URL(request.url)
  const entryId = Number(searchParams.get('entryId') || 0)
  if (entryId > 0) {
    const detailScope = String(searchParams.get('scopeFilter') || '').trim()
    const detailEntity = taxEntityKeyFromScope(detailScope)
    if (!detailEntity) {
      return NextResponse.json({ error: 'NEED_TAX_ENTITY', lines: [] }, { status: 400, headers })
    }
    try {
      const detail = await loadTaxBookVoucherDetail(entryId, detailEntity)
      if (detail == null) {
        return NextResponse.json({ error: 'NOT_FOUND', lines: [] }, { status: 404, headers })
      }
      const paid =
        detail.sourceType === 'expense_accrual' && detail.sourceId > 0
          ? await loadPaidBankCreditForExpenseAccrual(detail.sourceId)
          : null
      return NextResponse.json(
        {
          schemaReady: true,
          lines: detail.lines,
          paidFromBank: paid
            ? { accountCode: paid.accountCode, accountName: paid.accountName, amount: paid.amount }
            : null,
        },
        { headers }
      )
    } catch (e) {
      console.error('getTaxBookEntries detail:', e)
      return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500, headers })
    }
  }
  const yearMonth = String(searchParams.get('yearMonth') || '').trim()
  const fromMonth = String(searchParams.get('fromMonth') || yearMonth).trim()
  const toMonth = String(searchParams.get('toMonth') || yearMonth).trim()
  const dateFrom = String(searchParams.get('dateFrom') || '').slice(0, 10)
  const dateTo = String(searchParams.get('dateTo') || '').slice(0, 10)
  const wantExtended =
    searchParams.get('extendedTrial') === '1' ||
    searchParams.get('extendedTrial') === 'true' ||
    Boolean(dateFrom && dateTo)
  const scopeFilter = String(searchParams.get('scopeFilter') || '').trim()
  const view = String(searchParams.get('view') || 'vouchers').trim()
  const accountCode = String(searchParams.get('accountCode') || '').trim()
  const range = resolveTaxBookMonthRange(fromMonth, toMonth)
  if (!range.ok && !(wantExtended && /^\d{4}-\d{2}-\d{2}$/.test(dateFrom) && /^\d{4}-\d{2}-\d{2}$/.test(dateTo))) {
    return NextResponse.json({ error: range.ok === false ? range.error : 'INVALID_RANGE' }, { status: 400, headers })
  }
  const taxEntityCode = taxEntityKeyFromScope(scopeFilter)
  if (!taxEntityCode) {
    return NextResponse.json({ error: 'NEED_TAX_ENTITY', schemaReady: true, vouchers: [], ledger: [], trial: [] }, { status: 400, headers })
  }
  try {
    const periodStart =
      wantExtended && /^\d{4}-\d{2}-\d{2}$/.test(dateFrom) ? dateFrom : range.ok ? range.startDate : ''
    const periodEnd =
      wantExtended && /^\d{4}-\d{2}-\d{2}$/.test(dateTo) ? dateTo : range.ok ? range.endDate : ''
    if (!periodStart || !periodEnd || periodEnd < periodStart) {
      return NextResponse.json({ error: 'INVALID_DATE_RANGE' }, { status: 400, headers })
    }

    const activity = range.ok
      ? range
      : resolveTaxBookMonthRange(periodStart.slice(0, 7), periodEnd.slice(0, 7))
    if (!activity.ok) {
      return NextResponse.json({ error: activity.error }, { status: 400, headers })
    }
    const asOf = resolveTaxBookAsOfRange(activity.to)
    if (!asOf.ok) {
      return NextResponse.json({ error: asOf.error }, { status: 400, headers })
    }

    const beginEnd = dayBefore(periodStart)
    const earliest = `${periodStart.slice(0, 4)}-01-01`

    const [asOfHeads, activityHeads, beginHeads] = await Promise.all([
      loadTaxBookJournalHeads({
        taxEntityCode,
        fromMonth: asOf.from,
        toMonth: asOf.to,
        ...(wantExtended ? { fromDate: earliest, toDate: periodEnd } : {}),
      }),
      loadTaxBookJournalHeads({
        taxEntityCode,
        fromMonth: activity.from,
        toMonth: activity.to,
        ...(wantExtended ? { fromDate: periodStart, toDate: periodEnd } : {}),
      }),
      wantExtended
        ? loadTaxBookJournalHeads({
            taxEntityCode,
            fromDate: '2000-01-01',
            toDate: beginEnd,
            fromMonth: '2000-01',
            toMonth: beginEnd.slice(0, 7),
          })
        : Promise.resolve({ schemaReady: true, heads: [] as Awaited<
            ReturnType<typeof loadTaxBookJournalHeads>
          >['heads'] }),
    ])
    if (!asOfHeads.schemaReady || !activityHeads.schemaReady) {
      return NextResponse.json({ schemaReady: false, vouchers: [], ledger: [], trial: [] }, { headers })
    }

    const [asOfLines, activityLines, beginLines] = await Promise.all([
      loadTaxBookLines(asOfHeads.heads.map((h) => Number(h.id || 0))),
      loadTaxBookLines(activityHeads.heads.map((h) => Number(h.id || 0))),
      wantExtended
        ? loadTaxBookLines(beginHeads.heads.map((h) => Number(h.id || 0)))
        : Promise.resolve([]),
    ])
    const trial = summarizeTaxBookTrial(wantExtended ? [...beginLines, ...activityLines] : asOfLines)
    const ledgerAll =
      view === 'vouchers' ? [] : toTaxBookLedger(asOf.from, asOfHeads.heads, asOfLines)
    const ledger = accountCode
      ? ledgerAll.filter((ln) => String(ln.accountCode || '') === accountCode)
      : ledgerAll

    let extendedTrial = null
    if (wantExtended) {
      const subjectTypeByCode: Record<string, string> = {}
      try {
        const codes = [
          ...new Set(
            [...beginLines, ...activityLines]
              .map((l) => String(l.account_code || '').trim())
              .filter(Boolean)
          ),
        ]
        if (codes.length) {
          const inList = codes.map((c) => encodeURIComponent(c)).join(',')
          const subjects = (await supabaseSelectFilter('account_subjects', `code=in.(${inList})`, {
            select: 'code,type',
            limit: codes.length,
          })) as { code?: string; type?: string }[]
          for (const s of subjects || []) {
            const c = String(s.code || '').trim()
            if (c) subjectTypeByCode[c] = String(s.type || '')
          }
        }
      } catch {
        /* COA type optional */
      }
      extendedTrial = buildExtendedTrialBalance({
        beginLines,
        periodLines: activityLines,
        subjectTypeByCode,
      })
    }

    return NextResponse.json(
      {
        schemaReady: true,
        taxEntityCode,
        yearMonth: activity.from,
        fromMonth: activity.from,
        toMonth: activity.to,
        dateFrom: periodStart,
        dateTo: periodEnd,
        asOfFromMonth: asOf.from,
        accountCode: accountCode || null,
        vouchers: toTaxBookEntries(activity.from, activityHeads.heads, activityLines),
        ledger,
        trial: trial.rows,
        totalDebit: trial.totalDebit,
        totalCredit: trial.totalCredit,
        diff: Math.round((trial.totalDebit - trial.totalCredit) * 100) / 100,
        extendedTrial,
      },
      { headers }
    )
  } catch (e) {
    console.error('getTaxBookEntries:', e)
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500, headers })
  }
}
