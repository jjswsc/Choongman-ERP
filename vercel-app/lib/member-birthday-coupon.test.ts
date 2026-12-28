import { describe, expect, it } from 'vitest'
import {
  isMemberBirthdayCoupon,
  MEMBER_BIRTHDAY_COUPON_NO_BIRTH_DATE_MESSAGE,
  MEMBER_BIRTHDAY_COUPON_OUT_OF_WINDOW_MESSAGE,
  memberBirthdayCouponRejectMessage,
  resolveMemberBirthdayCouponWindow,
} from '@/lib/member-birthday-coupon'

describe('member birthday coupon', () => {
  it('detects birthday coupons by code or name', () => {
    expect(isMemberBirthdayCoupon('CMHBDCOUPON', 'Birthday Exclusive')).toBe(true)
    expect(isMemberBirthdayCoupon('X1', 'คูปองวันเกิด')).toBe(true)
    expect(isMemberBirthdayCoupon('GDF100P', '100 Point')).toBe(false)
  })

  it('allows use from 3 days before to 3 days after the birthday', () => {
    const at = (today: string) => resolveMemberBirthdayCouponWindow('1990-06-10', today)
    expect(at('2026-06-06').usableNow).toBe(false)
    expect(at('2026-06-07')).toMatchObject({ start: '2026-06-07', end: '2026-06-13', usableNow: true })
    expect(at('2026-06-13').usableNow).toBe(true)
    expect(at('2026-06-14')).toMatchObject({ start: '2027-06-07', end: '2027-06-13', usableNow: false })
  })

  it('handles windows that cross the new year', () => {
    expect(resolveMemberBirthdayCouponWindow('1990-01-01', '2026-12-29')).toMatchObject({
      start: '2026-12-29',
      end: '2027-01-04',
      usableNow: true,
    })
    expect(resolveMemberBirthdayCouponWindow('1990-12-31', '2027-01-03')).toMatchObject({
      start: '2026-12-28',
      end: '2027-01-03',
      usableNow: true,
    })
  })

  it('uses Feb 28 for Feb 29 birthdays in non-leap years', () => {
    expect(resolveMemberBirthdayCouponWindow('2000-02-29', '2027-02-28')).toMatchObject({
      start: '2027-02-25',
      end: '2027-03-03',
      usableNow: true,
    })
  })

  it('rejects missing birthdays and out-of-window use', () => {
    expect(memberBirthdayCouponRejectMessage(resolveMemberBirthdayCouponWindow('', '2026-06-10'))).toBe(
      MEMBER_BIRTHDAY_COUPON_NO_BIRTH_DATE_MESSAGE
    )
    expect(
      memberBirthdayCouponRejectMessage(resolveMemberBirthdayCouponWindow('1990-06-10', '2026-07-01'))
    ).toBe(MEMBER_BIRTHDAY_COUPON_OUT_OF_WINDOW_MESSAGE)
    expect(
      memberBirthdayCouponRejectMessage(resolveMemberBirthdayCouponWindow('1990-06-10', '2026-06-10'))
    ).toBeNull()
  })
})
