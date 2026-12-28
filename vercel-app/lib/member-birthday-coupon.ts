import { addBangkokCalendarDays, addBangkokCalendarYears } from '@/lib/bangkok-time'
import { normalizeMemberBirthDateInput } from '@/lib/member-phone-lookup'

/** 생일 쿠폰 사용 가능 범위: 생일 전 3일 ~ 생일 후 3일 (방콕 날짜, 총 7일) */
export const MEMBER_BIRTHDAY_COUPON_WINDOW_DAYS = 3

export const MEMBER_BIRTHDAY_COUPON_OUT_OF_WINDOW_MESSAGE =
  '생일 쿠폰은 생일 전후 3일 동안만 사용할 수 있습니다.'
export const MEMBER_BIRTHDAY_COUPON_NO_BIRTH_DATE_MESSAGE =
  '회원 정보에 생일이 등록되어 있지 않아 생일 쿠폰을 사용할 수 없습니다.'

export type MemberBirthdayCouponWindow = {
  windowDays: number
  /** 방콕 YYYY-MM-DD. 생일 미등록이면 빈 문자열 */
  start: string
  end: string
  usableNow: boolean
  hasBirthDate: boolean
}

export function isMemberBirthdayCoupon(code?: string | null, name?: string | null): boolean {
  const c = String(code || '').trim().toUpperCase()
  if (c.includes('HBD') || c.includes('BIRTHDAY')) return true
  return /birthday|생일|วันเกิด/i.test(String(name || ''))
}

function parseBirthYmd(raw: string | null | undefined): string {
  const ymd = normalizeMemberBirthDateInput(String(raw || ''))
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ''
  const month = Number(ymd.slice(5, 7))
  const day = Number(ymd.slice(8, 10))
  if (month < 1 || month > 12 || day < 1) return ''
  const lastDay = new Date(Date.UTC(2000, month, 0)).getUTCDate()
  if (day > lastDay) return ''
  // 윤년 기준으로 두어 2/29를 보존하고, 비윤년에는 2/28로 맞춘다
  return `2000-${ymd.slice(5, 10)}`
}

/** 오늘이 포함된 생일 쿠폰 기간, 없으면 다음 생일 쿠폰 기간 */
export function resolveMemberBirthdayCouponWindow(
  birthDate: string | null | undefined,
  todayYmd: string,
  windowDays = MEMBER_BIRTHDAY_COUPON_WINDOW_DAYS
): MemberBirthdayCouponWindow {
  const days = Math.max(0, Math.trunc(windowDays))
  const base = parseBirthYmd(birthDate)
  const todayYear = Number(String(todayYmd || '').slice(0, 4))
  if (!base || !Number.isFinite(todayYear) || !/^\d{4}-\d{2}-\d{2}$/.test(todayYmd)) {
    return { windowDays: days, start: '', end: '', usableNow: false, hasBirthDate: false }
  }

  for (const year of [todayYear - 1, todayYear, todayYear + 1]) {
    const anniversary = addBangkokCalendarYears(base, year - 2000)
    const start = addBangkokCalendarDays(anniversary, -days)
    const end = addBangkokCalendarDays(anniversary, days)
    if (end < todayYmd) continue
    return { windowDays: days, start, end, usableNow: start <= todayYmd, hasBirthDate: true }
  }
  return { windowDays: days, start: '', end: '', usableNow: false, hasBirthDate: false }
}

export function memberBirthdayCouponRejectMessage(window: MemberBirthdayCouponWindow): string | null {
  if (!window.hasBirthDate) return MEMBER_BIRTHDAY_COUPON_NO_BIRTH_DATE_MESSAGE
  if (!window.usableNow) return MEMBER_BIRTHDAY_COUPON_OUT_OF_WINDOW_MESSAGE
  return null
}
