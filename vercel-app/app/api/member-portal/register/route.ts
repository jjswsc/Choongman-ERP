import { NextRequest, NextResponse } from 'next/server'
import { approveReferral } from '@/lib/member-crm-server'
import { findMemberByReferralCode, updateMember } from '@/lib/members-server'
import { requireMemberSession } from '@/lib/member-portal-session'
import {
  buildMemberPortalProfileUpdate,
  memberPortalProfileSaveErrorCode,
} from '@/lib/member-portal-profile-update'

export async function POST(req: NextRequest) {
  const { member, error } = await requireMemberSession(req)
  if (error) return error
  try {
    const body = (await req.json()) as {
      name?: string
      phone?: string
      birthDate?: string
      gender?: string
      nationality?: string
      email?: string
      consentMarketing?: boolean
      referralCode?: string
    }
    const memberId = member!.id
    const inputReferrerCode = String(body.referralCode || '').trim().toUpperCase()
    let referredByMemberId: number | undefined
    if (inputReferrerCode && !member!.referredByMemberId) {
      const referrer = await findMemberByReferralCode(inputReferrerCode)
      if (referrer?.id && referrer.id !== memberId) {
        referredByMemberId = referrer.id
      }
    }

    const built = buildMemberPortalProfileUpdate(
      { name: member!.name, fullName: member!.fullName, phone: member!.phone },
      body
    )
    if (!built.ok) {
      return NextResponse.json({ success: false, code: built.code }, { status: 400 })
    }

    const updated = await updateMember({
      id: memberId,
      ...built.patch,
      ...(member!.joinChannel ? {} : { joinChannel: 'homepage' }),
      ...(referredByMemberId ? { referredByMemberId } : {}),
    })

    if (referredByMemberId) {
      try {
        await approveReferral({
          referrerMemberId: referredByMemberId,
          referredMemberId: memberId,
        })
      } catch {
        /* duplicate referral reward — ignore */
      }
    }

    return NextResponse.json({ success: true, member: updated })
  } catch (e) {
    const code = memberPortalProfileSaveErrorCode(e)
    if (code === 'save_failed') console.error('POST /api/member-portal/register', e)
    return NextResponse.json({ success: false, code }, { status: code === 'duplicate_phone' ? 409 : 400 })
  }
}
