import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/verify-auth'
import { addBangkokCalendarDays, getBangkokTodayDateString } from '@/lib/bangkok-time'
import {
  buildDailyPlanScoreSummary,
  defaultDailyPlanScoreRange,
} from '@/lib/daily-plan-score-server'

const YMD = /^\d{4}-\d{2}-\d{2}$/
const MAX_RANGE_DAYS = 92

/** 기간별 인당 일정표 점수·등급 요약 (급여 연동은 별도 스위치, 기본 OFF) */
export async function GET(request: NextRequest) {
  const authResult = await requireAuth(request, 'manager')
  if (authResult.errorResponse) return authResult.errorResponse

  const today = getBangkokTodayDateString()
  const defaults = defaultDailyPlanScoreRange(today)
  const sp = new URL(request.url).searchParams
  let start = YMD.test(String(sp.get('start') || '')) ? String(sp.get('start')) : defaults.start
  let end = YMD.test(String(sp.get('end') || '')) ? String(sp.get('end')) : defaults.end
  if (start > end) {
    const t = start
    start = end
    end = t
  }
  const maxEnd = addBangkokCalendarDays(start, MAX_RANGE_DAYS - 1)
  if (end > maxEnd) end = maxEnd

  try {
    const summary = await buildDailyPlanScoreSummary({
      start,
      end,
      auth: authResult.auth,
    })
    return NextResponse.json({ success: true, ...summary })
  } catch (e) {
    console.error('[getDailyPlanScoreSummary]', e)
    return NextResponse.json(
      { success: false, message: 'Failed to load daily plan scores', people: [], kpi: null },
      { status: 500 }
    )
  }
}
