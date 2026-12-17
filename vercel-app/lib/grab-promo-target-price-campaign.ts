import { bangkokDateStrISO } from '@/lib/bangkok-date'
import {
  getBangkokEndOfDayUtcIso,
  getBangkokLocalTimeUtcIso,
  getBangkokStartOfDayUtcIso,
  parseBangkokHhmm,
} from '@/lib/bangkok-time'
import { getBangkokRequestDtIso } from '@/lib/bangkok-time'
import { GRAB_DELIVERY_ON_APP_PRICING_KEYS } from '@/lib/grab-menu-advanced-pricing'
import { buildGrabMenuItemId } from '@/lib/grab-menu-item-id'
import { grabJsonRequest } from '@/lib/grab-openapi'
import { buildGrabMenuFromPos, listGrabMenuItemPrices } from '@/lib/grab-menu-from-pos'
import { grabUpdateMenuRecord } from '@/lib/grab-partner-api'
import { supabaseSelectFilter } from '@/lib/supabase-server'
import {
  calcPromoRegularPriceForGrabCut,
  isPromoEligibleForGrabDeliveryApp,
  promoItemsToPricingLines,
  resolvePromoCutPrice,
} from '@/lib/pos-promo-cut-price'
import { isPromoVisibleInContext } from '@/lib/pos-promo-visibility'
import type { PromoOptionLike } from '@/lib/promo-economics'
import { supabaseSelectAllPages, supabaseSelectFilterAllPages } from '@/lib/supabase-server'

const CAMPAIGN_NAME_PREFIX = 'CM-POS-PROMO-'
/** Grab 샘플 수준 quotas (999999 등은 INVALID_QUOTAS → 5xx로 보고되는 사례 있음) */
const GRAB_CAMPAIGN_QUOTAS = { totalCount: 9999, totalCountPerUser: 99 } as const
/** Grab Create Campaign: 최소 지속 2시간 */
const GRAB_CAMPAIGN_MIN_DURATION_MS = 2 * 60 * 60_000
/** Grab Create Campaign: 운영 안전 상한(보수적 59일; "too long" 회피) */
const GRAB_CAMPAIGN_SAFE_MAX_DURATION_MS = 59 * 24 * 60 * 60_000
/** Grab Create Campaign: startTime은 “지금+리드타임” 이후. immediate도 최소 65분(Grab 거절 방지) */
const GRAB_CAMPAIGN_DEFAULT_START_LEAD_MS = 65 * 60_000
const GRAB_CAMPAIGN_IMMEDIATE_START_LEAD_MS = 65 * 60_000
const GRAB_CAMPAIGN_MIN_ALLOWED_START_LEAD_MS = 5 * 60_000
const GRAB_CAMPAIGN_MAX_ALLOWED_START_LEAD_MS = 120 * 60_000

/** Vercel `GRAB_CAMPAIGN_START_LEAD_MINUTES`. 기본 65분(Grab 최소). */
export function getGrabCampaignStartLeadMs(
  overrideMinutes?: number,
  options?: { immediatePromoDisplay?: boolean }
): number {
  const envRaw = Number(process.env.GRAB_CAMPAIGN_START_LEAD_MINUTES ?? '')
  const defaultMinutes =
    options?.immediatePromoDisplay !== false
      ? GRAB_CAMPAIGN_IMMEDIATE_START_LEAD_MS / 60_000
      : GRAB_CAMPAIGN_DEFAULT_START_LEAD_MS / 60_000
  const raw =
    overrideMinutes != null && Number.isFinite(overrideMinutes)
      ? overrideMinutes
      : Number.isFinite(envRaw) && envRaw > 0
        ? envRaw
        : defaultMinutes
  const minutes = Number.isFinite(raw) && raw > 0 ? raw : defaultMinutes
  const clamped = Math.min(
    GRAB_CAMPAIGN_MAX_ALLOWED_START_LEAD_MS / 60_000,
    Math.max(GRAB_CAMPAIGN_MIN_ALLOWED_START_LEAD_MS / 60_000, minutes)
  )
  return Math.round(clamped * 60_000)
}

/** 캠페인 conditions.startTime / endTime (방콕 valid_from·valid_to 반영) */
/** Grab 즉시 표시: ERP 시작일이 내일이어도 캠페인·미리보기는 오늘부터 */
export function clampPromoValidFromYmdToToday(
  ymd: string | null | undefined,
  todayYmd?: string
): string {
  const today = String(todayYmd ?? '').trim() || bangkokDateStrISO()
  const from = String(ymd ?? '').trim() || today
  return from > today ? today : from
}

function bangkokYmdFromMs(ms: number): string {
  return new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
}

export function resolveGrabCampaignScheduleMs(params: {
  validFrom?: string | null
  validTo?: string | null
  /** Grab 캠페인 시작 시각(방콕 HH:mm). null이면 valid_from 당일 00:00 */
  grabCampaignStartTimeBkk?: string | null
  /** Grab 캠페인 종료 시각(방콕 HH:mm). null이면 valid_to 당일 23:59:59 */
  grabCampaignEndTimeBkk?: string | null
  /** 분 단위 리드타임(미지정 시 env·기본 65) */
  startLeadMinutes?: number
  nowMs?: number
  /** true면 valid_from을 오늘(방콕) 이후로 당김 */
  clampValidFromToToday?: boolean
}): { startMs: number; endMs: number; fromYmd: string; toYmd: string } {
  const nowMs = params.nowMs ?? Date.now()
  const today =
    params.nowMs != null ? bangkokYmdFromMs(nowMs) : bangkokDateStrISO()
  const rawFrom = String(params.validFrom ?? '').trim() || today
  const fromYmd = params.clampValidFromToToday
    ? clampPromoValidFromYmdToToday(rawFrom, today)
    : rawFrom
  const toYmd = String(params.validTo ?? '').trim() || '2099-12-31'
  const startTimeBkk = parseBangkokHhmm(params.grabCampaignStartTimeBkk)
  const endTimeBkk = parseBangkokHhmm(params.grabCampaignEndTimeBkk)
  const scheduledStartIso = startTimeBkk
    ? getBangkokLocalTimeUtcIso(fromYmd, startTimeBkk)
    : getBangkokStartOfDayUtcIso(fromYmd)
  const scheduledEndIso = endTimeBkk
    ? getBangkokLocalTimeUtcIso(toYmd, endTimeBkk)
    : getBangkokEndOfDayUtcIso(toYmd)
  const minStartMs = nowMs + getGrabCampaignStartLeadMs(params.startLeadMinutes, {
    immediatePromoDisplay: params.clampValidFromToToday,
  })
  const startMs = Math.max(new Date(scheduledStartIso).getTime(), minStartMs)
  const promoEndMs = new Date(scheduledEndIso).getTime()

  const addUtcCalendarMonths = (baseMs: number, months: number): number => {
    const d = new Date(baseMs)
    const day = d.getUTCDate()
    const hh = d.getUTCHours()
    const mm = d.getUTCMinutes()
    const ss = d.getUTCSeconds()
    const ms = d.getUTCMilliseconds()
    const shifted = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1, hh, mm, ss, ms))
    const lastDay = new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, 0)).getUTCDate()
    shifted.setUTCDate(Math.min(day, lastDay))
    return shifted.getTime()
  }

  const grabMaxEndMs = Math.min(
    addUtcCalendarMonths(startMs, 2),
    startMs + GRAB_CAMPAIGN_SAFE_MAX_DURATION_MS
  )
  const endMs = Math.max(
    Math.min(promoEndMs, grabMaxEndMs),
    startMs + GRAB_CAMPAIGN_MIN_DURATION_MS
  )
  return { startMs, endMs, fromYmd, toYmd }
}
const ALL_DAY_WORKING_HOUR = {
  sun: { periods: [{ startTime: '00:00', endTime: '23:59' }] },
  mon: { periods: [{ startTime: '00:00', endTime: '23:59' }] },
  tue: { periods: [{ startTime: '00:00', endTime: '23:59' }] },
  wed: { periods: [{ startTime: '00:00', endTime: '23:59' }] },
  thu: { periods: [{ startTime: '00:00', endTime: '23:59' }] },
  fri: { periods: [{ startTime: '00:00', endTime: '23:59' }] },
  sat: { periods: [{ startTime: '00:00', endTime: '23:59' }] },
}

type PromoRow = {
  id?: number
  code?: string
  name?: string
  price?: number
  price_delivery?: number | null
  is_active?: boolean
  channel_delivery?: boolean
  delivery_app_codes?: string[] | null
  valid_from?: string | null
  valid_to?: string | null
  grab_campaign_start_time_bkk?: string | null
  grab_campaign_end_time_bkk?: string | null
}

/**
 * 컷프라이스 정가 합산용 구성 행.
 * `choice_group` / `choice_pick_count` 를 빼면 선택 후보를 전부 더해
 * 배달 정가(예: Party Set 853)가 수천 바트로 부풀어 Grab 캠페인 할인이 거절된다.
 */
export const GRAB_PROMO_CUT_PRICE_ITEM_SELECT =
  'promo_id,menu_id,option_id,quantity,choice_group,choice_pick_count'

type PromoItemRow = {
  promo_id?: number
  menu_id?: number | string
  option_id?: number | string | null
  quantity?: number | null
  choice_group?: string | null
  choice_pick_count?: number | null
}

type MirrorMenuRow = {
  id?: number
  code?: string
  promo_id?: number | null
  sell_delivery?: boolean
  is_active?: boolean
}

type MenuPriceRow = {
  id?: number
  price?: number
  price_delivery?: number | null
}

type OptionRow = {
  menu_id?: number
  id?: number
  price_modifier?: number
  price_modifier_delivery?: number | null
}

type GrabCampaignListRow = {
  id?: string
  name?: string
  discount?: { type?: string; value?: number; scope?: { objectIDs?: string[] } }
  conditions?: { startTime?: string; endTime?: string }
}

type IndexedGrabCampaign = {
  row: GrabCampaignListRow
  section: 'ongoing' | 'upcoming'
}

export type GrabPromoCampaignDiscountType = 'percentage' | 'fixPrice'

/**
 * 손님 앱 목록가: 기본 `GRAB_PROMO_CONSUMER_LIST_PRICE=sale` → item.price=할인가(111).
 * Grab이 advancedPricing·percentage 캠페인을 목록에 안 붙이는 매장 대응(2026-06 True Digital).
 * 정가+취소선만 쓰려면 `regular` + `GRAB_PROMO_CAMPAIGN_DISCOUNT_TYPE=percentage`.
 */
export function isGrabPromoConsumerListPriceAsSaleEnabled(): boolean {
  const raw = String(process.env.GRAB_PROMO_CONSUMER_LIST_PRICE ?? 'sale')
    .trim()
    .toLowerCase()
  return raw === 'sale' || raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on'
}

/**
 * 메뉴 가격을 할인가로 덮어 둔 매장.
 * Grab은 fixPrice가 현재 item price보다 낮을 때만 캠페인을 만든다.
 * 할인가와 같으면 `Fix price should not exceed item price`로 거절되고 취소선도 없다.
 * 캠페인 반영 직전에 item.price와 배달 advanced를 정가로 되돌려 다른 매장과 같이 맞춘다.
 * K-Village 2026-12-17: 111로 덮은 뒤 캠페인 5개가 사라짐.
 */
const GRAB_PROMO_RESET_LIST_PRICE_MERCHANT_IDS = new Set(['3-C8MWECLVFECTVX'])

export function shouldResetGrabPromoListPriceForMerchant(
  merchantID: string | null | undefined
): boolean {
  return GRAB_PROMO_RESET_LIST_PRICE_MERCHANT_IDS.has(String(merchantID || '').trim())
}

/**
 * 캠페인 타입. env 미지정 시 listPrice=sale 이면 fixPrice(이중 % 할인 방지).
 * 명시: `GRAB_PROMO_CAMPAIGN_DISCOUNT_TYPE=percentage|fixPrice`.
 */
export function resolveGrabPromoCampaignDiscountType(): GrabPromoCampaignDiscountType {
  const raw = String(process.env.GRAB_PROMO_CAMPAIGN_DISCOUNT_TYPE ?? '')
    .trim()
    .toLowerCase()
  if (raw === 'fixprice') return 'fixPrice'
  if (raw === 'percentage') return 'percentage'
  if (isGrabPromoConsumerListPriceAsSaleEnabled()) return 'fixPrice'
  return 'percentage'
}

/**
 * advancedPricing 시도(일부 매장만 손님 앱 반영). listPrice=sale 이면 생략.
 * `GRAB_PROMO_CONSUMER_SALE_VIA_ADVANCED=0` 으로 끔.
 */
export function isGrabPromoConsumerSaleViaAdvancedEnabled(): boolean {
  if (isGrabPromoConsumerListPriceAsSaleEnabled()) return false
  const raw = String(process.env.GRAB_PROMO_CONSUMER_SALE_VIA_ADVANCED ?? '1')
    .trim()
    .toLowerCase()
  return !(raw === '0' || raw === 'false' || raw === 'no' || raw === 'off')
}

/**
 * ERP 메뉴 관리 → 배달앱 칸(`pos_menus.price_delivery`)을 Grab 손님가로 쓴다.
 * 프로모 마스터 할인가보다 우선(화면에 보이는 111이 Grab에 가야 함).
 */
export function resolveGrabMenuSalePriceMajor(params: {
  menuPriceDelivery?: number | null
  menuPrice?: number | null
  promoCut?: { salePrice: number; showCutPrice: boolean } | null
}): number {
  if (params.menuPriceDelivery != null && Number.isFinite(Number(params.menuPriceDelivery))) {
    return Math.max(0, Number(params.menuPriceDelivery))
  }
  if (params.promoCut?.showCutPrice) return params.promoCut.salePrice
  return Math.max(0, Number(params.menuPrice ?? 0))
}

/** GetMenu·updateMenuRecord에 프로모 item.price(minor) — 손님 앱에 보이는 숫자 */
export function resolveGrabPromoMenuItemPriceMinor(params: {
  showCutPrice: boolean
  regularMinor: number
  saleMinor: number
}): number {
  if (!params.showCutPrice) return params.regularMinor
  if (isGrabPromoConsumerListPriceAsSaleEnabled()) {
    return Math.max(1, Math.round(params.saleMinor))
  }
  return Math.max(1, Math.round(params.regularMinor))
}

/**
 * fixPrice 캠페인 + list=regular: item.price=정가, advanced 생략 → 캠페인이 ~~정가~~ 111 취소선 담당.
 * advanced에 111을 넣으면 Grab이 111만 보여 취소선이 사라짐(2026-06 True Digital).
 */
export function shouldOmitGrabPromoAdvancedPricingForMenu(showCutPrice: boolean): boolean {
  if (!showCutPrice) return false
  if (isGrabPromoConsumerListPriceAsSaleEnabled()) return false
  if (shouldSuppressGrabPromoCampaignsForConsumerSale()) return false
  return resolveGrabPromoCampaignDiscountType() === 'fixPrice'
}

/** GetMenu·updateMenuRecord에 프로모 할인가 advancedPricing을 실을지 */
export function shouldSendGrabPromoSaleAdvancedPricing(showCutPrice: boolean): boolean {
  if (!showCutPrice) return false
  if (shouldOmitGrabPromoAdvancedPricingForMenu(showCutPrice)) return false
  /** 손님 앱이 배달 채널 advanced만 쓰는 매장: list=sale 이면 advanced도 할인가로 동일하게 */
  if (isGrabPromoConsumerListPriceAsSaleEnabled()) return true
  /**
   * 정가(list=regular) + percentage CM-POS-PROMO: advanced에 할인가를 함께 내면
   * Grab이 % 캠페인을 할인가 기준으로 또 적용해 69·65처럼 이중 할인됨.
   */
  if (!shouldSuppressGrabPromoCampaignsForConsumerSale()) return false
  return isGrabPromoConsumerSaleViaAdvancedEnabled()
}

/**
 * 손님 앱에 item.price=할인가만 쓸 때 CM-POS-PROMO 캠페인을 끈다.
 * percentage 캠페인이 남아 있으면 Grab이 목록에 정가(179)만 보여주는 사례가 있다(2026-06 True Digital).
 * 취소선·Grab 프로모션 ID 연동 후 `GRAB_PROMO_SUPPRESS_CAMPAIGNS_FOR_CONSUMER_SALE=0`.
 */
export function shouldSuppressGrabPromoCampaignsForConsumerSale(): boolean {
  if (!isGrabPromoConsumerListPriceAsSaleEnabled()) return false
  const raw = String(process.env.GRAB_PROMO_SUPPRESS_CAMPAIGNS_FOR_CONSUMER_SALE ?? '1')
    .trim()
    .toLowerCase()
  return !(raw === '0' || raw === 'false' || raw === 'no' || raw === 'off')
}

async function resolvePartnerMerchantIdForGrab(merchantID: string): Promise<string> {
  const id = String(merchantID || '').trim()
  if (!id) return ''
  try {
    const rows = (await supabaseSelectFilter(
      'pos_grab_store_integrations',
      `grab_merchant_id=eq.${encodeURIComponent(id)}`,
      { limit: 1, order: 'updated_at.desc', select: 'partner_merchant_id' }
    )) as { partner_merchant_id?: string | null }[] | null
    return String(rows?.[0]?.partner_merchant_id ?? '').trim()
  } catch {
    return ''
  }
}

/** GetMenu와 동일한 item.price·배달 advanced를 Grab에 PUT (Set 등 카테고리 단위) */
export async function pushGrabBuiltMenuItemPrices(params: {
  merchantID: string
  partnerMerchantID?: string
  /** 예: `set` — 미지정이면 전체 카테고리 */
  categoryNameIncludes?: string
}): Promise<{ pushed: number; failed: number; itemCount: number }> {
  const merchantID = String(params.merchantID || '').trim()
  if (!merchantID) return { pushed: 0, failed: 0, itemCount: 0 }
  const partnerMerchantID =
    String(params.partnerMerchantID || '').trim() || (await resolvePartnerMerchantIdForGrab(merchantID))
  if (!partnerMerchantID) return { pushed: 0, failed: 0, itemCount: 0 }

  const menu = await buildGrabMenuFromPos({ merchantID, partnerMerchantID })
  const needle = String(params.categoryNameIncludes ?? '').trim().toLowerCase()
  let rows = listGrabMenuItemPrices(menu)
  if (needle) {
    rows = rows.filter((r) => r.categoryName.toLowerCase().includes(needle))
  }

  let pushed = 0
  let failed = 0
  for (const row of rows) {
    try {
      await grabUpdateMenuRecord({
        merchantID,
        field: 'ITEM',
        id: row.id,
        price: row.priceMinor,
        advancedPricings: GRAB_DELIVERY_ON_APP_PRICING_KEYS.map((key) => ({
          key,
          price: row.priceMinor,
        })),
      })
      pushed += 1
    } catch (e) {
      failed += 1
      console.warn('[grab-promo-campaign] push_built_menu_item_failed', {
        merchantID,
        itemId: row.id,
        priceMinor: row.priceMinor,
        error: String(e),
      })
    }
  }
  return { pushed, failed, itemCount: rows.length }
}

async function deleteGrabManagedPromoCampaigns(
  merchantID: string,
  rows: GrabCampaignListRow[]
): Promise<number> {
  let deleted = 0
  for (const row of rows) {
    const name = String(row.name ?? '').trim()
    if (!name.startsWith(CAMPAIGN_NAME_PREFIX)) continue
    const id = String(row.id ?? '').trim()
    if (!id) continue
    try {
      await grabJsonRequest({
        path: `/partner/v1/campaigns/${encodeURIComponent(id)}`,
        method: 'DELETE',
        expectNoContentOk: true,
      })
      deleted += 1
    } catch (e) {
      console.warn('[grab-promo-campaign] delete_managed_failed', { merchantID, id, name, error: String(e) })
    }
  }
  return deleted
}

/** 정가→할인가 할인율(1~99). Grab `discount.type=percentage` 용 */
export function calcGrabPercentageOffMajor(regularMajor: number, saleMajor: number): number {
  if (!Number.isFinite(regularMajor) || !Number.isFinite(saleMajor)) return 0
  if (regularMajor <= 0 || saleMajor >= regularMajor) return 0
  return Math.min(99, Math.max(1, Math.round((1 - saleMajor / regularMajor) * 100)))
}

/** Grab 손님 앱이 percentage 할인을 반올림해 적용한 결과(바트) */
export function grabConsumerPriceFromPercentageMajor(regularMajor: number, pct: number): number {
  if (!Number.isFinite(regularMajor) || !Number.isFinite(pct)) return 0
  return Math.round(regularMajor * (1 - pct / 100))
}

/** percentage 할인이 ERP 할인가와 정확히 일치하는지 (189→111이 112로 나오는 1바트 오차 방지) */
export function grabPercentageDiscountMatchesSale(
  regularMajor: number,
  saleMajor: number,
  pct: number
): boolean {
  return grabConsumerPriceFromPercentageMajor(regularMajor, pct) === Math.round(saleMajor)
}

export function buildGrabCampaignDiscountForTarget(params: {
  grabItemId: string
  salePriceMajor: number
  regularPriceMajor: number
  discountType?: GrabPromoCampaignDiscountType
}): { type: string; value: number; cap?: number; scope: { type: 'items'; objectIDs: string[] } } {
  const discountType = params.discountType ?? resolveGrabPromoCampaignDiscountType()
  const pct = calcGrabPercentageOffMajor(params.regularPriceMajor, params.salePriceMajor)
  if (
    discountType === 'percentage' &&
    pct > 0 &&
    grabPercentageDiscountMatchesSale(params.regularPriceMajor, params.salePriceMajor, pct)
  ) {
    return {
      type: 'percentage',
      value: pct,
      cap: 0,
      scope: { type: 'items', objectIDs: [params.grabItemId] },
    }
  }
  return {
    type: 'fixPrice',
    value: Math.round(params.salePriceMajor),
    scope: { type: 'items', objectIDs: [params.grabItemId] },
  }
}

export function grabCampaignNeedsDiscountTypeMigration(
  row: GrabCampaignListRow,
  expectedType?: GrabPromoCampaignDiscountType
): boolean {
  const existingType = String(row.discount?.type ?? '')
    .trim()
    .toLowerCase()
  const expected = expectedType ?? resolveGrabPromoCampaignDiscountType()
  if (!existingType) return false
  return existingType !== expected
}

export function grabCampaignDiscountMatchesTarget(
  row: GrabCampaignListRow,
  target: {
    grabItemId: string
    salePriceMajor: number
    regularPriceMajor: number
    discountType?: GrabPromoCampaignDiscountType
  }
): boolean {
  const discount = row.discount
  if (!discount) return false
  const expected = buildGrabCampaignDiscountForTarget({
    grabItemId: target.grabItemId,
    salePriceMajor: target.salePriceMajor,
    regularPriceMajor: target.regularPriceMajor,
    discountType: target.discountType,
  })
  const type = String(discount.type ?? '').trim()
  if (type !== expected.type) return false
  if (Math.round(Number(discount.value ?? 0)) !== Math.round(expected.value)) return false
  if (
    type === 'percentage' &&
    !grabPercentageDiscountMatchesSale(
      target.regularPriceMajor,
      target.salePriceMajor,
      Math.round(Number(discount.value ?? 0))
    )
  ) {
    return false
  }
  const objectIDs = discount.scope?.objectIDs || []
  return objectIDs.length === 1 && objectIDs[0] === target.grabItemId
}

/** Grab % 캠페인이 ERP 할인가와 1바트 이상 어긋나면 fixPrice로 바꿔야 함 (ongoing은 discount-only PUT) */
export function grabCampaignNeedsFixPriceRoundingMigration(
  row: GrabCampaignListRow | undefined,
  target: {
    grabItemId: string
    salePriceMajor: number
    regularPriceMajor: number
    discountType?: GrabPromoCampaignDiscountType
  }
): boolean {
  if (!row?.discount) return false
  const existingType = String(row.discount.type ?? '').trim().toLowerCase()
  const expected = buildGrabCampaignDiscountForTarget({
    grabItemId: target.grabItemId,
    salePriceMajor: target.salePriceMajor,
    regularPriceMajor: target.regularPriceMajor,
    discountType: target.discountType,
  })
  return existingType === 'percentage' && expected.type === 'fixPrice'
}

/** upcoming 이고 시작이 아직 멀면 손님 앱에 할인 미노출 — 할인액이 같아도 skip 하면 안 됨 */
export function grabCampaignShouldRefreshUpcomingStart(
  row: GrabCampaignListRow | undefined,
  section: 'ongoing' | 'upcoming' | undefined,
  nowMs = Date.now()
): boolean {
  if (section !== 'upcoming' || !row?.conditions?.startTime) return false
  const startMs = new Date(String(row.conditions.startTime)).getTime()
  if (!Number.isFinite(startMs)) return false
  return startMs > nowMs + 10 * 60_000
}

function indexManagedCampaigns(payload: unknown): Map<string, IndexedGrabCampaign> {
  const out = new Map<string, IndexedGrabCampaign>()
  if (!payload || typeof payload !== 'object') return out
  const o = payload as Record<string, unknown>
  for (const section of ['ongoing', 'upcoming'] as const) {
    const rows = Array.isArray(o[section]) ? o[section] : []
    for (const raw of rows) {
      if (!raw || typeof raw !== 'object') continue
      const row = raw as GrabCampaignListRow
      const name = String(row.name ?? '').trim()
      if (!name.startsWith(CAMPAIGN_NAME_PREFIX)) continue
      const prefix = name.split(' ')[0]
      if (!prefix || out.has(prefix)) continue
      out.set(prefix, { row, section })
    }
  }
  return out
}

export function buildGrabPromoCampaignName(promoId: string | number): string {
  return `${CAMPAIGN_NAME_PREFIX}${String(promoId).trim()}`
}

export function buildGrabTargetPriceCampaignBody(params: {
  merchantID: string
  promoId: string | number
  promoName: string
  grabItemId: string
  salePriceMajor: number
  regularPriceMajor: number
  validFrom?: string | null
  validTo?: string | null
  grabCampaignStartTimeBkk?: string | null
  grabCampaignEndTimeBkk?: string | null
  /** 분 단위 start 리드타임(Grab 즉시 반영 시도용, 기본 env·65분) */
  campaignStartLeadMinutes?: number
  /** true면 ERP valid_from·valid_to 그대로(Grab 테스트 화면 ‘내일’ 미리보기 유지). false일 때만 오늘로 당김 */
  clampCampaignValidFromToToday?: boolean
  discountType?: GrabPromoCampaignDiscountType
}): Record<string, unknown> {
  const { startMs, endMs } = resolveGrabCampaignScheduleMs({
    validFrom: params.validFrom,
    validTo: params.validTo,
    grabCampaignStartTimeBkk: params.grabCampaignStartTimeBkk,
    grabCampaignEndTimeBkk: params.grabCampaignEndTimeBkk,
    startLeadMinutes: params.campaignStartLeadMinutes,
    clampValidFromToToday: params.clampCampaignValidFromToToday === true,
  })

  const body: Record<string, unknown> = {
    merchantID: params.merchantID,
    name: `${buildGrabPromoCampaignName(params.promoId)} ${String(params.promoName || '').trim()}`.slice(0, 256),
    quotas: { ...GRAB_CAMPAIGN_QUOTAS },
    conditions: {
      startTime: new Date(startMs).toISOString(),
      endTime: new Date(endMs).toISOString(),
      eaterType: 'all',
      minBasketAmount: 0,
      bundleQuantity: 0,
      workingHour: ALL_DAY_WORKING_HOUR,
    },
    discount: buildGrabCampaignDiscountForTarget({
      grabItemId: params.grabItemId,
      salePriceMajor: params.salePriceMajor,
      regularPriceMajor: params.regularPriceMajor,
      discountType: params.discountType,
    }),
  }
  return body
}

export function formatGrabCampaignApiError(err: unknown): string {
  const raw = String(err ?? '')
  const jsonStart = raw.indexOf('{')
  if (jsonStart < 0) return raw
  try {
    const parsed = JSON.parse(raw.slice(jsonStart)) as {
      message?: string
      reason?: string
      errors?: Array<{ message?: string; reason?: string }>
    }
    const parts = [
      parsed.message,
      parsed.reason,
      ...(parsed.errors || []).map((e) => e.message || e.reason),
    ].filter(Boolean)
    if (parts.length) return parts.join(' | ')
  } catch {
    // ignore
  }
  return raw
}

type GrabCampaignErrorCode =
  | 'ITEMS_NOT_FOUND'
  | 'START_TIME_INVALID'
  | 'EFFECTIVE_DATE_OVERLAP'
  | 'INVALID_DISCOUNT_VALUE'
  | 'INVALID_QUOTAS'
  | 'ACTIVE_LIMIT_EXCEEDED'
  | 'UNKNOWN'

export function classifyGrabCampaignApiError(err: unknown): GrabCampaignErrorCode {
  const msg = formatGrabCampaignApiError(err).toLowerCase()
  if (msg.includes('items not found')) return 'ITEMS_NOT_FOUND'
  if (
    msg.includes('starttime has to be after now') ||
    msg.includes('campaign_start_time_too_close_to_now') ||
    msg.includes('start time too close')
  ) {
    return 'START_TIME_INVALID'
  }
  if (msg.includes('effective_date_overlap')) return 'EFFECTIVE_DATE_OVERLAP'
  if (msg.includes('invalid_discount_value')) return 'INVALID_DISCOUNT_VALUE'
  if (msg.includes('invalid_quotas')) return 'INVALID_QUOTAS'
  if (msg.includes('exceed_active_campaign_max_limit')) return 'ACTIVE_LIMIT_EXCEEDED'
  return 'UNKNOWN'
}

function extractCampaignTimeDebug(body: Record<string, unknown>): {
  startTimeUtc: string
  endTimeUtc: string
  startTimeBkk: string
  endTimeBkk: string
} {
  const conditions = (body.conditions && typeof body.conditions === 'object'
    ? body.conditions
    : {}) as Record<string, unknown>
  const startTimeUtc = String(conditions.startTime ?? '').trim()
  const endTimeUtc = String(conditions.endTime ?? '').trim()
  const startTimeBkk = startTimeUtc ? getBangkokRequestDtIso(new Date(startTimeUtc)) : ''
  const endTimeBkk = endTimeUtc ? getBangkokRequestDtIso(new Date(endTimeUtc)) : ''
  return { startTimeUtc, endTimeUtc, startTimeBkk, endTimeBkk }
}

function buildOptionsByMenuId(options: OptionRow[]): Record<string, PromoOptionLike[]> {
  const out: Record<string, PromoOptionLike[]> = {}
  for (const opt of options) {
    const menuId = String(opt.menu_id ?? '').trim()
    if (!menuId) continue
    if (!out[menuId]) out[menuId] = []
    out[menuId].push({
      id: String(opt.id ?? ''),
      priceModifier: Number(opt.price_modifier ?? 0),
      priceModifierDelivery:
        opt.price_modifier_delivery != null ? Number(opt.price_modifier_delivery) : null,
    })
  }
  return out
}

async function loadPromoBundle(): Promise<{
  promos: PromoRow[]
  itemsByPromoId: Map<number, PromoItemRow[]>
  mirrorByPromoId: Map<number, MirrorMenuRow>
  menus: MenuPriceRow[]
  optionsByMenuId: Record<string, PromoOptionLike[]>
}> {
  const [promos, promoItems, mirrorMenus, menus, options] = await Promise.all([
    supabaseSelectAllPages('pos_promos', {
      select:
        'id,code,name,price,price_delivery,is_active,channel_delivery,delivery_app_codes,valid_from,valid_to,grab_campaign_start_time_bkk,grab_campaign_end_time_bkk',
      pageSize: 2000,
      order: 'id.asc',
    }).catch(() => []) as Promise<PromoRow[]>,
    supabaseSelectAllPages('pos_promo_items', {
      select: GRAB_PROMO_CUT_PRICE_ITEM_SELECT,
      pageSize: 5000,
      order: 'promo_id.asc,sort_order.asc',
    }).catch(() => []) as Promise<PromoItemRow[]>,
    supabaseSelectFilterAllPages('pos_menus', 'promo_id=not.is.null', {
      select: 'id,code,promo_id,sell_delivery,is_active',
      pageSize: 3000,
      order: 'id.asc',
    }).catch(() => []) as Promise<MirrorMenuRow[]>,
    supabaseSelectAllPages('pos_menus', {
      select: 'id,price,price_delivery',
      pageSize: 3000,
      order: 'id.asc',
    }).catch(() => []) as Promise<MenuPriceRow[]>,
    supabaseSelectAllPages('pos_menu_options', {
      select: 'id,menu_id,price_modifier,price_modifier_delivery',
      pageSize: 5000,
      order: 'menu_id.asc',
    }).catch(() => []) as Promise<OptionRow[]>,
  ])

  const itemsByPromoId = new Map<number, PromoItemRow[]>()
  for (const row of promoItems || []) {
    const pid = Number(row.promo_id ?? 0)
    if (!pid) continue
    const list = itemsByPromoId.get(pid) || []
    list.push(row)
    itemsByPromoId.set(pid, list)
  }

  const mirrorByPromoId = new Map<number, MirrorMenuRow>()
  for (const row of mirrorMenus || []) {
    const pid = Number(row.promo_id ?? 0)
    if (!pid) continue
    mirrorByPromoId.set(pid, row)
  }

  return {
    promos: Array.isArray(promos) ? promos : [],
    itemsByPromoId,
    mirrorByPromoId,
    menus: Array.isArray(menus) ? menus : [],
    optionsByMenuId: buildOptionsByMenuId(Array.isArray(options) ? options : []),
  }
}

export type GrabPromoCutPriceTarget = {
  promoId: number
  grabItemId: string
  salePrice: number
  regularPrice: number
  promoName: string
  validFrom: string | null
  validTo: string | null
  grabCampaignStartTimeBkk: string | null
  grabCampaignEndTimeBkk: string | null
}

/** ERP 관리 화면·진단 API — Grab 컷프라이스 대상 프로모 목록 */
export async function listGrabPromoCutPriceTargets(options?: {
  immediateDisplay?: boolean
  businessDateYmd?: string
}): Promise<GrabPromoCutPriceTarget[]> {
  const bundle = await loadPromoBundle()
  return collectGrabPromoCutPriceTargets(bundle, options)
}

function isPromoExpiredForGrab(validTo: string | null | undefined, businessDateYmd: string): boolean {
  const to = String(validTo ?? '').trim()
  if (!to) return false
  return businessDateYmd > to
}

/**
 * Grab 컷프라이스 대상 프로모 수집.
 * `immediateDisplay`(기본 true): ERP 시작일(valid_from) 전이어도 세트·프로모 포함(만료 valid_to만 제외).
 */
export function collectGrabPromoCutPriceTargets(
  bundle: Awaited<ReturnType<typeof loadPromoBundle>>,
  options?: { immediateDisplay?: boolean; businessDateYmd?: string }
): GrabPromoCutPriceTarget[] {
  const businessDateYmd = options?.businessDateYmd ?? bangkokDateStrISO()
  const immediateDisplay = options?.immediateDisplay !== false
  const menuRows = bundle.menus.map((m) => ({
    id: String(m.id ?? ''),
    price: Number(m.price ?? 0),
    priceDelivery: m.price_delivery != null ? Number(m.price_delivery) : null,
  }))
  const targets: GrabPromoCutPriceTarget[] = []

  for (const promo of bundle.promos) {
    const promoId = Number(promo.id ?? 0)
    if (!promoId || promo.is_active === false) continue
    if (isPromoExpiredForGrab(promo.valid_to, businessDateYmd)) continue

    const mirror = bundle.mirrorByPromoId.get(promoId)
    if (!mirror || mirror.is_active === false || mirror.sell_delivery === false) continue
    if (promo.channel_delivery === false) continue
    if (!isPromoEligibleForGrabDeliveryApp(promo.delivery_app_codes)) continue

    if (!immediateDisplay) {
      const visible = isPromoVisibleInContext(
        {
          isActive: true,
          validFrom: promo.valid_from ?? null,
          validTo: promo.valid_to ?? null,
          channelHall: true,
          channelTakeout: true,
          channelDelivery: true,
          deliveryAppCodes: promo.delivery_app_codes ?? null,
        },
        { businessDateYmd, orderType: 'delivery', deliveryAppCode: 'grab' }
      )
      if (!visible) continue
    }

    const itemRows = bundle.itemsByPromoId.get(promoId) || []
    const pricingItems = promoItemsToPricingLines(itemRows)
    if (!pricingItems.length) continue

    const mirrorMenuId = String(mirror.id ?? '').trim()
    const mirrorMenuRow = menuRows.find((m) => String(m.id ?? '').trim() === mirrorMenuId)
    const saleFromPromoMaster =
      promo.price_delivery != null && Number.isFinite(Number(promo.price_delivery))
        ? Number(promo.price_delivery)
        : Number(promo.price ?? 0)
    const salePrice = resolveGrabMenuSalePriceMajor({
      menuPriceDelivery: mirrorMenuRow?.priceDelivery,
      menuPrice: mirrorMenuRow?.price,
      promoCut: { salePrice: saleFromPromoMaster, showCutPrice: true },
    })
    const regularPrice = calcPromoRegularPriceForGrabCut({
      items: pricingItems,
      menus: menuRows,
      optionsByMenuId: bundle.optionsByMenuId,
    })
    const cut = resolvePromoCutPrice({ salePrice, regularPrice })
    if (!cut.showCutPrice) continue

    targets.push({
      promoId,
      grabItemId: buildGrabMenuItemId(mirror),
      salePrice: cut.salePrice,
      regularPrice: cut.regularPrice,
      promoName: String(promo.name ?? promo.code ?? '').trim(),
      validFrom: promo.valid_from ? String(promo.valid_from).slice(0, 10) : null,
      validTo: promo.valid_to ? String(promo.valid_to).slice(0, 10) : null,
      grabCampaignStartTimeBkk: parseBangkokHhmm(promo.grab_campaign_start_time_bkk),
      grabCampaignEndTimeBkk: parseBangkokHhmm(promo.grab_campaign_end_time_bkk),
    })
  }

  return targets
}

async function pushGrabMenuRecordForCutTarget(
  merchantID: string,
  target: GrabPromoCutPriceTarget
): Promise<boolean> {
  const cut = resolvePromoCutPrice({
    salePrice: target.salePrice,
    regularPrice: target.regularPrice,
  })
  if (!cut.showCutPrice) return false
  const regularMinor = Math.max(1, Math.round(cut.regularPrice * 100))
  const saleMinor = Math.max(1, Math.round(cut.salePrice * 100))
  if (regularMinor <= saleMinor) return false
  const listMinor = resolveGrabPromoMenuItemPriceMinor({
    showCutPrice: true,
    regularMinor,
    saleMinor,
  })
  const pushAdvanced = shouldSendGrabPromoSaleAdvancedPricing(true)
  const resetListPrice = shouldResetGrabPromoListPriceForMerchant(merchantID)
  const payload: {
    merchantID: string
    field: 'ITEM'
    id: string
    price: number
    advancedPricings?: Array<{ key: string; price: number }>
  } = {
    merchantID,
    field: 'ITEM',
    id: target.grabItemId,
    price: listMinor,
  }
  if (pushAdvanced) {
    payload.advancedPricings = GRAB_DELIVERY_ON_APP_PRICING_KEYS.map((key) => ({
      key,
      price: saleMinor,
    }))
  } else if (resetListPrice) {
    payload.advancedPricings = GRAB_DELIVERY_ON_APP_PRICING_KEYS.map((key) => ({
      key,
      price: listMinor,
    }))
  }
  await grabUpdateMenuRecord(payload)
  return true
}

/** 모든 세트·프로모 컷프라이스(정가+할인가)를 Grab 메뉴에 즉시 push */
export async function pushGrabPromoCutPriceMenuRecords(params: {
  merchantID: string
  targets?: GrabPromoCutPriceTarget[]
}): Promise<{ pushed: number; failed: number; targets: number }> {
  const merchantID = String(params.merchantID || '').trim()
  if (!merchantID) return { pushed: 0, failed: 0, targets: 0 }

  const targets =
    params.targets ??
    collectGrabPromoCutPriceTargets(await loadPromoBundle(), { immediateDisplay: true })

  let pushed = 0
  let failed = 0
  for (const target of targets) {
    try {
      if (await pushGrabMenuRecordForCutTarget(merchantID, target)) pushed += 1
    } catch (e) {
      failed += 1
      console.warn('[grab-promo-campaign] push_menu_record_failed', {
        merchantID,
        grabItemId: target.grabItemId,
        error: String(e),
      })
    }
  }
  return { pushed, failed, targets: targets.length }
}

export async function listGrabManagedPromoCampaigns(merchantID: string): Promise<
  Array<{
    id: string
    name: string
    section: 'ongoing' | 'upcoming'
    discountType: string
    discountValue: number
    itemIds: string[]
    startTimeUtc: string
    endTimeUtc: string
    startTimeBkk: string
    endTimeBkk: string
  }>
> {
  const id = String(merchantID || '').trim()
  if (!id) return []
  const listed = await grabJsonRequest<unknown>({
    path: '/partner/v1/campaigns',
    method: 'GET',
    query: { merchantID: id },
  })
  const out: Array<{
    id: string
    name: string
    section: 'ongoing' | 'upcoming'
    discountType: string
    discountValue: number
    itemIds: string[]
    startTimeUtc: string
    endTimeUtc: string
    startTimeBkk: string
    endTimeBkk: string
  }> = []
  if (!listed || typeof listed !== 'object') return out
  const root = listed as Record<string, unknown>
  for (const section of ['ongoing', 'upcoming'] as const) {
    const rows = Array.isArray(root[section]) ? root[section] : []
    for (const raw of rows) {
      if (!raw || typeof raw !== 'object') continue
      const row = raw as GrabCampaignListRow & { conditions?: { startTime?: string; endTime?: string } }
      const name = String(row.name ?? '').trim()
      if (!name.startsWith(CAMPAIGN_NAME_PREFIX)) continue
      const times = extractCampaignTimeDebug({ conditions: row.conditions ?? {} })
      out.push({
        id: String(row.id ?? '').trim(),
        name,
        section,
        discountType: String(row.discount?.type ?? '').trim(),
        discountValue: Math.round(Number(row.discount?.value ?? 0)),
        itemIds: row.discount?.scope?.objectIDs ?? [],
        startTimeUtc: times.startTimeUtc,
        endTimeUtc: times.endTimeUtc,
        startTimeBkk: times.startTimeBkk,
        endTimeBkk: times.endTimeBkk,
      })
    }
  }
  return out
}

export function findManagedGrabCampaignToDelete(
  rows: Array<{ id?: string; name?: string }>,
  campaignId: string
): { id: string; name: string } | null {
  const id = String(campaignId ?? '').trim()
  if (!id) return null
  const found = rows.find((r) => String(r.id ?? '').trim() === id)
  if (!found) return null
  const name = String(found.name ?? '').trim()
  if (!name.startsWith(CAMPAIGN_NAME_PREFIX)) return null
  return { id, name }
}

/** Grab Partner Campaign 1건 삭제. 목록에 있는 CM-POS-PROMO만 허용. */
export async function deleteGrabManagedPromoCampaign(params: {
  merchantID: string
  campaignId: string
}): Promise<{ ok: true; name: string } | { ok: false; message: string }> {
  const merchantID = String(params.merchantID ?? '').trim()
  const campaignId = String(params.campaignId ?? '').trim()
  if (!merchantID || !campaignId) return { ok: false, message: 'merchantID_and_campaignId_required' }
  const rows = await listGrabManagedPromoCampaigns(merchantID)
  const found = findManagedGrabCampaignToDelete(rows, campaignId)
  if (!found) return { ok: false, message: 'campaign_not_found' }
  await grabJsonRequest({
    path: `/partner/v1/campaigns/${encodeURIComponent(found.id)}`,
    method: 'DELETE',
    expectNoContentOk: true,
  })
  return { ok: true, name: found.name }
}

async function createGrabCampaign(body: Record<string, unknown>): Promise<void> {
  await grabJsonRequest({
    path: '/partner/v1/campaigns',
    method: 'POST',
    body,
  })
}

async function updateGrabCampaign(existingId: string, body: Record<string, unknown>): Promise<void> {
  await grabJsonRequest({
    path: `/partner/v1/campaigns/${encodeURIComponent(existingId)}`,
    method: 'PUT',
    body,
    expectNoContentOk: true,
  })
}

async function updateGrabCampaignDiscountOnly(
  existingId: string,
  discount: Record<string, unknown>
): Promise<void> {
  await updateGrabCampaign(existingId, { discount })
}

/** PUT 시 ongoing(이미 시작) 캠페인은 startTime/endTime 제외 — Grab이 과거 startTime PUT 거절함 */
export function buildPutBodyForExistingGrabCampaign(
  freshBody: Record<string, unknown>,
  existingRow: GrabCampaignListRow,
  section?: 'ongoing' | 'upcoming'
): Record<string, unknown> {
  const existingStart = String(existingRow.conditions?.startTime ?? '').trim()
  const startMs = existingStart ? new Date(existingStart).getTime() : NaN
  const alreadyStarted = Number.isFinite(startMs) && startMs <= Date.now()
  if (section !== 'ongoing' && !alreadyStarted) {
    return preserveGrabCampaignScheduleInBody(freshBody, existingRow)
  }
  const conditions = (freshBody.conditions && typeof freshBody.conditions === 'object'
    ? { ...(freshBody.conditions as Record<string, unknown>) }
    : {}) as Record<string, unknown>
  delete conditions.startTime
  delete conditions.endTime
  return { ...freshBody, conditions }
}

/** ongoing/upcoming 캠페인 갱신 시 startTime 유지 (아직 시작 전 upcoming 전용) */
function preserveGrabCampaignScheduleInBody(
  body: Record<string, unknown>,
  existingRow: GrabCampaignListRow
): Record<string, unknown> {
  const startTime = String(existingRow.conditions?.startTime ?? '').trim()
  if (!startTime) return body
  const conditions = (body.conditions && typeof body.conditions === 'object'
    ? body.conditions
    : {}) as Record<string, unknown>
  const endTime = String(existingRow.conditions?.endTime ?? conditions.endTime ?? '').trim()
  return {
    ...body,
    conditions: {
      ...conditions,
      startTime,
      ...(endTime ? { endTime } : {}),
    },
  }
}

/** DELETE 후 POST — POST 실패 시 fixPrice fallback으로 복구 */
async function replaceGrabCampaign(params: {
  existingId?: string
  body: Record<string, unknown>
  fallbackBody?: Record<string, unknown>
}): Promise<{ usedFallback: boolean }> {
  const existingId = String(params.existingId ?? '').trim()
  if (existingId) {
    await grabJsonRequest({
      path: `/partner/v1/campaigns/${encodeURIComponent(existingId)}`,
      method: 'DELETE',
      expectNoContentOk: true,
    })
  }
  try {
    await createGrabCampaign(params.body)
    return { usedFallback: false }
  } catch (e) {
    if (!params.fallbackBody) throw e
    await createGrabCampaign(params.fallbackBody)
    return { usedFallback: true }
  }
}

const GRAB_CAMPAIGN_EXTENDED_START_LEAD_MINUTES = 65

/** 캠페인 생성·교체 — force 시에만 DELETE+POST, 평소 PUT(시작 시각 유지) */
async function upsertGrabPromoCampaignForTarget(params: {
  existingId?: string
  existingRow?: GrabCampaignListRow
  campaignSection?: 'ongoing' | 'upcoming'
  forceReplace?: boolean
  /** fixPrice→percentage: discount-only PUT 후 실패 시 replace(65분 lead) */
  migrateDiscountType?: boolean
  buildBody: (opts?: {
    leadMinutes?: number
    discountType?: GrabPromoCampaignDiscountType
  }) => Record<string, unknown>
  initialLeadMinutes?: number
}): Promise<{ usedFallback: boolean; usedExtendedLead: boolean; mode: 'created' | 'updated' | 'replaced' }> {
  const existingId = String(params.existingId ?? '').trim()
  const forceReplace = params.forceReplace === true
  const section = params.campaignSection

  const postNew = async (leadMinutes: number, discountType?: GrabPromoCampaignDiscountType) => {
    const body = params.buildBody({ leadMinutes, discountType })
    try {
      await createGrabCampaign(body)
      return { usedFallback: false }
    } catch (e) {
      if (discountType === 'fixPrice') throw e
      await createGrabCampaign(params.buildBody({ leadMinutes, discountType: 'fixPrice' }))
      return { usedFallback: true }
    }
  }

  if (existingId && !forceReplace && params.migrateDiscountType) {
    const discount = params.buildBody().discount
    if (discount && typeof discount === 'object') {
      try {
        await updateGrabCampaignDiscountOnly(existingId, discount as Record<string, unknown>)
        return { usedFallback: false, usedExtendedLead: false, mode: 'updated' }
      } catch (e) {
        console.warn('[grab-promo-campaign] migrate_discount_put_failed', {
          existingId,
          error: String(e),
        })
      }
    }
    const leadMinutes = GRAB_CAMPAIGN_EXTENDED_START_LEAD_MINUTES
    const body = params.buildBody({ leadMinutes, discountType: 'percentage' })
    const result = await replaceGrabCampaign({
      existingId,
      body,
      fallbackBody: params.buildBody({ leadMinutes, discountType: 'fixPrice' }),
    })
    return { ...result, usedExtendedLead: true, mode: 'replaced' }
  }

  if (existingId && !forceReplace) {
    const putBody = buildPutBodyForExistingGrabCampaign(
      params.buildBody(),
      params.existingRow ?? { id: existingId },
      section
    )
    try {
      await updateGrabCampaign(existingId, putBody)
      return { usedFallback: false, usedExtendedLead: false, mode: 'updated' }
    } catch (e) {
      /** ongoing은 시작 시각 보존 — DELETE+POST 금지(Now 취소선 유지) */
      if (section === 'ongoing') throw e
      console.warn('[grab-promo-campaign] put_failed_try_replace', {
        existingId,
        error: String(e),
      })
      const leadMs = getGrabCampaignStartLeadMs(params.initialLeadMinutes, { immediatePromoDisplay: true })
      const leadMinutes = leadMs / 60_000
      const body = params.buildBody({ leadMinutes })
      const primaryType = (body.discount as { type?: string })?.type
      const result = await replaceGrabCampaign({
        existingId,
        body,
        fallbackBody:
          primaryType === 'percentage'
            ? params.buildBody({ leadMinutes, discountType: 'fixPrice' })
            : undefined,
      })
      return { ...result, usedExtendedLead: false, mode: 'replaced' }
    }
  }

  if (existingId && forceReplace) {
    const leadMs = getGrabCampaignStartLeadMs(params.initialLeadMinutes, { immediatePromoDisplay: true })
    const leadMinutes = leadMs / 60_000
    const body = params.buildBody({ leadMinutes })
    const primaryType = (body.discount as { type?: string })?.type
    const result = await replaceGrabCampaign({
      existingId,
      body,
      fallbackBody:
        primaryType === 'percentage'
          ? params.buildBody({ leadMinutes, discountType: 'fixPrice' })
          : undefined,
    })
    return { ...result, usedExtendedLead: false, mode: 'replaced' }
  }

  const leadMs = getGrabCampaignStartLeadMs(params.initialLeadMinutes, { immediatePromoDisplay: true })
  try {
    const result = await postNew(leadMs / 60_000)
    return { ...result, usedExtendedLead: false, mode: 'created' }
  } catch (e) {
    if (
      classifyGrabCampaignApiError(e) !== 'START_TIME_INVALID' ||
      leadMs >= GRAB_CAMPAIGN_EXTENDED_START_LEAD_MINUTES * 60_000
    ) {
      throw e
    }
    const extendedLead = GRAB_CAMPAIGN_EXTENDED_START_LEAD_MINUTES
    try {
      const result = await postNew(extendedLead)
      return { ...result, usedExtendedLead: true, mode: 'created' }
    } catch {
      const result = await postNew(extendedLead, 'fixPrice')
      return { ...result, usedExtendedLead: true, mode: 'created' }
    }
  }
}

function listCampaignRows(payload: unknown): GrabCampaignListRow[] {
  if (!payload || typeof payload !== 'object') return []
  const o = payload as Record<string, unknown>
  const ongoing = Array.isArray(o.ongoing) ? o.ongoing : []
  const upcoming = Array.isArray(o.upcoming) ? o.upcoming : []
  return [...ongoing, ...upcoming].filter((r) => r && typeof r === 'object') as GrabCampaignListRow[]
}

export async function syncGrabPromoTargetPriceCampaigns(params: {
  merchantID: string
  /** Grab menu notification·GetMenu과 동일한 파트너 스토어 ID(예: 1040) */
  partnerMerchantID?: string
  /** true면 Grab에 동일 캠페인이 있어도 삭제 후 재생성(메뉴 item id 변경·표시 불일치 우회) */
  force?: boolean
  /** fixPrice→percentage 등 할인 타입 불일치 시 skip 하지 않고 PUT 마이그레이션 */
  migrateDiscountType?: boolean
  /** 이번 sync만 사용할 할인 타입(미지정 시 env·기본 percentage) */
  campaignDiscountType?: GrabPromoCampaignDiscountType
  /** 분 단위 캠페인 시작 리드타임(미지정 시 immediate면 5분, Grab 거절 시 65분 재시도) */
  campaignStartLeadMinutes?: number
  /** true(기본): 메뉴 컷프라이스 push 대상 — valid_from 전 프로모 포함. 캠페인 날짜는 ERP 그대로 */
  immediatePromoDisplay?: boolean
}): Promise<{
  created: number
  updated: number
  skipped: number
  deleted: number
  targets: number
  menuRecordsPushed: number
  menuRecordsFailed: number
  campaignErrors: Array<{ promoId: number; grabItemId: string; error: string; errorCode?: string }>
  campaignFallbackUsed: number
  campaignDiscountMigrated: number
  /** listPrice=sale 모드에서 CM-POS-PROMO 캠페인 전부 삭제 후 메뉴가만 반영 */
  campaignsSuppressed?: boolean
  builtMenuItemsPushed?: number
  builtMenuItemsFailed?: number
}> {
  const merchantID = String(params.merchantID || '').trim()
  const partnerMerchantID =
    String(params.partnerMerchantID || '').trim() || (await resolvePartnerMerchantIdForGrab(merchantID))
  const force = params.force === true
  const migrateDiscountType = params.migrateDiscountType === true
  const campaignDiscountType = params.campaignDiscountType
  const immediatePromoDisplay = params.immediatePromoDisplay !== false
  const suppressCampaigns = shouldSuppressGrabPromoCampaignsForConsumerSale()
  const empty = {
    created: 0,
    updated: 0,
    skipped: 0,
    deleted: 0,
    targets: 0,
    menuRecordsPushed: 0,
    menuRecordsFailed: 0,
    campaignErrors: [] as Array<{ promoId: number; grabItemId: string; error: string; errorCode?: string }>,
    campaignFallbackUsed: 0,
    campaignDiscountMigrated: 0,
  }
  if (!merchantID) return empty

  const bundle = await loadPromoBundle()
  const targets = collectGrabPromoCutPriceTargets(bundle, { immediateDisplay: immediatePromoDisplay })
  const campaignLeadMinutes =
    params.campaignStartLeadMinutes ??
    (immediatePromoDisplay ? GRAB_CAMPAIGN_IMMEDIATE_START_LEAD_MS / 60_000 : undefined)

  let existing: GrabCampaignListRow[] = []
  let existingByPrefix = new Map<string, IndexedGrabCampaign>()
  try {
    const listed = await grabJsonRequest<unknown>({
      path: '/partner/v1/campaigns',
      method: 'GET',
      query: { merchantID },
    })
    existing = listCampaignRows(listed)
    existingByPrefix = indexManagedCampaigns(listed)
  } catch (e) {
    console.warn('[grab-promo-campaign] list_failed', { merchantID, error: String(e) })
    return {
      ...empty,
      skipped: targets.length,
      targets: targets.length,
    }
  }

  const existingByName = new Map<string, GrabCampaignListRow>()
  for (const row of existing) {
    const name = String(row.name ?? '').trim()
    if (name.startsWith(CAMPAIGN_NAME_PREFIX)) existingByName.set(name, row)
  }

  if (suppressCampaigns) {
    /** Set 전체 빌드 push 후 프로모 컷프라이스를 다시 push — 미러 price_delivery가 프로모 할인가를 덮어쓰지 않게 */
    const builtPush = await pushGrabBuiltMenuItemPrices({
      merchantID,
      partnerMerchantID,
      categoryNameIncludes: 'set',
    })
    const menuPush = await pushGrabPromoCutPriceMenuRecords({ merchantID, targets })
    const deleted = await deleteGrabManagedPromoCampaigns(merchantID, existing)
    console.info('[grab-promo-campaign] consumer_sale_suppressed_campaigns', {
      merchantID,
      partnerMerchantID,
      deleted,
      menuRecordsPushed: menuPush.pushed,
      builtMenuItemsPushed: builtPush.pushed,
      targets: targets.length,
    })
    return {
      created: 0,
      updated: 0,
      skipped: 0,
      deleted,
      targets: targets.length,
      menuRecordsPushed: menuPush.pushed + builtPush.pushed,
      menuRecordsFailed: menuPush.failed + builtPush.failed,
      campaignErrors: [],
      campaignFallbackUsed: 0,
      campaignDiscountMigrated: 0,
      campaignsSuppressed: true,
      builtMenuItemsPushed: builtPush.pushed,
      builtMenuItemsFailed: builtPush.failed,
    }
  }

  let created = 0
  let updated = 0
  let skipped = 0
  let campaignDiscountMigrated = 0
  let campaignFallbackUsed = 0
  const campaignErrors: Array<{ promoId: number; grabItemId: string; error: string; errorCode?: string }> = []
  const keepNames = new Set<string>()

  /** Grab 손님 앱: item.price=정가·advancedPricing=할인가를 캠페인 전에 먼저 push */
  const menuPushBefore = await pushGrabPromoCutPriceMenuRecords({ merchantID, targets })

  for (const target of targets) {
    const campaignName = buildGrabPromoCampaignName(target.promoId)
    keepNames.add(campaignName)
    const buildBody = (opts?: { leadMinutes?: number; discountType?: GrabPromoCampaignDiscountType }) =>
      buildGrabTargetPriceCampaignBody({
        merchantID,
        promoId: target.promoId,
        promoName: target.promoName,
        grabItemId: target.grabItemId,
        salePriceMajor: target.salePrice,
        regularPriceMajor: target.regularPrice,
        validFrom: target.validFrom,
        validTo: target.validTo,
        grabCampaignStartTimeBkk: target.grabCampaignStartTimeBkk,
        grabCampaignEndTimeBkk: target.grabCampaignEndTimeBkk,
        campaignStartLeadMinutes: opts?.leadMinutes ?? campaignLeadMinutes,
        clampCampaignValidFromToToday: immediatePromoDisplay,
        discountType: opts?.discountType ?? campaignDiscountType,
      })
    const primaryBody = buildBody()
    const indexed =
      existingByPrefix.get(campaignName) ||
      (() => {
        const row =
          existingByName.get(campaignName) ||
          existing.find((r) => String(r.name ?? '').startsWith(campaignName))
        if (!row) return undefined
        const id = String(row.id ?? '').trim()
        let section: 'ongoing' | 'upcoming' = 'upcoming'
        for (const val of existingByPrefix.values()) {
          if (String(val.row.id ?? '').trim() === id) {
            section = val.section
            break
          }
        }
        return { row, section }
      })()
    const hit = indexed?.row
    const discountType = campaignDiscountType ?? resolveGrabPromoCampaignDiscountType()
    const needsTypeMigration = Boolean(
      hit?.id && migrateDiscountType && grabCampaignNeedsDiscountTypeMigration(hit, discountType)
    )
    const matches =
      hit?.id &&
      !force &&
      !needsTypeMigration &&
      grabCampaignDiscountMatchesTarget(hit, {
        grabItemId: target.grabItemId,
        salePriceMajor: target.salePrice,
        regularPriceMajor: target.regularPrice,
        discountType,
      })

    if (matches && !grabCampaignShouldRefreshUpcomingStart(hit, indexed?.section)) {
      skipped += 1
      continue
    }

    const needsFixPriceRoundingMigration =
      !force &&
      grabCampaignNeedsFixPriceRoundingMigration(hit, {
        grabItemId: target.grabItemId,
        salePriceMajor: target.salePrice,
        regularPriceMajor: target.regularPrice,
        discountType,
      })

    if (needsFixPriceRoundingMigration && hit?.id) {
      const discount = primaryBody.discount
      if (discount && typeof discount === 'object') {
        try {
          await updateGrabCampaignDiscountOnly(String(hit.id), discount as Record<string, unknown>)
          campaignDiscountMigrated += 1
          updated += 1
          continue
        } catch (e) {
          console.warn('[grab-promo-campaign] fixprice_rounding_discount_put_failed', {
            merchantID,
            promoId: target.promoId,
            grabItemId: target.grabItemId,
            error: formatGrabCampaignApiError(e),
          })
          try {
            const result = await replaceGrabCampaign({
              existingId: String(hit.id),
              body: buildBody({
                leadMinutes: GRAB_CAMPAIGN_EXTENDED_START_LEAD_MINUTES,
                discountType: 'fixPrice',
              }),
            })
            if (result.usedFallback) campaignFallbackUsed += 1
            campaignDiscountMigrated += 1
            updated += 1
            continue
          } catch (e2) {
            console.warn('[grab-promo-campaign] fixprice_rounding_replace_failed', {
              merchantID,
              promoId: target.promoId,
              grabItemId: target.grabItemId,
              error: formatGrabCampaignApiError(e2),
            })
          }
        }
      }
    }

    try {
      const result = await upsertGrabPromoCampaignForTarget({
        existingId: hit?.id ? String(hit.id) : undefined,
        existingRow: hit,
        campaignSection: indexed?.section,
        forceReplace: force,
        migrateDiscountType: migrateDiscountType || needsTypeMigration,
        buildBody: (opts) => buildBody(opts),
        initialLeadMinutes: campaignLeadMinutes,
      })
      if (result.usedFallback) campaignFallbackUsed += 1
      if (
        (needsTypeMigration || needsFixPriceRoundingMigration) &&
        (result.mode === 'updated' || result.mode === 'replaced')
      ) {
        campaignDiscountMigrated += 1
      }
      if (result.mode === 'updated') updated += 1
      else if (result.mode === 'replaced') updated += 1
      else created += 1
    } catch (e) {
      const needsFixPriceCampaign =
        discountType === 'fixPrice' &&
        hit?.id &&
        (needsFixPriceRoundingMigration ||
          grabCampaignNeedsDiscountTypeMigration(hit, discountType))
      if (needsFixPriceCampaign) {
        try {
          const result = await replaceGrabCampaign({
            existingId: String(hit.id),
            body: buildBody({
              leadMinutes: GRAB_CAMPAIGN_EXTENDED_START_LEAD_MINUTES,
              discountType: 'fixPrice',
            }),
          })
          if (result.usedFallback) campaignFallbackUsed += 1
          campaignDiscountMigrated += 1
          updated += 1
          continue
        } catch (e2) {
          console.warn('[grab-promo-campaign] fixprice_upsert_replace_failed', {
            merchantID,
            promoId: target.promoId,
            grabItemId: target.grabItemId,
            error: formatGrabCampaignApiError(e2),
          })
        }
      }
      skipped += 1
      const errorCode = classifyGrabCampaignApiError(e)
      const errorMessage = formatGrabCampaignApiError(e)
      campaignErrors.push({
        promoId: target.promoId,
        grabItemId: target.grabItemId,
        error: errorMessage,
        errorCode,
      })
      console.warn('[grab-promo-campaign] upsert_failed', {
        merchantID,
        promoId: target.promoId,
        grabItemId: target.grabItemId,
        ...extractCampaignTimeDebug(primaryBody),
        errorCode,
        error: errorMessage,
      })
    }
  }

  let deleted = 0
  for (const row of existing) {
    const name = String(row.name ?? '').trim()
    if (!name.startsWith(CAMPAIGN_NAME_PREFIX)) continue
    const prefix = name.split(' ')[0]
    if (keepNames.has(prefix)) continue
    const id = String(row.id ?? '').trim()
    if (!id) continue
    try {
      await grabJsonRequest({
        path: `/partner/v1/campaigns/${encodeURIComponent(id)}`,
        method: 'DELETE',
        expectNoContentOk: true,
      })
      deleted += 1
    } catch (e) {
      console.warn('[grab-promo-campaign] delete_stale_failed', { merchantID, id, error: String(e) })
    }
  }

  const menuPushAfter = await pushGrabPromoCutPriceMenuRecords({ merchantID, targets })

  return {
    created,
    updated,
    skipped,
    deleted,
    targets: targets.length,
    menuRecordsPushed: menuPushBefore.pushed + menuPushAfter.pushed,
    menuRecordsFailed: menuPushBefore.failed + menuPushAfter.failed,
    campaignErrors,
    campaignFallbackUsed,
    campaignDiscountMigrated,
  }
}

/** 메뉴 빌드용: promo_id → 정가·할인가 (Grab 메뉴 item price = 정가) */
export async function loadGrabPromoCutPriceByPromoId(): Promise<
  Map<
    number,
    {
      salePrice: number
      regularPrice: number
      showCutPrice: boolean
    }
  >
> {
  const bundle = await loadPromoBundle()
  const out = new Map<number, { salePrice: number; regularPrice: number; showCutPrice: boolean }>()
  for (const target of collectGrabPromoCutPriceTargets(bundle, { immediateDisplay: true })) {
    out.set(target.promoId, {
      salePrice: target.salePrice,
      regularPrice: target.regularPrice,
      showCutPrice: true,
    })
  }
  return out
}
