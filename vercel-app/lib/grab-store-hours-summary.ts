import type { GrabSpecialOpeningHour, GrabStoreHoursResponse, GrabWeeklyHours } from '@/lib/grab-partner-api'

const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const

function bangkokTodayYmd(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

function ymdInRange(ymd: string, start?: string, end?: string): boolean {
  const s = String(start || '').trim()
  const e = String(end || '').trim()
  if (!s || !e) return false
  return ymd >= s && ymd <= e
}

function formatPeriods(
  periods: Array<{ startTime?: string; endTime?: string }> | undefined
): string {
  if (!periods?.length) return '-'
  return periods
    .map((p) => `${String(p.startTime || '?').trim()}-${String(p.endTime || '?').trim()}`)
    .join(', ')
}

function formatWeeklyOneLine(hours: GrabWeeklyHours | undefined): string {
  if (!hours || typeof hours !== 'object') return '(없음)'
  const parts: string[] = []
  for (const day of DAY_KEYS) {
    const periods = hours[day]
    if (!periods?.length) continue
    parts.push(`${day}:${formatPeriods(periods)}`)
  }
  return parts.length ? parts.join(' | ') : '(비어 있음)'
}

export type GrabSpecialHourHit = {
  startDate: string
  endDate: string
  openPeriodType: string
  description: string
  periodsLabel: string
  coversToday: boolean
}

export function listGrabSpecialOpeningHourHits(
  special: GrabSpecialOpeningHour[] | undefined,
  todayYmd = bangkokTodayYmd()
): GrabSpecialHourHit[] {
  if (!Array.isArray(special) || special.length === 0) return []
  return special.map((row) => {
    const startDate = String(row.startDate || '').trim()
    const endDate = String(row.endDate || '').trim()
    const openPeriodType = String(row.openingHours?.openPeriodType || '').trim() || '?'
    const description = String(row.metadata?.description || '').trim()
    return {
      startDate,
      endDate,
      openPeriodType,
      description,
      periodsLabel: formatPeriods(row.openingHours?.periods),
      coversToday: ymdInRange(todayYmd, startDate, endDate),
    }
  })
}

/** 알림/로그용 짧은 요약 (방콕 오늘 기준) */
export function summarizeGrabStoreHours(
  hours: GrabStoreHoursResponse,
  opts?: { todayYmd?: string; merchantID?: string }
): string {
  const todayYmd = opts?.todayYmd || bangkokTodayYmd()
  const lines: string[] = []
  if (opts?.merchantID) lines.push(`merchantID: ${opts.merchantID}`)
  lines.push(`today(Bangkok): ${todayYmd}`)
  lines.push(`delivery(openingHour): ${formatWeeklyOneLine(hours.openingHour)}`)
  lines.push(`dineIn: ${formatWeeklyOneLine(hours.dineInHour)}`)

  const hits = listGrabSpecialOpeningHourHits(hours.specialOpeningHours, todayYmd)
  if (hits.length === 0) {
    lines.push('specialOpeningHours: (없음)')
    return lines.join('\n')
  }

  lines.push(`specialOpeningHours: ${hits.length}건`)
  for (const hit of hits) {
    const todayMark = hit.coversToday ? ' [TODAY]' : ''
    const desc = hit.description ? ` "${hit.description}"` : ''
    const periods =
      hit.openPeriodType === 'Period' || hit.openPeriodType === 'OpenPeriod'
        ? ` ${hit.periodsLabel}`
        : ''
    lines.push(
      `- ${hit.startDate}~${hit.endDate} ${hit.openPeriodType}${periods}${desc}${todayMark}`
    )
  }

  const closingToday = hits.filter(
    (h) => h.coversToday && /closeallday/i.test(h.openPeriodType)
  )
  if (closingToday.length) {
    lines.push(
      `⚠ 오늘 CloseAllDay 특별시간 ${closingToday.length}건 → 손님 앱에 닫힘으로 보일 수 있음`
    )
  }
  return lines.join('\n')
}
