/**
 * POS 결산·일마감 주문 집계 창.
 * 현금·매출 일치는 오픈(판매) 영업일(created_at) — 회계 세금계산서일·현장(Fang) 요청.
 * paid_at 은 영수증·입금 확인용 표시에만 쓴다.
 *
 * 조회는 반드시 AllPages(+안정 order). 단일 limit는 PostgREST max-rows에 조용히 잘려
 * 저녁 마감 현금만 일부 주문(예: QR 현금 1건)이 빠졌다가 다음날 다시 잡히는 사고가 난다.
 */

import { supabaseSelectFilterAllPagesStrippingUnknownColumns } from '@/lib/supabase-pgrst204-retry'

export function buildPosSettlementOrdersDateFilters(
  startISO: string,
  endISOExclusive: string,
  storeCode: string
): { paidAtFilter: string; nullPaidCreatedFallbackFilter: string } {
  const store = `store_code=ilike.${encodeURIComponent(storeCode)}`
  /** 프로퍼티명 paidAtFilter 는 호출부 호환 — 실제 필터는 created_at */
  const createdAtFilter =
    `created_at=gte.${encodeURIComponent(startISO)}&created_at=lt.${encodeURIComponent(endISOExclusive)}&${store}`
  /** 두 번째 조회는 비움(동일 창 중복 방지). id=eq.-1 은 매칭 없음 */
  const emptySecondary = `id=eq.-1&${store}`
  return { paidAtFilter: createdAtFilter, nullPaidCreatedFallbackFilter: emptySecondary }
}

/** 2차 폴백이 의도적으로 비어 있는지(현재는 항상 id=eq.-1) */
export function isEmptySettlementSecondaryFilter(filter: string): boolean {
  return /(?:^|&)id=eq\.-1(?:&|$)/.test(String(filter || ''))
}

/** id 기준 병합. select에 id가 없으면 단순 연결(중복 가능). */
export function mergeSettlementOrderRowsById<T extends { id?: number | string | null }>(
  primary: T[] | null | undefined,
  fallback: T[] | null | undefined
): T[] {
  const primaryRows = primary || []
  const fallbackRows = fallback || []
  const out = new Map<string, T>()
  let anyId = false
  for (const row of primaryRows) {
    const id = row.id
    if (id == null || id === '') continue
    anyId = true
    out.set(String(id), row)
  }
  for (const row of fallbackRows) {
    const id = row.id
    if (id == null || id === '') continue
    anyId = true
    if (!out.has(String(id))) out.set(String(id), row)
  }
  if (!anyId) return [...primaryRows, ...fallbackRows]
  return [...out.values()]
}

/**
 * 결산·마감 현금/합계용 주문 행 — Range 페이지로 전량 수집(order=id.asc).
 * Seacon 2026-11-29: 단일 limit 조회가 잘리며 QR 현금 358이 저녁 마감에서만 누락된 사례 방지.
 */
export async function fetchMergedPosSettlementOrders<T extends { id?: number | string | null }>(params: {
  paidAtFilter: string
  nullPaidCreatedFallbackFilter: string
  select: string
  logLabel: string
  maxRows?: number
}): Promise<T[]> {
  const select = String(params.select || '').trim()
  if (!select) return []
  const maxRows = params.maxRows ?? 100_000
  const primary = (await supabaseSelectFilterAllPagesStrippingUnknownColumns(
    'pos_orders',
    params.paidAtFilter,
    { select, order: 'id.asc', maxRows },
    `${params.logLabel}Primary`
  )) as T[]

  if (isEmptySettlementSecondaryFilter(params.nullPaidCreatedFallbackFilter)) {
    return mergeSettlementOrderRowsById(primary, [])
  }

  const secondary = (await supabaseSelectFilterAllPagesStrippingUnknownColumns(
    'pos_orders',
    params.nullPaidCreatedFallbackFilter,
    { select, order: 'id.asc', maxRows },
    `${params.logLabel}Secondary`
  )) as T[]
  return mergeSettlementOrderRowsById(primary, secondary)
}
