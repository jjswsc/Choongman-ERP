import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/verify-auth'
import {
  canReopenDailyPlan,
  getDailyPlanById,
  reopenDailyPlan,
  resolveDailyPlanScope,
} from '@/lib/daily-plan-server'

/** 일정표 마감 취소 — 당일·야간 그레이스 창, 손대지 않은 내일 carry 회수 */
export async function POST(request: NextRequest) {
  const authResult = await requireAuth(request, 'any')
  if (authResult.errorResponse) return authResult.errorResponse
  const scope = resolveDailyPlanScope(authResult.auth)
  try {
    const body = (await request.json()) as { planId?: number | string }
    const plan = await getDailyPlanById(Number(body.planId || 0))
    if (!plan) return NextResponse.json({ success: false, message: 'not found' }, { status: 404 })
    if (!canReopenDailyPlan(scope, plan)) {
      return NextResponse.json({ success: false, message: '권한이 없습니다.' }, { status: 403 })
    }
    if (plan.status !== 'closed') {
      return NextResponse.json(
        { success: false, messageKey: 'dp_err_reopen_not_closed', message: '마감된 일정표만 취소할 수 있습니다.' },
        { status: 409 }
      )
    }
    try {
      const result = await reopenDailyPlan(plan, { actor: scope.actorName || 'self' })
      return NextResponse.json({ success: true, result })
    } catch (e) {
      const code = e instanceof Error ? (e as Error & { code?: string }).code || e.message : ''
      if (code === 'reopen_window') {
        return NextResponse.json(
          {
            success: false,
            messageKey: 'dp_err_reopen_window',
            message: '마감 취소는 당일 또는 전날 근무 그레이스 시간 안에만 가능합니다.',
          },
          { status: 409 }
        )
      }
      if (code === 'not_closed') {
        return NextResponse.json(
          { success: false, messageKey: 'dp_err_reopen_not_closed', message: '마감된 일정표만 취소할 수 있습니다.' },
          { status: 409 }
        )
      }
      throw e
    }
  } catch (e) {
    console.error('reopenDailyPlan:', e)
    return NextResponse.json({ success: false, message: '마감 취소 실패' }, { status: 500 })
  }
}
