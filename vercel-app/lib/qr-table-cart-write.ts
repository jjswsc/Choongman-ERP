/**
 * QR 카트 → pos_orders CAS 쓰기용 순수 헬퍼.
 * 서버 submitQrCart 와 단위 테스트가 같은 규칙을 공유한다.
 */

/** attempt 0에서 fold/초기 select 결과를 재사용할지 — 충돌 재시도 때는 반드시 재조회 */
export function resolveQrCartCasBaseRow<T extends { id?: number | null }>(opts: {
  attempt: number
  billOrderId: number
  cachedOrder: T | null | undefined
}): T | null {
  const cachedId = Math.trunc(Number(opts.cachedOrder?.id || 0))
  if (opts.attempt === 0 && cachedId > 0 && cachedId === opts.billOrderId) {
    return opts.cachedOrder ?? null
  }
  return null
}

/** 재시도·더블탭으로 같은 line id가 이미 있으면 추가 쓰지 않음 */
export function qrCartItemsAlreadyContainLines(
  items: Array<Record<string, unknown>>,
  newLines: Array<Record<string, unknown>>
): boolean {
  return newLines.every((nl) => {
    const id = String(nl.id || '').trim()
    if (!id) return false
    return items.some((row) => String(row.id || '').trim() === id)
  })
}

/** 같은 테이블 동시 제출 — 내 줄 id만 덮어쓰고 상대 폰 줄을 유지 */
export function mergeQrCartItemsForCasWrite(
  latest: Array<Record<string, unknown>>,
  newLines: Array<Record<string, unknown>>
): Array<Record<string, unknown>> {
  const myLineIds = new Set(newLines.map((line) => String(line.id || '').trim()).filter(Boolean))
  return [...latest.filter((item) => !myLineIds.has(String(item.id || '').trim())), ...newLines]
}
