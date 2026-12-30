import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/verify-auth'
import {
  isMissingOnboardingSchemaError,
  normalizeOnboardingPhase,
  normalizeOnboardingTrack,
} from '@/lib/employee-onboarding'
import {
  addOnboardingItem,
  canManageOnboardingItems,
  canViewOnboarding,
  deleteOnboardingItem,
  loadOnboardingDueSettings,
  loadOnboardingItems,
  saveOnboardingDueSettings,
  saveOnboardingItems,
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
  try {
    const { searchParams } = new URL(request.url)
    const track = normalizeOnboardingTrack(searchParams.get('track'))
    const items = await loadOnboardingItems({
      activeOnly: searchParams.get('activeOnly') === '1',
      track,
    })
    const settings = await loadOnboardingDueSettings()
    return NextResponse.json(
      {
        success: true,
        items,
        settings,
        canManage: canManageOnboardingItems(authRes.auth),
      },
      { headers }
    )
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error('hr/onboarding/items GET:', msg)
    if (isMissingOnboardingSchemaError(e)) {
      return NextResponse.json(
        { success: true, items: [], settings: { trainDueDays: 14, verifyDueDays: 30 }, canManage: false, schemaReady: false },
        { headers }
      )
    }
    return NextResponse.json(
      { success: false, msg: '교육 항목을 불러오지 못했습니다.', detail: msg },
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
  if (!canManageOnboardingItems(authRes.auth)) {
    return NextResponse.json({ success: false, msg: '항목 설정은 본사만 할 수 있습니다.' }, { status: 403, headers })
  }
  try {
    const body = (await request.json()) as Record<string, unknown>
    const action = String(body.action || 'save')
    if (action === 'settings') {
      const settings = await saveOnboardingDueSettings(body)
      return NextResponse.json({ success: true, settings }, { headers })
    }
    if (action === 'add') {
      const track = normalizeOnboardingTrack(body.track)
      const phase = normalizeOnboardingPhase(body.phase)
      const name = String(body.name || '').trim()
      if (!track || !phase || !name) {
        return NextResponse.json({ success: false, msg: '트랙·단계·이름이 필요합니다.' }, { status: 400, headers })
      }
      const item = await addOnboardingItem({
        track,
        phase,
        mainCat: String(body.mainCat || ''),
        name,
        description: String(body.description || ''),
        required: body.required !== false,
      })
      return NextResponse.json({ success: true, item }, { headers })
    }
    if (action === 'delete') {
      const id = Number(body.id || 0)
      if (!id) {
        return NextResponse.json({ success: false, msg: 'id가 필요합니다.' }, { status: 400, headers })
      }
      await deleteOnboardingItem(id)
      return NextResponse.json({ success: true }, { headers })
    }
    const updatesRaw = Array.isArray(body.updates) ? body.updates : []
    const updates = updatesRaw.map((row) => {
      const o = (row && typeof row === 'object' ? row : {}) as Record<string, unknown>
      return {
        id: Number(o.id || 0),
        mainCat: String(o.mainCat || ''),
        name: String(o.name || ''),
        description: String(o.description || ''),
        required: o.required !== false,
        useFlag: o.useFlag !== false,
        sortOrder: Number(o.sortOrder) || 0,
      }
    })
    await saveOnboardingItems(updates)
    return NextResponse.json({ success: true }, { headers })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error('hr/onboarding/items POST:', msg)
    return NextResponse.json({ success: false, msg }, { status: 400, headers })
  }
}
