import { getBangkokTodayDateString } from '@/lib/bangkok-time'
import {
  isMemberBirthdayCoupon,
  resolveMemberBirthdayCouponWindow,
  type MemberBirthdayCouponWindow,
} from '@/lib/member-birthday-coupon'
import { supabaseSelectFilter } from '@/lib/supabase-server'

/** 앞쪽 회원 ID 우선 — 같은 전화번호의 다른 회원 계정에 생일이 있으면 그 값을 쓴다 */
export async function loadMemberBirthdayCouponWindow(memberIds: number[]): Promise<MemberBirthdayCouponWindow> {
  const today = getBangkokTodayDateString()
  const ids = [...new Set(memberIds.map((id) => Math.trunc(Number(id || 0))).filter((id) => id > 0))]
  if (!ids.length) return resolveMemberBirthdayCouponWindow('', today)
  const rows = ((await supabaseSelectFilter('members', `id=in.(${ids.join(',')})`, {
    limit: ids.length,
    select: 'id,birth_date',
  })) || []) as Array<{ id?: number; birth_date?: string | null }>
  const byId = new Map(rows.map((row) => [Number(row.id || 0), String(row.birth_date || '')]))
  for (const id of ids) {
    const window = resolveMemberBirthdayCouponWindow(byId.get(id), today)
    if (window.hasBirthDate) return window
  }
  return resolveMemberBirthdayCouponWindow('', today)
}

export async function attachMemberBirthdayCouponWindow<T extends { couponCode?: string; couponName?: string }>(
  rows: T[],
  memberIds: number[]
): Promise<Array<T & { birthdayWindow?: MemberBirthdayCouponWindow }>> {
  if (!rows.some((row) => isMemberBirthdayCoupon(row.couponCode, row.couponName))) return rows
  const birthdayWindow = await loadMemberBirthdayCouponWindow(memberIds)
  return rows.map((row) =>
    isMemberBirthdayCoupon(row.couponCode, row.couponName) ? { ...row, birthdayWindow } : row
  )
}
