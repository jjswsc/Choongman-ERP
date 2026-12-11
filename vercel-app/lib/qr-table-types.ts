/** Shared types for QR table order + buffet (client + server). */

import { parseBangkokWallClockToMs } from '@/lib/bangkok-time'
import { isQrBuffetPackageKitchenSkipLine } from '@/lib/pos-qr-buffet-entry'

export type QrOrderMode = 'buffet' | 'a_la_carte' | 'both'
export type QrPaymentMode = 'prepay' | 'postpay' | 'guest_choice'
export type QrResolvedPaymentMode = 'prepay' | 'postpay'
export type QrSessionStatus = 'awaiting_entry' | 'active' | 'closed' | 'expired'
export type QrEntryPaymentChannel = 'qr' | 'pos'

export type QrOrderStoreSettings = {
  storeCode: string
  enabled: boolean
  mode: QrOrderMode
  entryPaymentMode: QrPaymentMode
  extrasPaymentMode: QrPaymentMode
  /**
   * 손님 폰 테이블 QR 결제(입장·별도·계산서 PromptPay).
   * false면 카운터 POS만 결제 — 주문/세션 오픈은 유지.
   */
  guestBillPayEnabled: boolean
  requireStaffOpen: boolean
  maxOpenMinutes: number
  allowReorderAfterPaid: boolean
  /** Guest-facing print card */
  printLogoUrl?: string
  printBrandColor?: string
  printAccentColor?: string
  printBrandLine?: string
  /** 손님 QR 카테고리 홈 — 대표메뉴 배너 이미지 URL (선택) */
  guestHomeHeroBannerUrl?: string
  /** 손님 QR 카테고리 홈 — 신메뉴 안내 칸 이미지 URL (선택) */
  guestHomeNewMenuBannerUrl?: string
  /** 대표메뉴 배너 클릭 시 보여줄 메뉴 id */
  guestHomeFeaturedMenuIds?: number[]
  /** 신메뉴 배너 클릭 시 보여줄 메뉴 id */
  guestHomeNewMenuIds?: number[]
  /** 대분류(category_main) → 손님 QR 홈 원형 이미지 URL */
  guestHomeCategoryImageUrls?: Record<string, string>
  /**
   * 이 매장 손님 QR에서만 숨길 메뉴 id (POS 직원 화면·다른 매장은 그대로).
   * undefined로 저장 요청하면 기존 값을 유지한다.
   */
  hiddenMenuIds?: number[]
}

export type QrBuffetTier = {
  id: number
  storeCode: string
  code: string
  nameTh: string
  nameEn: string
  nameKo: string
  pricePerPerson: number
  sortOrder: number
  active: boolean
  validFrom?: string | null
  validTo?: string | null
  includedMenuIds?: number[]
  /** Extra 탭 허용 메뉴. 비어 있으면 포함 메뉴를 뺀 전체 */
  extraMenuIds?: number[]
}

export type QrTableToken = {
  id: number
  storeCode: string
  tableName: string
  token: string
  active: boolean
  publicUrl?: string
}

export type QrTableSession = {
  id: number
  storeCode: string
  tableName: string
  tokenId: number | null
  status: QrSessionStatus
  guestCount: number
  tierId: number | null
  tierPriceSnapshot: number
  entryTotal: number
  entryPaymentModeResolved: QrResolvedPaymentMode
  extrasPaymentModeResolved: QrResolvedPaymentMode
  entryPaid: boolean
  entryPaidAt: string | null
  entryPaymentChannel: QrEntryPaymentChannel | null
  posOrderId: number | null
  openedBy: string
  staffCallAt?: string | null
  staffCallNote?: string | null
  createdAt: string
  updatedAt: string
}

export type QrCartLineInput = {
  menuId: number
  qty: number
  note?: string
  optionIds?: number[]
  /** 반반 — 맛 메뉴 id */
  menuId1?: number
  menuId2?: number
  /** 세트 선택 그룹에서 손님이 고른 구성. 고정 구성만인 세트는 생략 가능. */
  promoPicks?: Array<{ menuId: number; optionId?: number | null; quantity?: number }>
}

export const QR_TABLE_SESSION_COOKIE = 'cm_qr_table_session'
export const QR_TABLE_CREATED_BY_PREFIX = 'qr_table:'

export function isQrTableCreatedBy(createdBy: string | null | undefined): boolean {
  return String(createdBy || '').startsWith(QR_TABLE_CREATED_BY_PREFIX)
}

/** `qr_table:{sessionId}` → session id (없으면 null) */
export function parseQrTableSessionIdFromCreatedBy(
  createdBy: string | null | undefined
): number | null {
  if (!isQrTableCreatedBy(createdBy)) return null
  const id = Math.trunc(Number(String(createdBy).slice(QR_TABLE_CREATED_BY_PREFIX.length)))
  return id > 0 ? id : null
}

/** 손님 폰 QR로 넣은 줄(패키지 입장료·메뉴). POS 직원이 담은 줄은 해당 없음. */
export function isQrTableGuestOrderLine(it: { source?: unknown; id?: unknown } | null | undefined): boolean {
  if (!it) return false
  if (String(it.source ?? '').trim().toLowerCase() === 'qr_table') return true
  const id = String(it.id ?? '').trim().toLowerCase()
  return id.startsWith('qr-') || id.startsWith('buffet-entry-')
}

/**
 * 결제 금액이 있으면 주방 추가출력을 막는다(정산 UPDATE를 추가주문으로 오인 방지).
 * QR 테이블은 입장료 선결제 후에도 주방에 음식을 보내야 하므로 예외.
 */
export function shouldSkipDineInKitchenAddonBecausePayment(
  paymentSum: number,
  createdBy?: string | null
): boolean {
  if (!(Number(paymentSum) > 0)) return false
  return !isQrTableCreatedBy(createdBy)
}

export function orderLooksLikeQrTableGuestOrder(
  createdBy?: string | null,
  items?: Array<{ source?: unknown; id?: unknown }> | null
): boolean {
  if (isQrTableCreatedBy(createdBy)) return true
  if (!Array.isArray(items) || items.length === 0) return false
  return items.some(isQrTableGuestOrderLine)
}

/**
 * Realtime 홀 체크빌은 건너뛴다. QR 손님 전표는 pos_print_jobs 워커가 홀·주방을 찍는다.
 * (Realtime과 잡이 동시에 찍히면 홀이 두 장 나감.)
 * 델타가 비었거나 POS 직원이 담은 줄이 섞이면 false.
 */
export function shouldSkipHallAutoprintForQrGuestAddon(
  deltaLines: Array<{ source?: unknown; id?: unknown }> | null | undefined
): boolean {
  if (!Array.isArray(deltaLines) || deltaLines.length === 0) return false
  return deltaLines.every(isQrTableGuestOrderLine)
}

export function excludeQrTableGuestOrderLines<T extends { source?: unknown; id?: unknown }>(
  lines: T[] | null | undefined
): T[] {
  return (lines || []).filter((it) => !isQrTableGuestOrderLine(it))
}

type QrGuestHallLine = {
  id?: unknown
  source?: unknown
  kitchenPrinter?: number | null
  isBuffetEntry?: unknown
}

function isQrGuestHallCandidate<T extends QrGuestHallLine>(it: T): boolean {
  if (!isQrTableGuestOrderLine(it)) return false
  if (isQrBuffetPackageKitchenSkipLine(it)) return false
  return true
}

/**
 * QR 손님 줄 중 주방에 안 오른 줄(음료 kitchen_printer=0, 또는 라우트 0)만 홀(หน้าร้าน)로.
 * 뷔페 입장료·이미 주방 슬립에 들어간 줄은 제외.
 */
export function pickQrGuestNoKitchenLinesForHallPrint<T extends QrGuestHallLine>(
  allLines: T[],
  kitchenSlipItems: Array<{ id?: unknown }>
): T[] {
  const printedIds = new Set(
    (kitchenSlipItems || []).map((it) => String(it.id ?? '').trim()).filter(Boolean)
  )
  return (allLines || []).filter((it) => {
    if (!isQrGuestHallCandidate(it)) return false
    const id = String(it.id ?? '').trim()
    if (id && printedIds.has(id)) return false
    const kp = Number(it.kitchenPrinter)
    if (kp === 0) return true
    // 카탈로그 라우트 0 등으로 주방 슬립에 안 올랐는데 라인 kitchenPrinter 가 비어 있는 음료
    return !Number.isFinite(kp) || kp < 0
  })
}

/**
 * QR 손님 홀 전표.
 * - printAllGuestLines: POS 「주문/추가주문 시 영수증」과 같이 음식+음료 모두 หน้าร้าน
 * - 아니면 주방 미인쇄 줄만
 */
export function pickQrGuestLinesForHallAutoprint<T extends QrGuestHallLine>(
  allLines: T[],
  kitchenSlipItems: Array<{ id?: unknown }>,
  printAllGuestLines: boolean
): T[] {
  if (!printAllGuestLines) {
    return pickQrGuestNoKitchenLinesForHallPrint(allLines, kitchenSlipItems)
  }
  return (allLines || []).filter((it) => isQrGuestHallCandidate(it))
}

export type QrGuestCumulativeHallPrintItem = {
  id: string
  name: string
  price: number
  qty: number
  menuId?: string
  note?: string
  promoId?: string
  promoCode?: string
  promoItems?: Array<{
    menuId: string
    optionId: string | null
    optionCode?: string | null
    optionName?: string | null
    menuName?: string | null
    quantity: number
  }>
  /** 추가분이 있을 때만 신규 줄에 true — 홀 전표 `>` 표시 */
  isAddon?: true
  addedAt?: string
  source?: string
}

function qrHallPromoFieldsFromOrderLine(it: Record<string, unknown>): Pick<
  QrGuestCumulativeHallPrintItem,
  'promoId' | 'promoCode' | 'promoItems'
> {
  const promoId = String(it.promoId ?? it.promo_id ?? '').trim()
  const promoCode = String(it.promoCode ?? it.promo_code ?? '').trim()
  const raw = it.promoItems ?? it.promo_items
  const promoItems = Array.isArray(raw)
    ? raw.flatMap((row) => {
        if (!row || typeof row !== 'object') return []
        const rec = row as Record<string, unknown>
        const menuId = String(rec.menuId ?? rec.menu_id ?? '').trim()
        if (!menuId) return []
        const optionIdRaw = rec.optionId ?? rec.option_id
        const optionId =
          optionIdRaw != null && String(optionIdRaw).trim() ? String(optionIdRaw).trim() : null
        const optionCode = String(rec.optionCode ?? rec.option_code ?? '').trim()
        const optionName = String(rec.optionName ?? rec.option_name ?? '').trim()
        const menuName = String(rec.menuName ?? rec.menu_name ?? '').trim()
        return [
          {
            menuId,
            optionId,
            ...(optionCode ? { optionCode } : {}),
            ...(optionName ? { optionName } : {}),
            ...(menuName ? { menuName } : {}),
            quantity: Math.max(1, Number(rec.quantity ?? rec.qty ?? 1) || 1),
          },
        ]
      })
    : []
  return {
    ...(promoId ? { promoId } : {}),
    ...(promoCode ? { promoCode } : {}),
    ...(promoItems.length > 0 ? { promoItems } : {}),
  }
}

/**
 * QR 홀 전표용: 같은 주문의 줄 전체(뷔페 입장료 + QR 손님 + 직원 POS 추가분) + 이번 제출분만 isAddon.
 * 어느 줄이든 빼면 전표 합계가 실제 청구액(영수증 Reprint)과 달라진다.
 * 입장료만 앞에 있는 첫 음식 전표는 isAddon 없음.
 */
export function buildQrGuestCumulativeHallPrintItems(
  params: {
    allOrderItems: Array<Record<string, unknown>>
    newLineIds: Iterable<string>
  }
): {
  items: QrGuestCumulativeHallPrintItem[]
  newLineIdsKey: string
  subtotal: number
} {
  const newIds = new Set(
    [...params.newLineIds].map((id) => String(id ?? '').trim()).filter(Boolean)
  )
  const newLineIdsKey = [...newIds].sort().join(',')
  const candidates = params.allOrderItems || []
  const hasPrevious = candidates.some((it) => {
    if (isQrBuffetPackageKitchenSkipLine(it)) return false
    const id = String(it.id ?? '').trim()
    return Boolean(id) && !newIds.has(id)
  })
  const items: QrGuestCumulativeHallPrintItem[] = []
  for (const it of candidates) {
    const id = String(it.id ?? '').trim()
    if (!id) continue
    const qty = Math.max(1, Number(it.qty ?? it.quantity ?? 1) || 1)
    const price = Number(it.price ?? 0) || 0
    const menuId = String(it.menuId ?? '').trim()
    const note = String(it.note ?? '').trim()
    const addedAt = String(it.addedAt ?? it.added_at ?? '').trim()
    const source = String(it.source ?? '').trim()
    items.push({
      id,
      name: String(it.name ?? ''),
      price,
      qty,
      ...(menuId ? { menuId } : {}),
      ...(note ? { note } : {}),
      ...(addedAt ? { addedAt } : {}),
      ...(source ? { source } : {}),
      ...qrHallPromoFieldsFromOrderLine(it),
      ...(hasPrevious && newIds.has(id) ? { isAddon: true as const } : {}),
    })
  }
  const subtotal = items.reduce((sum, it) => sum + Number(it.price || 0) * Number(it.qty || 0), 0)
  return { items, newLineIdsKey, subtotal }
}

/**
 * 홀 직원 줄과 QR 손님이 한 UPDATE에 섞이면, 홀·Realtime 주방은 직원 줄만 찍는다.
 * QR 줄은 pos_print_jobs 가 주방을 담당한다.
 */
export function planQrGuestAddonAutoprint<
  H extends { source?: unknown; id?: unknown },
  K extends { source?: unknown; id?: unknown },
>(params: {
  hallAddonLines: H[]
  kitchenCartLines: K[]
}): {
  hallStaffLines: H[]
  kitchenStaffLines: K[]
  printHall: boolean
  skipRealtimeKitchen: boolean
} {
  const hallStaffLines = excludeQrTableGuestOrderLines(params.hallAddonLines)
  const kitchenStaffLines = excludeQrTableGuestOrderLines(params.kitchenCartLines)
  const hallFromKitchenFallback =
    params.hallAddonLines.length === 0 && kitchenStaffLines.length > 0
  return {
    hallStaffLines,
    kitchenStaffLines,
    printHall: hallStaffLines.length > 0 || hallFromKitchenFallback,
    skipRealtimeKitchen: kitchenStaffLines.length === 0,
  }
}

/** 세션 오픈 때 만든 pos_orders INSERT — 홀 체크빌·주방을 찍지 않음(음식은 이후 submit 잡) */
export function shouldSkipQrTableSessionOpenAutoprint(params: {
  createdBy?: string | null
  memo?: string | null
  items?: Array<{ source?: unknown; id?: unknown; isBuffetEntry?: unknown }> | null
}): boolean {
  if (isQrTableCreatedBy(params.createdBy)) return true
  const memo = String(params.memo || '')
  /** Legacy `[QR테이블]` kept so older open orders still skip session-open autoprint */
  const memoLooksQr = /\[QR테이블\]|\[QR Table\]/i.test(memo)
  const items = Array.isArray(params.items) ? params.items : []
  if (memoLooksQr && (items.length === 0 || items.every((it) => isQrTableGuestOrderLine(it)))) {
    return true
  }
  return false
}

/**
 * QR만 열고 아무것도 담지 않은 홀 주문(줄 0개·결제 0). 테이블 이동 대상에서는 빈 테이블로 본다.
 * 뷔페 입장료 줄이 있으면 손님이 앉은 것이므로 해당 없음.
 */
export function isEmptyQrTableShellOrder(params: {
  createdBy?: string | null
  memo?: string | null
  status?: string | null
  items?: Array<{ cancelledAt?: unknown; cancelled_at?: unknown }> | null
  paymentsSum: number
}): boolean {
  const st = String(params.status || '').trim().toLowerCase()
  if (st === 'paid' || st === 'completed' || st === 'cancelled' || st === 'refunded') return false
  if (Number(params.paymentsSum) > 0.005) return false
  const items = Array.isArray(params.items) ? params.items : []
  const liveLines = items.filter((it) => !String(it?.cancelledAt ?? it?.cancelled_at ?? '').trim())
  if (liveLines.length > 0) return false
  return (
    isQrTableCreatedBy(params.createdBy) || /\[QR테이블\]|\[QR Table\]/i.test(String(params.memo || ''))
  )
}

/**
 * QR 손님 추가는 pos_print_jobs 가 주방을 찍는다.
 * Realtime이 메뉴 내용 키로 찍으면, 같은 메뉴를 2대가 동시에 낼 때 한 장만 나간다.
 */
export function shouldSkipRealtimeKitchenAutoprintForQrGuestAddon(
  deltaLines: Array<{ source?: unknown; id?: unknown }> | null | undefined
): boolean {
  return shouldSkipHallAutoprintForQrGuestAddon(deltaLines)
}

type QrExtraPrepayLine = {
  source?: unknown
  buffetIncluded?: unknown
  qrPrepaid?: unknown
  isBuffetEntry?: unknown
}

/** Extra 선결제 확정 시 방금 unpaid→prepaid로 바뀐 줄만 반환(과거 prepaid 재인쇄 금지) */
export function markNewlyPrepaidQrExtraLines<T extends QrExtraPrepayLine>(items: T[]): T[] {
  const newly: T[] = []
  for (const it of items) {
    if (it.source === 'qr_table' && it.buffetIncluded !== true && it.qrPrepaid !== true && !it.isBuffetEntry) {
      it.qrPrepaid = true
      newly.push(it)
    }
  }
  return newly
}

/** QR 손님 추가주문은 홀 전표·UI 깜빡임을 기다리지 않고 주방을 바로 보냄 */
export function resolveDineInAddonKitchenDelayMs(opts: {
  printHallAddon: boolean
  skipQrGuestHall: boolean
  afterReceiptToKitchenMs: number
  kitchenOnlyDelayMs: number
}): number {
  if (opts.printHallAddon) return Math.max(0, opts.afterReceiptToKitchenMs)
  if (opts.skipQrGuestHall) return 0
  return Math.max(0, opts.kitchenOnlyDelayMs)
}

/**
 * Realtime UPDATE 는 old.items_json 이 비는 경우가 많다.
 * 이전 스냅샷이 없을 때, 방금 들어온 QR 손님 줄만 델타로 본다.
 */
export const QR_GUEST_ADDON_AUTOPRINT_WINDOW_MS = 90_000

/** `qr-{session}-{menuId}-{epochMs}-{rand}` — menuId는 숫자만이 아닐 수 있음 */
const QR_LINE_ID_MS_RE = /^qr-.+-(\d{12,13})-[a-z0-9]+$/i

function qrGuestLineAddedAtMs(it: { id?: unknown; addedAt?: unknown }): number | null {
  const fromField = parseBangkokWallClockToMs(String(it.addedAt ?? '').trim())
  if (fromField != null) return fromField
  const id = String(it.id ?? '').trim()
  const m = id.match(QR_LINE_ID_MS_RE)
  if (!m) return null
  const n = Number(m[1])
  return Number.isFinite(n) && n > 1e12 ? n : null
}

export function isRecentQrGuestAddonLine(
  it: { source?: unknown; id?: unknown; addedAt?: unknown } | null | undefined,
  nowMs: number = Date.now(),
  windowMs: number = QR_GUEST_ADDON_AUTOPRINT_WINDOW_MS
): boolean {
  if (!it || !isQrTableGuestOrderLine(it)) return false
  const addedMs = qrGuestLineAddedAtMs(it)
  if (addedMs == null) return false
  const age = nowMs - addedMs
  if (age > windowMs) return false
  /** POS 시계가 서버보다 조금 느리면 addedAt이 미래로 보임 */
  if (age < -5_000) return false
  return true
}

export function inferPrevQtySnapshotExcludingRecentQrGuestLines<
  T extends { id?: string; name?: string; qty?: number; source?: unknown; addedAt?: unknown },
>(opts: {
  items: T[]
  newQtyById: Map<string, number>
  resolveKey: (item: T) => string
  nowMs?: number
  windowMs?: number
}): Map<string, number> | null {
  const recentKeys = new Set<string>()
  for (const it of opts.items) {
    if (!isRecentQrGuestAddonLine(it, opts.nowMs, opts.windowMs)) continue
    const key = String(opts.resolveKey(it) || '').trim()
    if (key) recentKeys.add(key)
  }
  if (recentKeys.size === 0) return null
  const prev = new Map(opts.newQtyById)
  for (const key of recentKeys) prev.delete(key)
  return prev
}

export function buffetTierDisplayName(
  tier: Pick<QrBuffetTier, 'nameTh' | 'nameEn' | 'nameKo' | 'code'>,
  lang?: string
): string {
  const l = String(lang || '').toLowerCase()
  if (l.startsWith('ko') && tier.nameKo) return tier.nameKo
  if (l.startsWith('th') && tier.nameTh) return tier.nameTh
  if (l && tier.nameEn) return tier.nameEn
  if (tier.nameTh) return tier.nameTh
  if (tier.nameEn) return tier.nameEn
  if (tier.nameKo) return tier.nameKo
  return tier.code
}

export function defaultQrOrderStoreSettings(storeCode: string): QrOrderStoreSettings {
  return {
    storeCode: String(storeCode || '').trim(),
    enabled: false,
    mode: 'buffet',
    entryPaymentMode: 'postpay',
    extrasPaymentMode: 'postpay',
    guestBillPayEnabled: true,
    requireStaffOpen: true,
    maxOpenMinutes: 720,
    allowReorderAfterPaid: false,
    printLogoUrl: '',
    printBrandColor: '#b45309',
    printAccentColor: '#faf7f2',
    printBrandLine: '',
    guestHomeHeroBannerUrl: '',
    guestHomeNewMenuBannerUrl: '',
    guestHomeFeaturedMenuIds: [],
    guestHomeNewMenuIds: [],
    guestHomeCategoryImageUrls: {},
    hiddenMenuIds: [],
  }
}

/** 대분류명 → 이미지 URL 맵 정규화 */
export function normalizeQrGuestHomeCategoryImageUrls(raw: unknown): Record<string, string> {
  let obj: unknown = raw
  if (typeof raw === 'string' && raw.trim()) {
    try {
      obj = JSON.parse(raw) as unknown
    } catch {
      return {}
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {}
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const key = String(k || '').trim()
    const url = String(v ?? '').trim()
    if (!key || !url) continue
    out[key] = url
  }
  return out
}

export function normalizeQrHiddenMenuIds(raw: unknown): number[] {
  let list: unknown[] = []
  if (Array.isArray(raw)) list = raw
  else if (typeof raw === 'string' && raw.trim()) {
    const s = raw.trim()
    if (s.startsWith('[')) {
      try {
        const parsed = JSON.parse(s) as unknown
        if (Array.isArray(parsed)) list = parsed
      } catch {
        list = []
      }
    } else {
      list = s.replace(/^\{|\}$/g, '').split(',')
    }
  }
  const out: number[] = []
  for (const x of list) {
    const n = Math.floor(Number(x))
    if (Number.isFinite(n) && n > 0 && !out.includes(n)) out.push(n)
  }
  return out.sort((a, b) => a - b)
}

/** 전체 매장 일괄 적용 — hide는 추가, show는 제거(show 우선), 그 매장에만 있던 숨김은 유지 */
export function mergeQrHiddenMenuIds(current: unknown, hide: unknown, show: unknown): number[] {
  const showSet = new Set(normalizeQrHiddenMenuIds(show))
  const merged = [...normalizeQrHiddenMenuIds(current), ...normalizeQrHiddenMenuIds(hide)]
  return normalizeQrHiddenMenuIds(merged.filter((id) => !showSet.has(id)))
}
