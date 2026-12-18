import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearPosAutoPrintDedupeForTests,
  expandPosHallAutoprintDedupeKeys,
  posPaymentAutoPrintDedupeKey,
  releasePosAutoPrintKey,
  reservePosAutoPrintKeys,
  reservePosAutoPrintKey,
} from './pos-auto-print-dedupe'

describe('reservePosAutoPrintKey', () => {
  beforeEach(() => {
    const bag: Record<string, string> = {}
    const localStorage = {
      getItem: (k: string) => bag[k] ?? null,
      setItem: (k: string, v: string) => {
        bag[k] = v
      },
      removeItem: (k: string) => {
        delete bag[k]
      },
    }
    vi.stubGlobal('window', { localStorage })
    clearPosAutoPrintDedupeForTests()
  })

  afterEach(() => {
    clearPosAutoPrintDedupeForTests()
    vi.unstubAllGlobals()
  })

  it('allows first reservation per store+key', () => {
    expect(reservePosAutoPrintKey('MBK', 'order:1:hall:auto')).toBe(true)
    expect(reservePosAutoPrintKey('MBK', 'order:1:hall:auto')).toBe(false)
  })

  it('isolates keys by store code', () => {
    expect(reservePosAutoPrintKey('MBK', 'order:1:hall:auto')).toBe(true)
    expect(reservePosAutoPrintKey('OTHER', 'order:1:hall:auto')).toBe(true)
  })

  it('blocks synchronous double reservation (realtime + poll race)', () => {
    expect(reservePosAutoPrintKey('MBK', 'order:53:hall:auto')).toBe(true)
    expect(reservePosAutoPrintKey('MBK', 'order:53:hall:auto')).toBe(false)
  })

  it('allows different keys for same order', () => {
    expect(reservePosAutoPrintKey('MBK', 'order:1:hall:auto')).toBe(true)
    expect(reservePosAutoPrintKey('MBK', 'order:1:kitchen')).toBe(true)
    expect(reservePosAutoPrintKey('MBK', 'order:1:hall:add:2')).toBe(true)
  })

  it('dedupes payment receipt auto print', () => {
    const key = posPaymentAutoPrintDedupeKey(3190)
    expect(key).toBe('order:3190:payment:auto')
    expect(reservePosAutoPrintKey('CM Silom', key)).toBe(true)
    expect(reservePosAutoPrintKey('CM Silom', key)).toBe(false)
  })

  it('allows split payment instance keys separately', () => {
    expect(
      reservePosAutoPrintKey('CM Silom', posPaymentAutoPrintDedupeKey(10, 'dutch:A:0:x'))
    ).toBe(true)
    expect(
      reservePosAutoPrintKey('CM Silom', posPaymentAutoPrintDedupeKey(10, 'dutch:A:1:y'))
    ).toBe(true)
  })

  it('dedupes alias keys as one reservation group', () => {
    expect(
      reservePosAutoPrintKeys('MBK', ['order:60:hall:auto', 'submit:hall:2026060106'])
    ).toBe(true)
    expect(reservePosAutoPrintKey('MBK', 'order:60:hall:auto')).toBe(false)
    expect(reservePosAutoPrintKey('MBK', 'submit:hall:2026060106')).toBe(false)
  })

  it('links a first-round QR kitchen hall bill with hall:auto so a later poll cannot print a second check', () => {
    const qrKey = 'order:20261218006:hall:qr-nokitchen:qr-6-a,qr-6-b'
    const first = expandPosHallAutoprintDedupeKeys(qrKey, {
      orderNo: '20261218006',
      linkFirstRoundHallAuto: true,
    })
    expect(first).toEqual(
      expect.arrayContaining([
        qrKey,
        'order:20261218006:hall:auto',
        'submit:hall:20261218006',
      ])
    )
    expect(reservePosAutoPrintKeys('CM Huamak', first)).toBe(true)
    expect(reservePosAutoPrintKey('CM Huamak', 'order:20261218006:hall:auto')).toBe(false)
    expect(
      reservePosAutoPrintKeys(
        'CM Huamak',
        expandPosHallAutoprintDedupeKeys('order:20261218006:hall:auto', { orderNo: '20261218006' })
      )
    ).toBe(false)
  })

  it('does not block a later QR round when the first bill was already printed', () => {
    const round1 = expandPosHallAutoprintDedupeKeys('order:9:hall:qr-nokitchen:qr-old', {
      orderNo: '20261218009',
      linkFirstRoundHallAuto: true,
    })
    expect(reservePosAutoPrintKeys('CM Huamak', round1)).toBe(true)
    const round2 = expandPosHallAutoprintDedupeKeys('order:9:hall:qr-nokitchen:qr-new', {
      orderNo: '20261218009',
      linkFirstRoundHallAuto: false,
    })
    expect(round2).toEqual(['order:9:hall:qr-nokitchen:qr-new'])
    expect(reservePosAutoPrintKeys('CM Huamak', round2)).toBe(true)
  })

  it('release allows kitchen retry after empty-slip abort', () => {
    expect(reservePosAutoPrintKey('MBK', 'k2:order:959:kitchen')).toBe(true)
    expect(reservePosAutoPrintKey('MBK', 'k2:order:959:kitchen')).toBe(false)
    releasePosAutoPrintKey('MBK', 'k2:order:959:kitchen')
    expect(reservePosAutoPrintKey('MBK', 'k2:order:959:kitchen')).toBe(true)
  })
})
