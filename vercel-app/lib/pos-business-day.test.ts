import { describe, expect, it } from 'vitest'
import {
  addDaysYmd,
  getBangkokDateStr,
  getPosBusinessDateStrFromConfig,
  isPosSettlementCloseBeforeBusinessStart,
  listHourKeysForBusinessHours,
  POS_TIMEZONE,
  unionHourKeysForBusinessHours,
} from '@/lib/pos-business-day'

function intlYmd(ms: number): string {
  return new Date(ms).toLocaleDateString('en-CA', { timeZone: POS_TIMEZONE })
}

describe('getBangkokDateStr', () => {
  it('Intl(Asia/Bangkok) 결과와 같다 — 자정 경계 포함', () => {
    const samples: number[] = []
    for (let day = 0; day < 400; day += 1) {
      const midnightBkk = Date.UTC(2025, 0, 1 + day) - 7 * 3600_000
      samples.push(midnightBkk - 1, midnightBkk, midnightBkk + 1, midnightBkk + 13 * 3600_000)
    }
    let seed = 12345
    for (let i = 0; i < 2000; i += 1) {
      seed = (seed * 1103515245 + 12345) % 2 ** 31
      samples.push(Date.UTC(1990, 0, 1) + (seed / 2 ** 31) * (Date.UTC(2060, 0, 1) - Date.UTC(1990, 0, 1)))
    }
    for (const ms of samples) {
      expect(getBangkokDateStr(new Date(ms))).toBe(intlYmd(ms))
    }
  })

  it('Invalid Date 는 기존과 동일', () => {
    const bad = new Date('nope')
    expect(getBangkokDateStr(bad)).toBe(bad.toLocaleDateString('en-CA', { timeZone: POS_TIMEZONE }))
  })
})

describe('addDaysYmd', () => {
  it('월·연·윤년 경계', () => {
    expect(addDaysYmd('2026-10-31', 1)).toBe('2026-11-01')
    expect(addDaysYmd('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDaysYmd('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDaysYmd('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDaysYmd('2026-10-15', 0)).toBe('2026-10-15')
  })
})

describe('getPosBusinessDateStrFromConfig', () => {
  const hours = { start: { hour: 8, minute: 0 }, end: { hour: 8, minute: 0 } }
  it('영업 시작 전 새벽은 전날 영업일', () => {
    expect(getPosBusinessDateStrFromConfig(new Date('2026-10-15T07:59:00+07:00'), hours)).toBe('2026-10-14')
    expect(getPosBusinessDateStrFromConfig(new Date('2026-10-15T08:00:00+07:00'), hours)).toBe('2026-10-15')
  })
})

describe('listHourKeysForBusinessHours', () => {
  it('start===end → 00–23 전체', () => {
    const keys = listHourKeysForBusinessHours({
      start: { hour: 8, minute: 0 },
      end: { hour: 8, minute: 0 },
    })
    expect(keys).toHaveLength(24)
    expect(keys[0]).toBe('00')
    expect(keys[23]).toBe('23')
  })

  it('같은 날 개·폐점 → 오픈 시부터 마감 전 시만', () => {
    expect(
      listHourKeysForBusinessHours({
        start: { hour: 10, minute: 0 },
        end: { hour: 22, minute: 0 },
      })
    ).toEqual(['10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20', '21'])
  })

  it('심야 영업(10–02) → 오픈부터 순환', () => {
    expect(
      listHourKeysForBusinessHours({
        start: { hour: 10, minute: 0 },
        end: { hour: 2, minute: 0 },
      })
    ).toEqual([
      '10',
      '11',
      '12',
      '13',
      '14',
      '15',
      '16',
      '17',
      '18',
      '19',
      '20',
      '21',
      '22',
      '23',
      '00',
      '01',
    ])
  })

  it('영업 밖 실적 시는 extra로 포함', () => {
    const keys = listHourKeysForBusinessHours(
      { start: { hour: 10, minute: 0 }, end: { hour: 22, minute: 0 } },
      ['08', '10']
    )
    expect(keys[0]).toBe('10')
    expect(keys).toContain('08')
  })
})


describe('isPosSettlementCloseBeforeBusinessStart', () => {
  const gapHours = {
    start: { hour: 9, minute: 4 },
    end: { hour: 4, minute: 9 },
  }
  const rollingSix = {
    start: { hour: 6, minute: 0 },
    end: { hour: 6, minute: 0 },
  }

  it('실롬 2026-12-31 04:12 — 아직 시작 전인 당일 마감을 막는다', () => {
    const at = new Date('2026-12-31T04:12:00+07:00')
    expect(isPosSettlementCloseBeforeBusinessStart('2026-12-31', gapHours, at)).toBe(true)
    expect(isPosSettlementCloseBeforeBusinessStart('2026-12-30', gapHours, at)).toBe(false)
  })

  it('06:00 롤링 — 새벽 4시는 전날만 마감할 수 있다', () => {
    const at = new Date('2026-12-31T04:12:00+07:00')
    expect(isPosSettlementCloseBeforeBusinessStart('2026-12-31', rollingSix, at)).toBe(true)
    expect(isPosSettlementCloseBeforeBusinessStart('2026-12-30', rollingSix, at)).toBe(false)
  })

  it('영업 시작 시각부터는 그날 마감을 허용한다', () => {
    const atStart = new Date('2026-12-31T06:00:00+07:00')
    expect(isPosSettlementCloseBeforeBusinessStart('2026-12-31', rollingSix, atStart)).toBe(false)
    const before = new Date('2026-12-31T05:59:59+07:00')
    expect(isPosSettlementCloseBeforeBusinessStart('2026-12-31', rollingSix, before)).toBe(true)
  })
})

describe('unionHourKeysForBusinessHours', () => {
  it('여러 매장 개·폐점 합집합(0→23 순)', () => {
    expect(
      unionHourKeysForBusinessHours([
        { start: { hour: 10, minute: 0 }, end: { hour: 14, minute: 0 } },
        { start: { hour: 18, minute: 0 }, end: { hour: 22, minute: 0 } },
      ])
    ).toEqual(['10', '11', '12', '13', '18', '19', '20', '21'])
  })
})
