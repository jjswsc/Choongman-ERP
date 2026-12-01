import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/verify-auth'
import { forbidUnlessAdminPayroll } from '@/lib/payroll-admin-gate'
import { approveSalesBonusBatch } from '@/lib/sales-bonus/batches-server'

export const dynamic = 'force-dynamic'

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
    const gate = forbidUnlessAdminPayroll(authResult.auth, headers)
    if (gate) return gate

    const body = await request.json()
    const batchId = Number(body.batchId || body.id || 0)
    if (!batchId) {
      return NextResponse.json({ success: false, msg: 'batchId가 필요합니다.' }, { status: 400, headers })
    }

    const result = await approveSalesBonusBatch({
      batchId,
      userName: authResult.auth.name,
    })
    return NextResponse.json(
      {
        success: true,
        batch: result.batch,
        lines: result.lines,
        createdAccruals: result.createdAccruals,
      },
      { headers }
    )
  } catch (e) {
    console.error('POST sales-bonus/batches/approve:', e)
    const msg = e instanceof Error ? e.message : '승인 실패'
    const status = (e as { status?: number })?.status === 409 || /이미/.test(msg) ? 409 : 400
    return NextResponse.json({ success: false, msg }, { status, headers })
  }
}
