import { canonicalMemberPhoneForStorage } from '@/lib/member-phone-lookup'

/** 태국 휴대폰. 저장 전 canonical(0으로 시작 10자리) 기준 */
const THAI_MEMBER_MOBILE_RE = /^0[689]\d{8}$/

export type MemberPortalProfileUpdateBody = {
  name?: string
  phone?: string
  birthDate?: string
  gender?: string
  nationality?: string
  email?: string
  consentMarketing?: boolean
}

export type MemberPortalProfileUpdateMember = {
  name?: string | null
  fullName?: string | null
  phone?: string | null
}

export type MemberPortalProfilePatch = {
  name: string
  fullName: string
  birthDate: string
  gender: string
  nationality: string
  email: string
  consentMarketing: boolean
  /** 새로 넣거나 바꾼 번호만. 비우거나 기존과 같으면 생략(로그인 번호 유지) */
  phone?: string
}

export type MemberPortalProfileUpdateCode = 'invalid_phone' | 'missing_name'

export type MemberPortalProfileUpdateResult =
  | { ok: true; patch: MemberPortalProfilePatch }
  | { ok: false; code: MemberPortalProfileUpdateCode }

function text(v: unknown): string {
  return String(v ?? '').trim()
}

/**
 * 회원 포털 「내 정보」저장.
 * 생일·성별·국적·이메일은 비어 있어도 된다.
 * 전화번호는 나중에 추가·수정할 수 있다. 비우면 기존 번호를 지우지 않는다.
 * 이름 이모지 등 유니코드는 그대로 둔다.
 */
export function buildMemberPortalProfileUpdate(
  member: MemberPortalProfileUpdateMember,
  body: MemberPortalProfileUpdateBody
): MemberPortalProfileUpdateResult {
  const submittedName = text(body.name)
  const fallbackName = text(member.fullName) || text(member.name)
  const name = submittedName || fallbackName
  if (!name) return { ok: false, code: 'missing_name' }

  const patch: MemberPortalProfilePatch = {
    name,
    fullName: name,
    birthDate: text(body.birthDate),
    gender: text(body.gender),
    nationality: text(body.nationality),
    email: text(body.email),
    consentMarketing: Boolean(body.consentMarketing),
  }

  const rawPhone = text(body.phone)
  const currentPhone = canonicalMemberPhoneForStorage(text(member.phone))
  const nextPhone = rawPhone ? canonicalMemberPhoneForStorage(rawPhone) : ''
  // 빈 칸·같은 번호(0xx / +66 / 66…)는 전화 컬럼을 건드리지 않는다.
  if (rawPhone && nextPhone !== currentPhone) {
    if (!THAI_MEMBER_MOBILE_RE.test(nextPhone)) {
      return { ok: false, code: 'invalid_phone' }
    }
    patch.phone = nextPhone
  }

  return { ok: true, patch }
}

/**
 * 생일 없이 번호만 저장할 때.
 * 다른 활성 회원이 그 번호를 쓰면 생일을 받아 기존 계정과 맞춘다.
 */
export function linePhoneOnlySaveDecision(
  otherRows: Array<{ id?: number; status?: string | null }>,
  selfId: number
): 'save' | 'need_birth' {
  const blocked = otherRows.some((row) => {
    const id = Number(row.id || 0)
    if (!id || id === selfId) return false
    return String(row.status || 'active').trim().toLowerCase() !== 'inactive'
  })
  return blocked ? 'need_birth' : 'save'
}

/** updateMember 중복 전화(MemberSaveError DUPLICATE_PHONE) → 포털 에러 코드 */
export function memberPortalProfileSaveErrorCode(error: unknown): 'duplicate_phone' | 'save_failed' {
  if (error && typeof error === 'object' && (error as { code?: string }).code === 'DUPLICATE_PHONE') {
    return 'duplicate_phone'
  }
  return 'save_failed'
}
