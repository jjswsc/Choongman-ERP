import { NextRequest, NextResponse } from 'next/server'
import { listOrphanPurchasePaymentsForPlScope } from '@/lib/accounting-pl-orphan-purchase-payment-server'
import { normalizeIncomeScope } from '@/lib/accounting-reports-shared'
import { isAccountingStoreScopeForbidden } from '@/lib/accounting-store-scope'
import { getBangkokMonthRange } from '@/lib/bangkok-time'
import { requireAuth } from '@/lib/verify-auth'

export const maxDuration = 60

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const YM_RE = /^\d{4}-\d{2}$/

export async function GET(request: NextRequest) {
  const headers = new Headers()
  headers.set('Access-Control-Allow-Origin', '*')
  const authResult = await requireAuth(request, 'manager')
  if (authResult.errorResponse) {
    authResult.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
    return authResult.errorResponse
  }
  const auth = authResult.auth
  const { searchParams } = new URL(request.url)
  const storeFilter = String(searchParams.get('storeFilter') || searchParams.get('store') || '').trim()
  const summaryOnly = ['1', 'true', 'yes'].includes(String(searchParams.get('summary') || '').toLowerCase())

  let startStr = String(searchParams.get('startDate') || searchParams.get('startStr') || '').trim()
  let endStr = String(searchParams.get('endDate') || searchParams.get('endStr') || '').trim()
  const yearMonthStart = String(searchParams.get('yearMonthStart') || '').trim()
  const yearMonthEnd = String(searchParams.get('yearMonthEnd') || searchParams.get('yearMonth') || '').trim()

  if ((!DATE_RE.test(startStr) || !DATE_RE.test(endStr)) && YM_RE.test(yearMonthEnd)) {
    const startYm = YM_RE.test(yearMonthStart) ? yearMonthStart : yearMonthEnd
    startStr = getBangkokMonthRange(startYm).startStr
    endStr = getBangkokMonthRange(yearMonthEnd).endStr
  }

  if (!DATE_RE.test(startStr) || !DATE_RE.test(endStr)) {
    return NextResponse.json(
      { error: 'startDate/endDate or yearMonth required' },
      { status: 400, headers }
    )
  }

  try {
    const scope = normalizeIncomeScope({
      yearMonth: yearMonthEnd && YM_RE.test(yearMonthEnd) ? yearMonthEnd : endStr.slice(0, 7),
      storeFilter,
      userStore: String(auth.store || '').trim(),
      userRole: String(auth.role || '').toLowerCase(),
      allowedStores: auth.allowedStores,
      tenantId: auth.tenantId,
    })
    const data = await listOrphanPurchasePaymentsForPlScope({
      startStr,
      endStr,
      storeFilter: scope.storeFilter,
      isHQ: scope.isHQ,
    })
    if (summaryOnly) {
      return NextResponse.json(
        {
          applicable: data.applicable,
          cutoffYm: data.cutoffYm,
          startStr: data.startStr,
          endStr: data.endStr,
          totalNet: data.totalNet,
          count: data.count,
          truncated: data.truncated,
        },
        { headers }
      )
    }
    return NextResponse.json(data, { headers })
  } catch (e) {
    if (isAccountingStoreScopeForbidden(e)) {
      return NextResponse.json({ error: 'FORBIDDEN_STORE_SCOPE' }, { status: 403, headers })
    }
    console.error('accounting/pl-orphan-purchase-payments:', e)
    return NextResponse.json({ error: String(e) }, { status: 500, headers })
  }
}
