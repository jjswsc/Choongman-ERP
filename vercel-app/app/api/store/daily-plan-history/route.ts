import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/verify-auth'
import { getBangkokTodayDateString } from '@/lib/bangkok-time'
import { clampHistoryRange } from '@/lib/daily-plan-history'
import { queryDailyPlanHistory } from '@/lib/daily-plan-history-server'
import { resolveDailyPlanScope, resolveDailyPlanTenantScope } from '@/lib/daily-plan-server'

/** 직급별 일정표 기간 이력 — 사람별 집계, employeeId 가 있으면 그 사람 상세만 */
export async function GET(request: NextRequest) {
  const authResult = await requireAuth(request, 'manager')
  if (authResult.errorResponse) return authResult.errorResponse
  const scope = resolveDailyPlanScope(authResult.auth)
  const tenant = await resolveDailyPlanTenantScope(authResult.auth)
  const sp = new URL(request.url).searchParams
  const today = getBangkokTodayDateString()
  const range = clampHistoryRange(String(sp.get('start') || ''), String(sp.get('end') || ''), today)
  const store = String(sp.get('store') || '').trim()
  const employeeRaw = Math.floor(Number(sp.get('employeeId') || 0))
  const employeeId = Number.isFinite(employeeRaw) && employeeRaw > 0 ? employeeRaw : null

  try {
    const data = await queryDailyPlanHistory({
      scope,
      tenant,
      start: range.start,
      end: range.end,
      today,
      nowMs: Date.now(),
      store,
      employeeId,
    })
    return NextResponse.json({
      success: true,
      today,
      start: range.start,
      end: range.end,
      rangeCapped: range.capped,
      ...data,
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (/daily_plans|relation .* does not exist|42P01/i.test(msg)) {
      return NextResponse.json({
        success: true,
        today,
        start: range.start,
        end: range.end,
        rangeCapped: range.capped,
        notReady: true,
        employees: [],
        storeOptions: [],
        detail: null,
      })
    }
    console.error('daily-plan-history:', e)
    return NextResponse.json({ success: false, message: '조회 실패' }, { status: 500 })
  }
}
