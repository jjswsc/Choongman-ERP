import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/verify-auth'
import { forbidUnlessSalesBonus } from '@/lib/sales-bonus-admin-gate'
import { forbidUnlessSalesBonusStore } from '@/lib/sales-bonus/store-scope-server'
import {
  getSalesBonusBatchWithLines,
  linePayableAmount,
  markSalesBonusBatchPaid,
} from '@/lib/sales-bonus/batches-server'

export const dynamic = 'force-dynamic'

/**
 * 지급 마킹: 클라이언트가 executeExpensePayment 로 accrual 지급 후
 * paidAccrualIds 를 넘겨 배치를 paid 로 전환.
 */
export async function POST(request: NextRequest) {
  const headers = new Headers()
  headers.set('Access-Control-Allow-Origin', '*')
  headers.set('Content-Type', 'application/json')
  try {
    const authResult = await requireAuth(request, 'manager')
    if (authResult.errorResponse) {
      authResult.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
      return authResult.errorResponse
    }
    const gate = forbidUnlessSalesBonus(authResult.auth, headers)
    if (gate) return gate

    const body = await request.json()
    const batchId = Number(body.batchId || body.id || 0)
    const bankAccountId = Number(body.bankAccountId || body.accountId || 0)
    const paidAccrualIds = Array.isArray(body.paidAccrualIds)
      ? body.paidAccrualIds.map((n: unknown) => Number(n)).filter((n: number) => n > 0)
      : []

    if (!batchId) {
      return NextResponse.json({ success: false, msg: 'batchId가 필요합니다.' }, { status: 400, headers })
    }
    if (!bankAccountId) {
      return NextResponse.json({ success: false, msg: '은행 계좌를 선택하세요.' }, { status: 400, headers })
    }

    const got = await getSalesBonusBatchWithLines(batchId)
    if (!got) {
      return NextResponse.json({ success: false, msg: '배치를 찾을 수 없습니다.' }, { status: 404, headers })
    }
    const storeGate = forbidUnlessSalesBonusStore(authResult.auth, got.batch.store_code, headers)
    if (storeGate) return storeGate

    const ids =
      paidAccrualIds.length > 0
        ? paidAccrualIds
        : got.lines
            .filter((l) => linePayableAmount(l) > 0 && l.expense_accrual_id)
            .map((l) => Number(l.expense_accrual_id))

    const batch = await markSalesBonusBatchPaid({
      batchId,
      bankAccountId,
      paidAccrualIds: ids,
      userName: authResult.auth.name,
    })
    return NextResponse.json({ success: true, batch }, { headers })
  } catch (e) {
    console.error('POST sales-bonus/batches/pay:', e)
    const msg = e instanceof Error ? e.message : '지급 마킹 실패'
    const status = (e as { status?: number })?.status === 409 || /이미/.test(msg) ? 409 : 400
    return NextResponse.json({ success: false, msg }, { status, headers })
  }
}
