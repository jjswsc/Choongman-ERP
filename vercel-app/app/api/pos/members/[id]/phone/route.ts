import { NextRequest, NextResponse } from 'next/server'
import {
  buildMemberPortalProfileUpdate,
  memberPortalProfileSaveErrorCode,
} from '@/lib/member-portal-profile-update'
import { getMemberSummaryById, updateMember } from '@/lib/members-server'
import { resolveMembersTenantScope } from '@/lib/members-tenant-scope'
import { requireAuth } from '@/lib/verify-auth'

/** POS 카운터 — 이름으로 찾은 회원에 전화번호를 넣거나 고친다. */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireAuth(req, 'any')
  if (authRes.errorResponse) return authRes.errorResponse
  try {
    const params = await context.params
    const id = Number(params.id || 0)
    if (!id) {
      return NextResponse.json({ success: false, code: 'not_found' }, { status: 400 })
    }
    const tenantScope = await resolveMembersTenantScope({ auth: authRes.auth })
    const current = await getMemberSummaryById(id, tenantScope)
    if (!current) {
      return NextResponse.json({ success: false, code: 'not_found' }, { status: 404 })
    }
    const body = (await req.json()) as { phone?: string }
    const built = buildMemberPortalProfileUpdate(
      { name: current.name, fullName: current.fullName, phone: current.phone },
      { name: current.fullName || current.name, phone: String(body.phone || '') }
    )
    if (!built.ok) {
      return NextResponse.json({ success: false, code: built.code }, { status: 400 })
    }
    if (!built.patch.phone) {
      if (!String(body.phone || '').trim()) {
        return NextResponse.json({ success: false, code: 'invalid_phone' }, { status: 400 })
      }
      return NextResponse.json({ success: true, member: current })
    }
    const member = await updateMember({
      id,
      phone: built.patch.phone,
      tenantScope,
    })
    return NextResponse.json({ success: true, member })
  } catch (e) {
    const code = memberPortalProfileSaveErrorCode(e)
    if (code === 'save_failed') console.error('POST /api/pos/members/[id]/phone', e)
    return NextResponse.json(
      { success: false, code },
      { status: code === 'duplicate_phone' ? 409 : 400 }
    )
  }
}
