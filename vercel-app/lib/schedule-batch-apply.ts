/**
 * 스케줄 일괄 입력 — 여러 명, 그리고 같은 요일을 그 달 전체에 넣기.
 * 월 적용은 해당 날짜·해당 직원만 바꾸고, 주 전체를 지우지 않는다.
 */
import { getDayOfWeekBangkok } from '@/lib/attendance-utils'
import {
  buildScheduleEmployeeRoster,
  resolveScheduleSavePayloadFromSlot,
  scheduleBreakSlotKey,
  scheduleSaveDedupeId,
  scheduleSlotKeyFromLoadedRow,
} from '@/lib/schedule-employee-slot'

export type ScheduleShiftDraft = {
  pIn: string
  pOut: string
  pBS: string
  pBE: string
  plan_in_prev_day: boolean
}

function formatExtendedMinutes(totalMin: number): string {
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/**
 * 일괄 입력 값 → 저장 시각.
 * 퇴근이 자정을 넘으면 pOut 은 다음날 시각이고 plan_in_prev_day 가 켜진다.
 * 휴게는 그리드와 같이 24시 이상(25:00 등)을 그대로 둔다.
 */
export function shiftDraftFromQuick(
  quickStart: string,
  workHours: number,
  breakStart: string,
  breakHours: number
): ScheduleShiftDraft {
  const [sh, sm] = quickStart.split(':').map(Number)
  const startMin = (sh || 0) * 60 + (sm || 0)
  const endMin = startMin + (Number(workHours) + Number(breakHours)) * 60
  const overnight = endMin >= 24 * 60
  const pOutMin = overnight ? endMin - 24 * 60 : endMin
  let pBS = ''
  let pBE = ''
  if (Number(breakHours) > 0) {
    const [bsh, bsm] = breakStart.split(':').map(Number)
    const bStart = (bsh || 0) * 60 + (bsm || 0)
    const bEnd = bStart + Number(breakHours) * 60
    pBS = formatExtendedMinutes(bStart)
    pBE = formatExtendedMinutes(bEnd)
  }
  return {
    pIn: formatExtendedMinutes(startMin),
    pOut: formatExtendedMinutes(pOutMin),
    pBS,
    pBE,
    plan_in_prev_day: overnight,
  }
}

/** anchor 날짜가 속한 달에서, 그 날짜와 같은 요일만 (YYYY-MM-DD, 오름차순). */
export function sameWeekdayDatesInMonth(anchorDate: string): string[] {
  const s = anchorDate.trim().slice(0, 10)
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return []
  const year = parseInt(m[1], 10)
  const month = parseInt(m[2], 10)
  if (!year || month < 1 || month > 12) return []
  const want = getDayOfWeekBangkok(s)
  const dim = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const out: string[] = []
  for (let d = 1; d <= dim; d++) {
    const date = `${m[1]}-${m[2]}-${String(d).padStart(2, '0')}`
    if (getDayOfWeekBangkok(date) === want) out.push(date)
  }
  return out
}

export function applyStaffShiftToSlots(
  slotData: Record<string, string[]>,
  params: {
    day: number
    area: string
    slotKey: string
    startHour: number
    gridEndHour: number
    quickStart: string
    workHours: number
    breakStart: string
    breakHours: number
    /** 그날 다른 구역에 있던 이 사람 칸도 지우고 이 근무로 바꾼다 */
    replaceAllAreas?: boolean
  }
): Record<string, string[]> {
  const slotKey = params.slotKey
  if (!slotKey) return slotData
  const brkKey = scheduleBreakSlotKey(slotKey)
  const next: Record<string, string[]> = { ...slotData }
  const [sh, sm] = params.quickStart.split(':').map(Number)
  const startMin = (sh || 0) * 60 + (sm || 0)
  const endMin = startMin + (params.workHours + params.breakHours) * 60
  const [bsh, bsm] = params.breakStart.split(':').map(Number)
  const bStartMin = (bsh || 0) * 60 + (bsm || 0)
  const bEndMin = bStartMin + params.breakHours * 60

  if (params.replaceAllAreas) {
    for (const key of Object.keys(slotData)) {
      if (!key.startsWith(`${params.day}-`)) continue
      const filtered = (slotData[key] || []).filter((n) => n !== slotKey && n !== brkKey)
      if (filtered.length === 0) delete next[key]
      else next[key] = filtered
    }
  }

  for (let h = params.startHour; h <= params.gridEndHour; h++) {
    for (const half of [0, 30]) {
      const time = `${String(h).padStart(2, '0')}:${String(half).padStart(2, '0')}`
      const currMin = h * 60 + half
      const key = `${params.day}-${params.area}-${time}`
      const names = (next[key] || []).filter((n) => n !== slotKey && n !== brkKey)
      if (currMin >= startMin && currMin < endMin) {
        const val = params.breakHours > 0 && currMin >= bStartMin && currMin < bEndMin ? brkKey : slotKey
        if (!names.includes(val)) names.push(val)
      }
      if (names.length) next[key] = names
      else delete next[key]
    }
  }
  return next
}

export type ScheduleMergeExisting = {
  id: number
  date: string
  name: string
  employeeCode: string
  employeeId: number
}

/** 날짜|직원. 코드·이름이 달라도 같은 직원이면 같은 키. */
export function schedulePersonDateKey(
  date: string,
  slotKey: string,
  roster: ReturnType<typeof buildScheduleEmployeeRoster>
): string {
  const dateStr = String(date || '').trim().slice(0, 10)
  const key = String(slotKey || '').trim()
  if (!dateStr || !key) return ''
  const resolved = resolveScheduleSavePayloadFromSlot(key, roster)
  const dedupeId = scheduleSaveDedupeId(resolved, key)
  if (!dedupeId) return ''
  return `${dateStr}|${dedupeId}`
}

export function existingRowPersonDateKey(
  row: ScheduleMergeExisting,
  roster: ReturnType<typeof buildScheduleEmployeeRoster>
): string {
  const loaded = scheduleSlotKeyFromLoadedRow(
    {
      name: row.name,
      employeeCode: row.employeeCode,
      employeeId: row.employeeId,
    },
    roster
  )
  const slotKey = loaded || row.employeeCode || row.name
  return schedulePersonDateKey(row.date, slotKey, roster)
}

export function groupExistingIdsByPersonDate(
  existing: ScheduleMergeExisting[],
  roster: ReturnType<typeof buildScheduleEmployeeRoster>
): Map<string, number[]> {
  const map = new Map<string, number[]>()
  for (const row of existing) {
    const id = Math.floor(Number(row.id))
    if (!Number.isFinite(id) || id <= 0) continue
    const personDate = existingRowPersonDateKey(row, roster)
    if (!personDate) continue
    const arr = map.get(personDate) || []
    arr.push(id)
    map.set(personDate, arr)
  }
  return map
}
