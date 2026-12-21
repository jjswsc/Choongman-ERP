/**
 * 매출 보너스 결근 패널티 — 휴가 면제 없음.
 * 주 6일 근무 + 1일 휴식: 휴식일은 스케줄(plan_in/out)이 없으면 애초에 결근 대상이 아님.
 * 승인된 병가·연차·무급·ลากิจ 등 모든 휴가는 결근으로 차감(승인 여부만 인정, 대체휴무 외 면제 없음).
 * 휴가 승인 시 스케줄이 삭제되므로, 승인 휴가일은 스케줄과 별도로 결근에 가산한다.
 */

import { isSubstituteHolidayLeaveType } from '@/lib/leave-request-utils'

/** @deprecated 면제 없음 — 항상 false. 호출부 호환용 */
export function isSalesBonusExcusedLeaveType(_type: string | null | undefined): boolean {
  return false
}

/** 승인 휴가일이면 결근 가산 대상(종류 무관). 대체휴무는 주말·휴일 근무와 맞바꾼 휴무라 제외 */
export function isSalesBonusPenaltyLeaveType(type: string | null | undefined): boolean {
  const t = String(type || '').trim()
  if (!t) return false
  return !isSubstituteHolidayLeaveType(t)
}
