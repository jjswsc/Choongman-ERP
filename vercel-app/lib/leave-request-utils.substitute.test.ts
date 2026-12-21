import { describe, expect, it } from 'vitest'
import {
  buildSubstituteLeaveReason,
  getLeaveDayValueFromType,
  isAnnualLeaveFamilyType,
  isSubstituteHolidayLeaveType,
  substituteWorkedDateReasonPrefix,
} from '@/lib/leave-request-utils'

describe('대체휴무 (substitute day off)', () => {
  it('detects the type', () => {
    expect(isSubstituteHolidayLeaveType('대체휴무')).toBe(true)
    expect(isSubstituteHolidayLeaveType('Substitute')).toBe(true)
    expect(isSubstituteHolidayLeaveType('연차')).toBe(false)
    expect(isSubstituteHolidayLeaveType('무급휴가')).toBe(false)
  })

  it('is a full paid day outside the annual-leave family', () => {
    expect(isAnnualLeaveFamilyType('대체휴무')).toBe(false)
    expect(getLeaveDayValueFromType('대체휴무')).toBe(1)
  })

  it('prefixes the worked date so reuse can be detected', () => {
    expect(buildSubstituteLeaveReason('2026-12-19', '')).toBe(substituteWorkedDateReasonPrefix('2026-12-19'))
    expect(buildSubstituteLeaveReason('2026-12-19', ' 행사 지원 ')).toBe('[대체 근무일 2026-12-19] 행사 지원')
  })
})
