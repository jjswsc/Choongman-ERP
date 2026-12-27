import { describe, expect, it } from 'vitest'
import type { MemberSummary } from '@/lib/members-server'
import { memberToProfileForm } from '@/components/member-portal/portal-ui'
import { memberPortalProfileError } from '@/lib/member-portal-i18n'
import {
  buildMemberPortalProfileUpdate,
  linePhoneOnlySaveDecision,
  memberPortalProfileSaveErrorCode,
} from '@/lib/member-portal-profile-update'

const emojiName = 'aoy_usa☘️'

function phonelessMember() {
  return { name: emojiName, fullName: emojiName, phone: '' }
}

describe('buildMemberPortalProfileUpdate', () => {
  it('lets a member who skipped phone at signup add one later without other fields', () => {
    const result = buildMemberPortalProfileUpdate(phonelessMember(), {
      name: emojiName,
      phone: '0812345678',
      birthDate: '',
      gender: '',
      nationality: '',
      email: '',
      consentMarketing: false,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.patch.phone).toBe('0812345678')
    expect(result.patch.name).toBe(emojiName)
    expect(result.patch.fullName).toBe(emojiName)
    expect(result.patch.birthDate).toBe('')
    expect(result.patch.gender).toBe('')
    expect(result.patch.nationality).toBe('')
    expect(result.patch.email).toBe('')
  })

  it('normalizes +66, 66, and 9-digit mobiles to the stored 0xx form', () => {
    for (const raw of ['+66812345678', '+66 81-234-5678', '66812345678', '812345678']) {
      const result = buildMemberPortalProfileUpdate(phonelessMember(), {
        name: emojiName,
        phone: raw,
      })
      expect(result.ok, raw).toBe(true)
      if (!result.ok) return
      expect(result.patch.phone, raw).toBe('0812345678')
    }
  })

  it('rejects a phone that is not a Thai mobile and does not require the other fields', () => {
    const result = buildMemberPortalProfileUpdate(phonelessMember(), {
      name: emojiName,
      phone: '12345',
      birthDate: '',
      gender: '',
      nationality: '',
      email: '',
    })
    expect(result).toEqual({ ok: false, code: 'invalid_phone' })
  })

  it('keeps an existing phone when the field is left blank', () => {
    const result = buildMemberPortalProfileUpdate(
      { name: emojiName, phone: '0899999999' },
      { name: emojiName, phone: '   ', email: 'a@b.co' }
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.patch.phone).toBeUndefined()
    expect(result.patch.email).toBe('a@b.co')
  })

  it('does not rewrite the phone when only the format changes', () => {
    const result = buildMemberPortalProfileUpdate(
      { name: 'Member', phone: '66812345678' },
      { name: 'Member', phone: '081-234-5678' }
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.patch.phone).toBeUndefined()
  })

  it('accepts a changed mobile and keeps a legacy stored value that is not edited', () => {
    const changed = buildMemberPortalProfileUpdate(
      { name: emojiName, phone: '0811111111' },
      { name: emojiName, phone: '0891234567' }
    )
    expect(changed.ok).toBe(true)
    if (!changed.ok) return
    expect(changed.patch.phone).toBe('0891234567')

    const legacy = buildMemberPortalProfileUpdate(
      { name: emojiName, phone: 'not-a-phone' },
      { name: emojiName, phone: 'not-a-phone', gender: 'M' }
    )
    expect(legacy.ok).toBe(true)
    if (!legacy.ok) return
    expect(legacy.patch.phone).toBeUndefined()
    expect(legacy.patch.gender).toBe('M')
  })

  it('keeps the saved name when the field is cleared, including emoji', () => {
    const result = buildMemberPortalProfileUpdate(phonelessMember(), {
      name: '   ',
      phone: '0812345678',
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.patch.name).toBe(emojiName)
    expect(result.patch.phone).toBe('0812345678')
  })

  it('asks for a name only when there is no saved name either', () => {
    const result = buildMemberPortalProfileUpdate({ name: '', phone: '' }, { name: '', phone: '' })
    expect(result).toEqual({ ok: false, code: 'missing_name' })
  })
})

describe('linePhoneOnlySaveDecision', () => {
  it('saves a new phone without a birth date', () => {
    expect(linePhoneOnlySaveDecision([], 4)).toBe('save')
    expect(linePhoneOnlySaveDecision([{ id: 4, status: 'active' }], 4)).toBe('save')
    expect(linePhoneOnlySaveDecision([{ id: 9, status: 'inactive' }], 4)).toBe('save')
  })

  it('asks for a birth date when another active member already has the phone', () => {
    expect(linePhoneOnlySaveDecision([{ id: 9, status: 'active' }], 4)).toBe('need_birth')
  })
})

describe('memberPortalProfileSaveErrorCode', () => {
  it('maps a duplicate-phone save error and hides other failures', () => {
    expect(memberPortalProfileSaveErrorCode({ code: 'DUPLICATE_PHONE', message: 'dup' })).toBe(
      'duplicate_phone'
    )
    expect(memberPortalProfileSaveErrorCode(new Error('column birth_date'))).toBe('save_failed')
  })
})

describe('member profile form and localized errors', () => {
  it('prefills an empty phone so it can be edited later', () => {
    const form = memberToProfileForm({
      id: 1,
      memberNo: 'M000001',
      name: emojiName,
      fullName: emojiName,
      phone: '',
      birthDate: '',
      gender: '',
      nationality: '',
      email: '',
    } as MemberSummary)
    expect(form.name).toBe(emojiName)
    expect(form.phone).toBe('')
    expect(form.birthDate).toBe('')
    expect(form.gender).toBe('')
    expect(form.nationality).toBe('')
    expect(form.email).toBe('')
  })

  it('localizes duplicate and invalid phone for th, en, ko, and falls back to English', () => {
    expect(memberPortalProfileError('th', 'duplicate_phone')).toContain('สมาชิก')
    expect(memberPortalProfileError('en', 'duplicate_phone')).toContain('another member')
    expect(memberPortalProfileError('ko', 'invalid_phone')).toContain('0812345678')
    expect(memberPortalProfileError('vi', 'duplicate_phone')).toBe(
      memberPortalProfileError('en', 'duplicate_phone')
    )
    expect(memberPortalProfileError('mm', 'save_failed')).toBe(memberPortalProfileError('en', 'saveFailed'))
    expect(memberPortalProfileError('th', 'save_failed')).toBe('บันทึกไม่สำเร็จ')
  })
})
