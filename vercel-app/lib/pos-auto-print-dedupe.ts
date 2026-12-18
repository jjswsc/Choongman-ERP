/**
 * 메인 POS 자동 인쇄(홀 주문서·주방전) dedupe — 탭·브라우저·기기 간 localStorage 공유.
 * seenOrderIdsRef 는 탭마다 따로라서, 카운터에 터미널 탭 2~3개 또는 메인 PC 여러 대면
 * 같은 주문이 2~3장 나갈 수 있음. 이 모듈로 한 매장·한 키당 TTL 안 1회만 허용.
 */

const STORAGE_KEY = 'cm_pos_autoprint_dedupe_v1'
const MAX_ENTRIES = 400
const DEFAULT_TTL_MS = 6 * 60 * 60 * 1000
const STALE_ENTRY_MS = 24 * 60 * 60 * 1000

/** Realtime·폴링이 같은 탭에서 동시에 reserve 하면 localStorage 만으로는 둘 다 통과할 수 있음 */
const memoryReservedAt = new Map<string, number>()

type DedupeMap = Record<string, number>

function readMap(): DedupeMap {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return {}
    const out: DedupeMap = {}
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const ts = Number(v)
      if (k && Number.isFinite(ts)) out[k] = ts
    }
    return out
  } catch {
    return {}
  }
}

function writeMap(map: DedupeMap): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    /* quota / private mode */
  }
}

function pruneMap(map: DedupeMap, now: number): DedupeMap {
  const next: DedupeMap = {}
  for (const [k, ts] of Object.entries(map)) {
    if (!Number.isFinite(ts) || now - ts > STALE_ENTRY_MS) continue
    next[k] = ts
  }
  const keys = Object.keys(next)
  if (keys.length <= MAX_ENTRIES) return next
  keys
    .sort((a, b) => (next[a] ?? 0) - (next[b] ?? 0))
    .slice(0, keys.length - MAX_ENTRIES)
    .forEach((k) => delete next[k])
  return next
}

function fullKey(storeCode: string, key: string): string {
  const store = String(storeCode ?? '').trim()
  const part = String(key ?? '').trim()
  if (!part) return ''
  return store ? `${store}::${part}` : part
}

/**
 * @returns true 이면 이번에 인쇄해도 됨(예약 성공). false 이면 최근에 같은 키로 이미 인쇄됨.
 */
function pruneMemory(now: number): void {
  for (const [k, ts] of memoryReservedAt.entries()) {
    if (!Number.isFinite(ts) || now - ts > STALE_ENTRY_MS) memoryReservedAt.delete(k)
  }
}

export function posHallAutoPrintDedupeKey(orderId: number, variant: 'auto' | `add:${string}` = 'auto'): string {
  const id = Math.floor(Number(orderId))
  if (!Number.isFinite(id) || id <= 0) return ''
  return variant === 'auto' ? `order:${id}:hall:auto` : `order:${id}:hall:${variant}`
}

/**
 * 홀 체크빌 자동인쇄 키를 한 예약 그룹으로 묶는다.
 * QR 테이블 1회차 체크빌은 주방 잡(`hall:qr-nokitchen:…`)과 신규주문 폴링(`hall:auto`)이
 * 서로 다른 키라 같은 브라우저에서도 두 장 나간다. 1회차(추가분 `isAddon` 없음)만 `hall:auto`와 묶고,
 * 2회차 이후는 줄 id 키가 달라 그대로 한 장씩 나간다.
 */
export function expandPosHallAutoprintDedupeKeys(
  key: string,
  opts?: { orderNo?: string; linkFirstRoundHallAuto?: boolean }
): string[] {
  const part = String(key ?? '').trim()
  if (!part) return []
  const keys = new Set<string>([part])
  const orderNo = String(opts?.orderNo ?? '').trim()
  if (/:hall:auto$/u.test(part) && orderNo) keys.add(`submit:hall:${orderNo}`)
  if (opts?.linkFirstRoundHallAuto) {
    const qr = part.match(/^order:(\d+):hall:qr-nokitchen:/u)
    if (qr) {
      keys.add(`order:${qr[1]}:hall:auto`)
      if (orderNo) keys.add(`submit:hall:${orderNo}`)
    }
  }
  return [...keys]
}

/** 결제 영수증 자동 인쇄 — Realtime UPDATE vs payment poll scan 중복 방지 */
export function posPaymentAutoPrintDedupeKey(
  orderId: number,
  printInstanceKey?: string | null
): string {
  const id = Math.floor(Number(orderId))
  if (!Number.isFinite(id) || id <= 0) return ''
  const inst = String(printInstanceKey ?? '').trim()
  return inst ? `order:${id}:payment:${inst}` : `order:${id}:payment:auto`
}

/** 결제 후 세금계산서 memo 추가·수정 시 결제 영수증 재인쇄 dedupe */
export function posTaxInvoicePaymentReprintDedupeKey(
  orderId: number,
  taxFingerprint: string
): string {
  const id = Math.floor(Number(orderId))
  const fp = String(taxFingerprint ?? '').trim()
  if (!Number.isFinite(id) || id <= 0 || !fp) return ''
  return `order:${id}:payment:tax:${fp}`
}

export function reservePosAutoPrintKey(
  storeCode: string,
  key: string,
  ttlMs: number = DEFAULT_TTL_MS
): boolean {
  return reservePosAutoPrintKeys(storeCode, [key], ttlMs)
}

/** 관련 키 묶음을 한 번에 예약(별칭 키 포함). 하나라도 최근 키면 모두 차단 */
export function reservePosAutoPrintKeys(
  storeCode: string,
  keys: string[],
  ttlMs: number = DEFAULT_TTL_MS
): boolean {
  const uniqueKeys = Array.from(
    new Set((Array.isArray(keys) ? keys : []).map((k) => String(k ?? '').trim()).filter(Boolean))
  )
  if (uniqueKeys.length === 0) return true
  const fullKeys = uniqueKeys.map((k) => fullKey(storeCode, k)).filter(Boolean)
  if (fullKeys.length === 0) return true
  const now = Date.now()
  const ttl = Math.max(1000, Number(ttlMs) || DEFAULT_TTL_MS)
  pruneMemory(now)
  for (const fk of fullKeys) {
    const memPrev = memoryReservedAt.get(fk)
    if (typeof memPrev === 'number' && now - memPrev < ttl) return false
  }
  const map = pruneMap(readMap(), now)
  for (const fk of fullKeys) {
    const prev = map[fk]
    if (typeof prev === 'number' && now - prev < ttl) return false
  }
  for (const fk of fullKeys) {
    memoryReservedAt.set(fk, now)
    map[fk] = now
  }
  writeMap(map)
  return true
}

/** reserve 없이 최근 인쇄 여부만 확인(Realtime 추가주문 오인 차단용) */
export function hasRecentPosAutoPrintKey(
  storeCode: string,
  key: string,
  ttlMs: number = DEFAULT_TTL_MS
): boolean {
  const part = String(key ?? '').trim()
  if (!part) return false
  const fk = fullKey(storeCode, part)
  if (!fk) return false
  const now = Date.now()
  const ttl = Math.max(1000, Number(ttlMs) || DEFAULT_TTL_MS)
  pruneMemory(now)
  const memPrev = memoryReservedAt.get(fk)
  if (typeof memPrev === 'number' && now - memPrev < ttl) return true
  const map = pruneMap(readMap(), now)
  const prev = map[fk]
  return typeof prev === 'number' && now - prev < ttl
}

/** 인쇄 실패·슬립 0건 등으로 예약만 하고 출력하지 못했을 때 재시도 허용 */
export function releasePosAutoPrintKeys(storeCode: string, keys: string[]): void {
  const uniqueKeys = Array.from(
    new Set((Array.isArray(keys) ? keys : []).map((k) => String(k ?? '').trim()).filter(Boolean))
  )
  if (uniqueKeys.length === 0) return
  const fullKeys = uniqueKeys.map((k) => fullKey(storeCode, k)).filter(Boolean)
  if (fullKeys.length === 0) return
  const now = Date.now()
  const map = pruneMap(readMap(), now)
  let changed = false
  for (const fk of fullKeys) {
    if (fk in map) {
      delete map[fk]
      changed = true
    }
    if (memoryReservedAt.delete(fk)) changed = true
  }
  if (changed) writeMap(map)
}

export function releasePosAutoPrintKey(storeCode: string, key: string): void {
  releasePosAutoPrintKeys(storeCode, [key])
}

/** 테스트·디버그용 */
export function clearPosAutoPrintDedupeForTests(): void {
  memoryReservedAt.clear()
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* ignore */
  }
}
