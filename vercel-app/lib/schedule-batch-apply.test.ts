import { describe, expect, it } from 'vitest'
import { buildScheduleEmployeeRoster, scheduleBreakSlotKey } from './schedule-employee-slot'
import {
  applyStaffShiftToSlots,
  groupExistingIdsByPersonDate,
  sameWeekdayDatesInMonth,
  schedulePersonDateKey,
  shiftDraftFromQuick,
} from './schedule-batch-apply'

const roster = buildScheduleEmployeeRoster([
  { id: 20, name: 'Chosita Krutkran', nick: 'Bew', employee_code: 'M0020' },
  { id: 21, name: 'Somchai', nick: 'Oh', employee_code: 'M0001' },
])

describe('sameWeekdayDatesInMonth', () => {
  it('2026-12-14 월요일은 그 달의 모든 월요일', () => {
    expect(sameWeekdayDatesInMonth('2026-12-14')).toEqual([
      '2026-12-07',
      '2026-12-14',
      '2026-12-21',
      '2026-12-28',
    ])
  })

  it('2026-12-20 일요일은 12/6부터', () => {
    expect(sameWeekdayDatesInMonth('2026-12-20')).toEqual([
      '2026-12-06',
      '2026-12-13',
      '2026-12-20',
      '2026-12-27',
    ])
  })

  it('윤년 2월 29일도 같은 요일에 포함한다', () => {
    expect(sameWeekdayDatesInMonth('2024-02-29')).toEqual([
      '2024-02-01',
      '2024-02-08',
      '2024-02-15',
      '2024-02-22',
      '2024-02-29',
    ])
  })

  it('잘못된 날짜는 빈 목록', () => {
    expect(sameWeekdayDatesInMonth('')).toEqual([])
    expect(sameWeekdayDatesInMonth('2026-13-01')).toEqual([])
  })
})

describe('shiftDraftFromQuick', () => {
  it('09:00 근무 8시간 휴게 13:00 1시간은 18:00 퇴근', () => {
    expect(shiftDraftFromQuick('09:00', 8, '13:00', 1)).toEqual({
      pIn: '09:00',
      pOut: '18:00',
      pBS: '13:00',
      pBE: '14:00',
      plan_in_prev_day: false,
    })
  })

  it('22:00 근무 8시간은 다음날 06:00 퇴근', () => {
    expect(shiftDraftFromQuick('22:00', 8, '13:00', 0)).toEqual({
      pIn: '22:00',
      pOut: '06:00',
      pBS: '',
      pBE: '',
      plan_in_prev_day: true,
    })
  })

  it('심야 휴게는 24시 이상으로 둔다', () => {
    expect(shiftDraftFromQuick('22:00', 8, '25:00', 1).pBS).toBe('25:00')
    expect(shiftDraftFromQuick('22:00', 8, '25:00', 1).pBE).toBe('26:00')
  })
})

describe('applyStaffShiftToSlots', () => {
  it('여러 칸에 근무와 휴게를 넣고 다른 사람은 유지한다', () => {
    const next = applyStaffShiftToSlots(
      { '0-Kitchen-09:00': ['M0099'] },
      {
        day: 0,
        area: 'Kitchen',
        slotKey: 'M0001',
        startHour: 9,
        gridEndHour: 17,
        quickStart: '09:00',
        workHours: 8,
        breakStart: '13:00',
        breakHours: 1,
      }
    )
    expect(next['0-Kitchen-09:00']).toEqual(['M0099', 'M0001'])
    expect(next['0-Kitchen-13:00']).toEqual([scheduleBreakSlotKey('M0001')])
    expect(next['0-Kitchen-14:00']).toEqual(['M0001'])
    expect(next['0-Kitchen-18:00']).toBeUndefined()
  })

  it('replaceAllAreas 면 같은 날 다른 구역의 그 사람을 지운다', () => {
    const next = applyStaffShiftToSlots(
      { '0-Service-09:00': ['M0001'], '0-Service-10:00': ['M0099'] },
      {
        day: 0,
        area: 'Kitchen',
        slotKey: 'M0001',
        startHour: 9,
        gridEndHour: 9,
        quickStart: '09:00',
        workHours: 1,
        breakStart: '13:00',
        breakHours: 0,
        replaceAllAreas: true,
      }
    )
    expect(next['0-Service-09:00']).toBeUndefined()
    expect(next['0-Service-10:00']).toEqual(['M0099'])
    expect(next['0-Kitchen-09:00']).toEqual(['M0001'])
  })
})

describe('groupExistingIdsByPersonDate', () => {
  it('이름만 있는 기존 행도 직원코드 입력과 같은 키로 묶는다', () => {
    const existing = [
      { id: 5, date: '2026-12-14', name: 'Somchai', employeeCode: '', employeeId: 21 },
      { id: 6, date: '2026-12-14', name: 'Chosita Krutkran', employeeCode: 'M0020', employeeId: 20 },
      { id: 7, date: '2026-12-15', name: 'Somchai', employeeCode: 'M0001', employeeId: 21 },
    ]
    const map = groupExistingIdsByPersonDate(existing, roster)
    const key = schedulePersonDateKey('2026-12-14', 'M0001', roster)
    expect(map.get(key)).toEqual([5])
    expect(map.get(schedulePersonDateKey('2026-12-14', 'M0020', roster))).toEqual([6])
    expect(map.get(schedulePersonDateKey('2026-12-15', 'M0001', roster))).toEqual([7])
  })
})
