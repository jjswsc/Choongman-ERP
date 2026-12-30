import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/verify-auth'
import { resolveSaasTenantScope } from '@/lib/saas-tenant-scope'
import { normalizeOnboardingCheckResult } from '@/lib/employee-onboarding'
import {
  canViewOnboarding,
  canWriteOnboardingChecks,
  getOnboardingCaseDetail,
  listOnboardingRows,
  saveOnboardingCaseMeta,
  saveOnboardingCheck,
} from '@/lib/employee-onboarding-server'

export const dynamic = 'force-dynamic'

function corsHeaders() {
  const headers = new Headers()
  headers.set('Access-Control-Allow-Origin', '*')
  headers.set('Cache-Control', 'no-store, max-age=0')
  return headers
}

export async function GET(request: NextRequest) {
  const headers = corsHeaders()
  const authRes = await requireAuth(request, 'manager')
  if (authRes.errorResponse) {
    authRes.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
    return authRes.errorResponse
  }
  if (!canViewOnboarding(authRes.auth)) {
    return NextResponse.json({ success: false, msg: '조회 권한이 없습니다.' }, { status: 403, headers })
  }
  const tenantScope = await resolveSaasTenantScope({ auth: authRes.auth })
  const { searchParams } = new URL(request.url)
  const employeeId = Number(searchParams.get('employeeId') || 0)
  try {
    if (employeeId > 0) {
      const detail = await getOnboardingCaseDetail({
        auth: authRes.auth,
        tenantScope,
        employeeId,
      })
      if (!detail) {
        return NextResponse.json({ success: false, msg: '대상 직원을 찾을 수 없습니다.' }, { status: 404, headers })
      }
      return NextResponse.json({ success: true, detail }, { headers })
    }
    const listed = await listOnboardingRows({
      auth: authRes.auth,
      tenantScope,
      storeFilter: String(searchParams.get('store') || ''),
      trackFilter: String(searchParams.get('track') || ''),
      statusFilter: String(searchParams.get('status') || ''),
      hqOnly: searchParams.get('hq') === '1',
    })
    return NextResponse.json(
      {
        success: true,
        schemaReady: listed.schemaReady,
        settings: listed.settings,
        list: listed.rows,
        canWrite: canWriteOnboardingChecks(authRes.auth),
      },
      { headers }
    )
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error('hr/onboarding GET:', msg)
    return NextResponse.json(
      { success: false, msg: '신규 직원 교육 목록을 불러오지 못했습니다.', detail: msg },
      { status: 500, headers }
    )
  }
}

export async function POST(request: NextRequest) {
  const headers = corsHeaders()
  const authRes = await requireAuth(request, 'manager')
  if (authRes.errorResponse) {
    authRes.errorResponse.headers.set('Access-Control-Allow-Origin', '*')
    return authRes.errorResponse
  }
  if (!canWriteOnboardingChecks(authRes.auth)) {
    return NextResponse.json({ success: false, msg: '교육 체크 권한이 없습니다.' }, { status: 403, headers })
  }
  const tenantScope = await resolveSaasTenantScope({ auth: authRes.auth })
  try {
    const body = (await request.json()) as Record<string, unknown>
    const action = String(body.action || 'check')
    const employeeId = Number(body.employeeId || 0)
    if (!employeeId) {
      return NextResponse.json({ success: false, msg: 'employeeId가 필요합니다.' }, { status: 400, headers })
    }
    if (action === 'meta') {
      const detail = await saveOnboardingCaseMeta({
        auth: authRes.auth,
        tenantScope,
        employeeId,
        coachName: body.coachName != null ? String(body.coachName) : undefined,
        memo: body.memo != null ? String(body.memo) : undefined,
      })
      return NextResponse.json({ success: true, detail }, { headers })
    }
    const itemId = Number(body.itemId || 0)
    if (!itemId) {
      return NextResponse.json({ success: false, msg: 'itemId가 필요합니다.' }, { status: 400, headers })
    }
    const detail = await saveOnboardingCheck({
      auth: authRes.auth,
      tenantScope,
      employeeId,
      itemId,
      result: normalizeOnboardingCheckResult(body.result),
      memo: body.memo != null ? String(body.memo) : undefined,
      coachName: body.coachName != null ? String(body.coachName) : undefined,
    })
    return NextResponse.json({ success: true, detail }, { headers })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error('hr/onboarding POST:', msg)
    return NextResponse.json({ success: false, msg }, { status: 400, headers })
  }
}
