import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/verify-auth'
import { forbidUnlessSalesBonus } from '@/lib/sales-bonus-admin-gate'
import { salesBonusStoreAllowed } from '@/lib/sales-bonus/store-scope'
import { forbidUnlessSalesBonusStore } from '@/lib/sales-bonus/store-scope-server'
import {
  getSalesBonusBatchWithLines,
  listSalesBonusBatches,
  submitSalesBonusBatch,
  upsertDraftSalesBonusBatch,
} from '@/lib/sales-bonus/batches-server'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const headers = new Headers()
  headers.set('Access-Control-Allow-Origin', '*')
  headers.set('Content-Type', 'application/json')
  try {
    const authResult = await requireAuth(request, 'any')
    if (authResult.errorResponse) {
      authResult.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
      return authResult.errorResponse
    }
    const gate = forbidUnlessSalesBonus(authResult.auth, headers)
    if (gate) return gate

    const sp = request.nextUrl.searchParams
    const batchId = Number(sp.get('id') || 0)
    if (batchId > 0) {
      const got = await getSalesBonusBatchWithLines(batchId)
      if (!got) {
        return NextResponse.json({ success: false, msg: '배치를 찾을 수 없습니다.' }, { status: 404, headers })
      }
      const storeGate = forbidUnlessSalesBonusStore(authResult.auth, got.batch.store_code, headers)
      if (storeGate) return storeGate
      return NextResponse.json({ success: true, batch: got.batch, lines: got.lines }, { headers })
    }

    const storeCode = sp.get('store') || sp.get('storeCode') || undefined
    if (storeCode) {
      const storeGate = forbidUnlessSalesBonusStore(authResult.auth, storeCode, headers)
      if (storeGate) return storeGate
    }

    const list = (await listSalesBonusBatches({
      salesMonth: sp.get('salesMonth') || sp.get('month') || undefined,
      storeCode,
      status: sp.get('status') || undefined,
    })).filter((row) => salesBonusStoreAllowed(authResult.auth, row.store_code))
    return NextResponse.json({ success: true, list }, { headers })
  } catch (e) {
    console.error('GET sales-bonus/batches:', e)
    return NextResponse.json(
      { success: false, msg: e instanceof Error ? e.message : '조회 실패' },
      { status: 500, headers }
    )
  }
}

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
    const action = String(body.action || 'draft').trim().toLowerCase()

    if (action === 'submit') {
      const batchId = Number(body.batchId || body.id || 0)
      if (!batchId) {
        return NextResponse.json({ success: false, msg: 'batchId가 필요합니다.' }, { status: 400, headers })
      }
      const existing = await getSalesBonusBatchWithLines(batchId)
      if (!existing) {
        return NextResponse.json({ success: false, msg: '배치를 찾을 수 없습니다.' }, { status: 404, headers })
      }
      const storeGate = forbidUnlessSalesBonusStore(authResult.auth, existing.batch.store_code, headers)
      if (storeGate) return storeGate
      const batch = await submitSalesBonusBatch({
        batchId,
        userName: authResult.auth.name,
      })
      return NextResponse.json({ success: true, batch }, { headers })
    }

    const storeCode = String(body.storeCode || body.store || '').trim()
    const storeGate = forbidUnlessSalesBonusStore(authResult.auth, storeCode, headers)
    if (storeGate) return storeGate
    const salesMonth = String(body.salesMonth || body.month || '').slice(0, 7)
    const got = await upsertDraftSalesBonusBatch({
      companyKey: String(body.companyKey || body.company || '').trim(),
      storeCode,
      salesMonth,
      payDate: body.payDate ? String(body.payDate).slice(0, 10) : undefined,
      request,
      userName: authResult.auth.name,
      lineEdits: Array.isArray(body.lineEdits) ? body.lineEdits : undefined,
    })
    return NextResponse.json({ success: true, batch: got.batch, lines: got.lines }, { headers })
  } catch (e) {
    console.error('POST sales-bonus/batches:', e)
    const msg = e instanceof Error ? e.message : '저장 실패'
    const status = /이미 급여|이미 승인|이미 지급/.test(msg) ? 409 : 400
    return NextResponse.json({ success: false, msg }, { status, headers })
  }
}
