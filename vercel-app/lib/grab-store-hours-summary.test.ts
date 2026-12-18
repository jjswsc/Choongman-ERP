import { describe, expect, it } from 'vitest'
import {
  listGrabSpecialOpeningHourHits,
  summarizeGrabStoreHours,
} from '@/lib/grab-store-hours-summary'

describe('grab-store-hours-summary', () => {
  it('flags CloseAllDay special hours that cover today', () => {
    const hits = listGrabSpecialOpeningHourHits(
      [
        {
          startDate: '2026-12-18',
          endDate: '2027-01-16',
          metadata: { description: 'Temp close' },
          openingHours: { openPeriodType: 'CloseAllDay' },
        },
      ],
      '2026-12-18'
    )
    expect(hits).toHaveLength(1)
    expect(hits[0]?.coversToday).toBe(true)
    expect(hits[0]?.openPeriodType).toBe('CloseAllDay')
  })

  it('summarizes special hours with TODAY mark', () => {
    const text = summarizeGrabStoreHours(
      {
        openingHour: {
          fri: [{ startTime: '10:00', endTime: '22:00' }],
        },
        specialOpeningHours: [
          {
            startDate: '2026-12-18',
            endDate: '2027-01-16',
            openingHours: { openPeriodType: 'CloseAllDay' },
            metadata: { description: 'Holiday' },
          },
        ],
      },
      { todayYmd: '2026-12-18', merchantID: '3-TEST' }
    )
    expect(text).toContain('merchantID: 3-TEST')
    expect(text).toContain('2026-12-18~2027-01-16 CloseAllDay')
    expect(text).toContain('[TODAY]')
    expect(text).toContain('CloseAllDay 특별시간')
  })
})
