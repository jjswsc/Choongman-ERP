/** 매장×월×홀·포장·배달앱 매출 — 매출 관리 「매장별 월별 채널·배달앱」 */

export type PosSalesStoreMonthChannelRow = {
  month: string
  storeName: string
  dineIn: number
  takeout: number
  delivery: number
  total: number
  platforms: { code: string; sales: number }[]
}

export type PosSalesMonthSpan = {
  month: string
  startStr: string
  endStr: string
}

const YMD = /^\d{4}-\d{2}-\d{2}$/
const YM = /^\d{4}-\d{2}$/

export function lastYmdOfMonth(ym: string): string {
  const y = Number(ym.slice(0, 4))
  const m = Number(ym.slice(5, 7))
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${ym}-${String(last).padStart(2, '0')}`
}

/** 조회 구간을 영업일 월 단위로 나눈다. 첫·끝 달은 지정 시작·종료일로 자른다. */
export function listPosSalesMonthSpans(startStr: string, endStr: string): PosSalesMonthSpan[] {
  const start = startStr.trim().slice(0, 10)
  const end = endStr.trim().slice(0, 10)
  if (!YMD.test(start) || !YMD.test(end)) return []
  const lo = start <= end ? start : end
  const hi = start <= end ? end : start
  const out: PosSalesMonthSpan[] = []
  let ym = lo.slice(0, 7)
  const endYm = hi.slice(0, 7)
  for (let guard = 0; guard < 240 && ym <= endYm; guard++) {
    const monthStart = `${ym}-01`
    const monthEnd = lastYmdOfMonth(ym)
    out.push({
      month: ym,
      startStr: monthStart < lo ? lo : monthStart,
      endStr: monthEnd > hi ? hi : monthEnd,
    })
    const y = Number(ym.slice(0, 4))
    const m = Number(ym.slice(5, 7))
    ym = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  }
  return out
}

export function encodeStoreMonthBucketKey(month: string, storeName: string): string {
  return `${month}\t${storeName}`
}

export function decodeStoreMonthBucketKey(
  raw: string
): { month: string; storeName: string } | null {
  const s = String(raw ?? '')
  const tab = s.indexOf('\t')
  if (tab <= 0) return null
  const month = s.slice(0, tab).trim()
  const storeName = s.slice(tab + 1).trim()
  if (!YM.test(month) || !storeName) return null
  return { month, storeName }
}

export function collectStoreMonthPlatformCodes(rows: PosSalesStoreMonthChannelRow[]): string[] {
  const totals = new Map<string, number>()
  for (const row of rows) {
    for (const p of row.platforms) {
      totals.set(p.code, (totals.get(p.code) || 0) + p.sales)
    }
  }
  return Array.from(totals.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([code]) => code)
}

export function mergeStoreMonthChannelParts(parts: {
  month: string
  channel: { storeName: string; dineIn: number; takeout: number; delivery: number }[]
  platforms: { storeName: string; platforms: { code: string; sales: number }[]; deliveryTotal: number }[]
}[]): PosSalesStoreMonthChannelRow[] {
  const map = new Map<string, PosSalesStoreMonthChannelRow>()
  const ensure = (month: string, storeName: string) => {
    const key = encodeStoreMonthBucketKey(month, storeName)
    let row = map.get(key)
    if (!row) {
      row = {
        month,
        storeName,
        dineIn: 0,
        takeout: 0,
        delivery: 0,
        total: 0,
        platforms: [],
      }
      map.set(key, row)
    }
    return row
  }

  for (const part of parts) {
    for (const ch of part.channel) {
      const row = ensure(part.month, ch.storeName)
      row.dineIn += Number(ch.dineIn) || 0
      row.takeout += Number(ch.takeout) || 0
      row.delivery += Number(ch.delivery) || 0
    }
    for (const plat of part.platforms) {
      const row = ensure(part.month, plat.storeName)
      const byCode = new Map(row.platforms.map((p) => [p.code, p.sales]))
      for (const p of plat.platforms) {
        byCode.set(p.code, (byCode.get(p.code) || 0) + (Number(p.sales) || 0))
      }
      row.platforms = Array.from(byCode.entries())
        .map(([code, sales]) => ({ code, sales }))
        .sort((a, b) => b.sales - a.sales)
      if (!(row.delivery > 0) && plat.deliveryTotal > 0) {
        row.delivery = plat.deliveryTotal
      }
    }
  }

  return Array.from(map.values())
    .map((row) => ({
      ...row,
      total: row.dineIn + row.takeout + row.delivery,
    }))
    .filter((row) => row.total > 0 || row.platforms.some((p) => p.sales > 0))
    .sort((a, b) => {
      const store = a.storeName.localeCompare(b.storeName, undefined, { sensitivity: 'base' })
      if (store !== 0) return store
      return a.month.localeCompare(b.month)
    })
}
