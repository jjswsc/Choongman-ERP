import 'server-only'

import {
  getBangkokDateTimeString,
  getBangkokTodayDateString,
  parseBangkokWallClockToMs,
} from '@/lib/bangkok-time'
import { generateMemberPortalKbankQr } from '@/lib/member-portal-kbank-qr'
import { checkKbankQrStatus } from '@/lib/payments/kbank-client'
import {
  extractKbankPaymentTxnNo,
  extractKbankQrSessionTxnNo,
  isKbankInquiryPayloadApproved,
  isKbankPaymentTxnNo,
  isKbankQrSessionTxnNo,
} from '@/lib/payments/kbank-api-reference'
import { computePosPricing } from '@/lib/pos-pricing'
import { loadPosPricingAdjustmentsForStore } from '@/lib/pos-pricing-adjustments-server'
import { allocateNextPosOrderNo } from '@/lib/pos-order-no-server'
import { enqueueKitchenPrintJob } from '@/lib/pos-print-job-queue'
import { resolvePosOrderRoundForLineIds } from '@/lib/pos-order-rounds'
import { filterKitchenCartLinesForDineInAdd } from '@/lib/pos-kitchen-dine-in-delta'
import { enrichPosOrderRowForSaaS } from '@/lib/pos-saas-schema-compat'
import { coercePosOrderTypeForDb } from '@/lib/pos-sales-order-type-filter'
import { parsePosOrderItemsJson } from '@/lib/pos-order-item-map'
import { consolidatePosOrderLinesAfterMerge } from '@/lib/pos-dine-in-table-merge-rules'
import {
  appendPosOrderMergedAbsorbStamp,
  appendPosOrderMergedKeepStamp,
} from '@/lib/pos-order-merge'
import {
  memoAlreadyAbsorbedOrder,
  posOrderOpenPaymentSum,
  qrTableNamesMatch,
  remapAbsorbedPosOrderLine,
  resolveQrBillAttach,
  type QrBillAttachCandidate,
} from '@/lib/qr-table-bill-attach'
import { isQrBuffetPackageKitchenSkipLine } from '@/lib/pos-qr-buffet-entry'
import { resolvePosMenuDescriptionForChannel } from '@/lib/pos-menu-display-description'
import { parsePosMenuI18nMap } from '@/lib/pos-menu-guest-i18n'
import {
  attachQrGuestOptionGroupNames,
  collectQrGuestNameI18n,
  normalizeQrGuestOptionKey,
} from '@/lib/qr-table-guest-option-label'
import { normalizePromotionCategoryMain, normalizePromotionSubcategory, posMainCategoryTabRank, PROMOTION_MAIN_CATEGORY } from '@/lib/pos-promo-constants'
import { readPosCategoryTabOrder } from '@/lib/pos-category-tab-order-server'
import { resolvePosCatalogTenantScope } from '@/lib/pos-catalog-tenant-scope'
import {
  isPosMenuScopeCompatibilityModeEnabled,
  shouldMenuBeVisibleForStore,
} from '@/lib/pos-menu-store-scope'
import { loadStoreCodesByMenuIds } from '@/lib/pos-promo-mirror-scope-server'
import type { PosCategoryTabOrder } from '@/lib/pos-category-tab-order'
import {
  formatQrBillPayAmountEq,
  resolveQrBillPayPendingReuse,
  resolveQrBillPaySettlement,
} from '@/lib/qr-table-bill-pay'
import {
  type QrGuestMenuOption,
  qrGuestBanbanUnitPrice,
  resolveQrGuestLineOption,
} from '@/lib/qr-table-guest-menu'
import {
  parseQrPromoPicks,
  resolveQrSetOrderSnapshot,
  type QrGuestPromoCompose,
  type QrGuestPromoLine,
} from '@/lib/qr-table-promo'
import { isBanbanMenu, overlayBanbanFlavorMenuIds } from '@/lib/pos-banban-utils'
import { loadStoreBanbanFlavorSoldOut } from '@/lib/pos-banban-flavor-store-sold-out-server'
import { loadStoreMenuSoldOutMap, isMenuSoldOutForStore } from '@/lib/pos-menu-store-sold-out-server'
import { isMenuUnavailableDueToPartSoldOut } from '@/lib/pos-option-step-store-sold-out'
import { isOptionStepSoldOutForStore, loadStoreOptionStepSoldOut } from '@/lib/pos-option-step-store-sold-out-server'
import { resolveKbankRuntimeForStoreCode, resolveTenantIdForStoreCode } from '@/lib/tenant-integration-resolve'
import { loadMemberTenantId } from '@/lib/member-portal-tenant-scope'
import { ensurePosOrderLoyaltyApplied } from '@/lib/members-server'
import { resolveSaasTenantScope } from '@/lib/saas-tenant-scope'
import { selectFilterOptionalTenant, storeRowFilter, upsertRowsTenantStore } from '@/lib/saas-store-conflict'
import { supabaseInsertWithPgrst204Fallback } from '@/lib/supabase-pgrst204-retry'
import {
  supabaseSelect,
  supabaseSelectFilter,
  supabaseUpdateByFilter,
  supabaseUpdateByFilterReturning,
  supabaseUpsert,
  supabaseDeleteByFilter,
  supabaseInsert,
} from '@/lib/supabase-server'
import {
  deriveQrTableJoinSecret,
  generateQrSessionSecret,
  generateQrTableTokenValue,
  hashQrSessionSecret,
  parseQrSessionSecretHashes,
  serializeQrSessionSecretHashes,
  verifyQrSessionSecret,
} from '@/lib/qr-table-session-auth'
import { QR_TABLE_MAX_GUEST_DEVICE_HASHES } from '@/lib/qr-table-session-secret-hashes'
import {
  mergeQrCartItemsForCasWrite,
  qrCartItemsAlreadyContainLines,
  resolveQrCartCasBaseRow,
} from '@/lib/qr-table-cart-write'
import type { ServerTiming } from '@/lib/server-timing'
import {
  QR_TABLE_CREATED_BY_PREFIX,
  buffetTierDisplayName,
  defaultQrOrderStoreSettings,
  isQrTableCreatedBy,
  markNewlyPrepaidQrExtraLines,
  mergeQrHiddenMenuIds,
  normalizeQrHiddenMenuIds,
  parseQrTableSessionIdFromCreatedBy,
  type QrBuffetTier,
  normalizeQrGuestHomeCategoryImageUrls,
  type QrCartLineInput,
  type QrOrderMode,
  type QrOrderStoreSettings,
  type QrPaymentMode,
  type QrResolvedPaymentMode,
  type QrSessionStatus,
  type QrTableSession,
  type QrTableToken,
} from '@/lib/qr-table-types'

type DbSettings = {
  store_code?: string
  enabled?: boolean
  mode?: string
  entry_payment_mode?: string
  extras_payment_mode?: string
  guest_bill_pay_enabled?: boolean
  require_staff_open?: boolean
  max_open_minutes?: number
  allow_reorder_after_paid?: boolean
  print_logo_url?: string | null
  print_brand_color?: string | null
  print_accent_color?: string | null
  print_brand_line?: string | null
  guest_home_hero_banner_url?: string | null
  guest_home_new_menu_banner_url?: string | null
  guest_home_featured_menu_ids?: unknown
  guest_home_new_menu_ids?: unknown
  guest_home_category_image_urls?: unknown
  hidden_menu_ids?: unknown
}

type DbTier = {
  id?: number
  store_code?: string
  code?: string
  name_th?: string
  name_en?: string
  name_ko?: string
  price_per_person?: number | string
  sort_order?: number
  active?: boolean
  valid_from?: string | null
  valid_to?: string | null
}

type DbSession = {
  id?: number
  store_code?: string
  table_name?: string
  token_id?: number | null
  status?: string
  guest_count?: number
  tier_id?: number | null
  tier_price_snapshot?: number | string
  entry_total?: number | string
  entry_payment_mode_resolved?: string
  extras_payment_mode_resolved?: string
  entry_paid?: boolean
  entry_paid_at?: string | null
  entry_payment_channel?: string | null
  pos_order_id?: number | null
  session_secret_hash?: string
  opened_by?: string
  pending_entry_partner_txn_id?: string | null
  pending_extras_partner_txn_id?: string | null
  pending_extras_amount?: number | string | null
  pending_bill_partner_txn_id?: string | null
  pending_bill_amount?: number | string | null
  staff_call_at?: string | null
  staff_call_note?: string | null
  closed_at?: string | null
  created_at?: string
  updated_at?: string
}

type DbToken = {
  id?: number
  store_code?: string
  table_name?: string
  token?: string
  active?: boolean
}

type DbMenu = {
  id?: number
  code?: string
  name?: string
  category?: string
  category_main?: string
  price?: number | string
  image?: string | null
  image_url?: string | null
  is_active?: boolean
  sell_hall?: boolean
  sold_out_date?: string | null
  description_default?: string | null
  description_table?: string | null
  name_i18n?: unknown
  description_i18n?: unknown
  kitchen_printer?: number | null
  sort_order?: number | null
  is_banban?: boolean
  banban_flavor_menu_ids?: unknown
  option_selection_groups?: unknown
  option_selection_config?: unknown
  promo_id?: number | string | null
}

function asNum(v: unknown): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** 손님 테이블 PromptPay 발행 전 — 매장 설정으로 일시 중지 가능 */
async function assertGuestTableQrPayAllowed(storeCode: string): Promise<void> {
  const settings = await loadQrOrderStoreSettings(storeCode)
  if (settings.guestBillPayEnabled === false) throw new Error('guest_pay_disabled')
}

function mapSettings(row: DbSettings | null | undefined, storeCode: string): QrOrderStoreSettings {
  if (!row) return defaultQrOrderStoreSettings(storeCode)
  const mode = String(row.mode || 'buffet') as QrOrderMode
  const entry = String(row.entry_payment_mode || 'postpay') as QrPaymentMode
  const extras = String(row.extras_payment_mode || 'postpay') as QrPaymentMode
  return {
    storeCode: String(row.store_code || storeCode).trim(),
    enabled: Boolean(row.enabled),
    mode: mode === 'a_la_carte' || mode === 'both' ? mode : 'buffet',
    entryPaymentMode: entry === 'prepay' || entry === 'guest_choice' ? entry : 'postpay',
    extrasPaymentMode: extras === 'prepay' || extras === 'guest_choice' ? extras : 'postpay',
    /** 컬럼 미배포·null 이면 기존과 같이 허용 */
    guestBillPayEnabled: row.guest_bill_pay_enabled !== false,
    requireStaffOpen: row.require_staff_open !== false,
    maxOpenMinutes: Math.max(30, Math.floor(asNum(row.max_open_minutes) || 720)),
    allowReorderAfterPaid: Boolean(row.allow_reorder_after_paid),
    printLogoUrl: String(row.print_logo_url || '').trim(),
    printBrandColor: String(row.print_brand_color || '').trim() || '#b45309',
    printAccentColor: String(row.print_accent_color || '').trim() || '#faf7f2',
    printBrandLine: String(row.print_brand_line || '').trim(),
    guestHomeHeroBannerUrl: String(row.guest_home_hero_banner_url || '').trim(),
    guestHomeNewMenuBannerUrl: String(row.guest_home_new_menu_banner_url || '').trim(),
    guestHomeFeaturedMenuIds: normalizeQrHiddenMenuIds(row.guest_home_featured_menu_ids),
    guestHomeNewMenuIds: normalizeQrHiddenMenuIds(row.guest_home_new_menu_ids),
    guestHomeCategoryImageUrls: normalizeQrGuestHomeCategoryImageUrls(row.guest_home_category_image_urls),
    hiddenMenuIds: normalizeQrHiddenMenuIds(row.hidden_menu_ids),
  }
}

function isMissingHiddenMenuIdsColumnError(e: unknown): boolean {
  const msg = String(e instanceof Error ? e.message : e || '').toLowerCase()
  return msg.includes('hidden_menu_ids')
}

function isMissingGuestHomeBannerColumnError(e: unknown): boolean {
  const msg = String(e instanceof Error ? e.message : e || '').toLowerCase()
  return (
    msg.includes('guest_home_hero_banner_url') ||
    msg.includes('guest_home_new_menu_banner_url') ||
    msg.includes('guest_home_featured_menu_ids') ||
    msg.includes('guest_home_new_menu_ids') ||
    msg.includes('guest_home_category_image_urls')
  )
}

function mapTier(row: DbTier, includedMenuIds?: number[], extraMenuIds?: number[]): QrBuffetTier {
  return {
    id: Number(row.id || 0),
    storeCode: String(row.store_code || '').trim(),
    code: String(row.code || '').trim(),
    nameTh: String(row.name_th || ''),
    nameEn: String(row.name_en || ''),
    nameKo: String(row.name_ko || ''),
    pricePerPerson: asNum(row.price_per_person),
    sortOrder: Math.floor(asNum(row.sort_order)),
    active: row.active !== false,
    validFrom: row.valid_from ?? null,
    validTo: row.valid_to ?? null,
    includedMenuIds,
    extraMenuIds,
  }
}

function mapSession(row: DbSession): QrTableSession {
  return {
    id: Number(row.id || 0),
    storeCode: String(row.store_code || '').trim(),
    tableName: String(row.table_name || '').trim(),
    tokenId: row.token_id != null ? Number(row.token_id) : null,
    status: String(row.status || 'awaiting_entry') as QrSessionStatus,
    guestCount: Math.max(1, Math.floor(asNum(row.guest_count) || 1)),
    tierId: row.tier_id != null ? Number(row.tier_id) : null,
    tierPriceSnapshot: asNum(row.tier_price_snapshot),
    entryTotal: asNum(row.entry_total),
    entryPaymentModeResolved: (String(row.entry_payment_mode_resolved || 'postpay') === 'prepay'
      ? 'prepay'
      : 'postpay') as QrResolvedPaymentMode,
    extrasPaymentModeResolved: (String(row.extras_payment_mode_resolved || 'postpay') === 'prepay'
      ? 'prepay'
      : 'postpay') as QrResolvedPaymentMode,
    entryPaid: Boolean(row.entry_paid),
    entryPaidAt: row.entry_paid_at ? String(row.entry_paid_at) : null,
    entryPaymentChannel:
      row.entry_payment_channel === 'qr' || row.entry_payment_channel === 'pos'
        ? row.entry_payment_channel
        : null,
    posOrderId: row.pos_order_id != null ? Number(row.pos_order_id) : null,
    openedBy: String(row.opened_by || 'guest_qr'),
    staffCallAt: row.staff_call_at ? String(row.staff_call_at) : null,
    staffCallNote: row.staff_call_note ? String(row.staff_call_note) : null,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  }
}

function mapToken(row: DbToken, origin?: string): QrTableToken {
  const token = String(row.token || '')
  return {
    id: Number(row.id || 0),
    storeCode: String(row.store_code || '').trim(),
    tableName: String(row.table_name || '').trim(),
    token,
    active: row.active !== false,
    publicUrl: origin && token ? `${origin.replace(/\/$/, '')}/t/${token}` : undefined,
  }
}

function resolvePaymentChoice(
  storeMode: QrPaymentMode,
  guestChoice?: string | null
): QrResolvedPaymentMode {
  if (storeMode === 'prepay') return 'prepay'
  if (storeMode === 'postpay') return 'postpay'
  const g = String(guestChoice || '').trim().toLowerCase()
  return g === 'prepay' ? 'prepay' : 'postpay'
}

function tierValidToday(tier: DbTier, today: string): boolean {
  if (tier.active === false) return false
  const from = String(tier.valid_from || '').trim()
  const to = String(tier.valid_to || '').trim()
  if (from && today < from) return false
  if (to && today > to) return false
  return true
}

function parseItemsJson(raw: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(raw)) return raw as Array<Record<string, unknown>>
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown
      if (Array.isArray(parsed)) return parsed as Array<Record<string, unknown>>
    } catch {
      /* ignore */
    }
  }
  return []
}

function lineQty(it: Record<string, unknown>): number {
  return Math.max(0, asNum(it.qty ?? it.quantity ?? 0))
}

function lineUnitPrice(it: Record<string, unknown>): number {
  return asNum(it.price ?? it.unitPrice ?? 0)
}

function computeItemsSubtotal(items: Array<Record<string, unknown>>): number {
  return items.reduce((sum, it) => sum + lineQty(it) * lineUnitPrice(it), 0)
}

const QR_PRICING_ADJ_CACHE_MS = 60_000
const qrPricingAdjCache = new Map<string, { at: number; adj: Awaited<ReturnType<typeof loadPosPricingAdjustmentsForStore>> }>()

/** 손님 메뉴/제출 경로에서 같은 isolate 내 짧은 재사용 — 히든메뉴 반영 지연 최대 ~15s */
const QR_STORE_SETTINGS_CACHE_MS = 15_000
const qrStoreSettingsCache = new Map<string, { at: number; settings: QrOrderStoreSettings }>()

function invalidateQrStoreSettingsCache(storeCode?: string) {
  const code = String(storeCode || '').trim()
  if (!code) {
    qrStoreSettingsCache.clear()
    return
  }
  qrStoreSettingsCache.delete(code)
}

/** 매장 봉사료·VAT·반올림을 POS와 같게 적용 (첫 체크빌 금액 어긋남 방지) */
async function computeQrTableOrderFinancials(storeCode: string, items: Array<Record<string, unknown>>) {
  const subtotal = computeItemsSubtotal(items)
  const code = String(storeCode || '').trim()
  const now = Date.now()
  const hit = qrPricingAdjCache.get(code)
  const adjustments =
    hit && now - hit.at < QR_PRICING_ADJ_CACHE_MS
      ? hit.adj
      : await loadPosPricingAdjustmentsForStore(code).then((adj) => {
          qrPricingAdjCache.set(code, { at: Date.now(), adj })
          return adj
        })
  const pricing = computePosPricing({
    subtotal,
    discountAmt: 0,
    deliveryFee: 0,
    packagingFee: 0,
    adjustments,
  })
  return { subtotal, pricing }
}

export async function loadQrOrderStoreSettings(
  storeCode: string,
  tenantId?: string | null
): Promise<QrOrderStoreSettings> {
  const code = String(storeCode || '').trim()
  if (!code) return defaultQrOrderStoreSettings('')
  // 손님 경로(tenantId 없음)만 짧은 TTL 캐시 — 관리자 명시 tenant 조회는 항상 최신
  if (!tenantId) {
    const hit = qrStoreSettingsCache.get(code)
    if (hit && Date.now() - hit.at < QR_STORE_SETTINGS_CACHE_MS) return hit.settings
  }
  const tenantScope = await resolveSaasTenantScope({
    auth: tenantId ? { tenantId } : null,
    storeCode: code,
  })
  const rows = (await supabaseSelectFilter(
    'pos_qr_order_store_settings',
    storeRowFilter('store_code', code, tenantScope, 'pos_qr_order_store_settings'),
    { limit: 1 }
  )) as DbSettings[]
  const settings = mapSettings(rows?.[0], code)
  qrStoreSettingsCache.set(code, { at: Date.now(), settings })
  return settings
}

export async function upsertQrOrderStoreSettings(
  settings: QrOrderStoreSettings,
  tenantId?: string | null
): Promise<QrOrderStoreSettings> {
  const storeCode = String(settings.storeCode || '').trim()
  if (!storeCode) throw new Error('store_required')
  const tenantScope = await resolveSaasTenantScope({
    auth: tenantId ? { tenantId } : null,
    storeCode,
  })
  const now = getBangkokDateTimeString()
  const row: Record<string, unknown> = {
    store_code: storeCode,
    enabled: Boolean(settings.enabled),
    mode: settings.mode,
    entry_payment_mode: settings.entryPaymentMode,
    extras_payment_mode: settings.extrasPaymentMode,
    guest_bill_pay_enabled: settings.guestBillPayEnabled !== false,
    require_staff_open: Boolean(settings.requireStaffOpen),
    max_open_minutes: Math.max(30, Math.floor(settings.maxOpenMinutes || 720)),
    allow_reorder_after_paid: Boolean(settings.allowReorderAfterPaid),
    print_logo_url: String(settings.printLogoUrl || '').trim() || null,
    print_brand_color: String(settings.printBrandColor || '').trim() || null,
    print_accent_color: String(settings.printAccentColor || '').trim() || null,
    print_brand_line: String(settings.printBrandLine || '').trim() || null,
    guest_home_hero_banner_url: String(settings.guestHomeHeroBannerUrl || '').trim() || null,
    guest_home_new_menu_banner_url: String(settings.guestHomeNewMenuBannerUrl || '').trim() || null,
    updated_at: now,
  }
  const featuredMenuIds =
    settings.guestHomeFeaturedMenuIds !== undefined
      ? normalizeQrHiddenMenuIds(settings.guestHomeFeaturedMenuIds)
      : undefined
  const newMenuIds =
    settings.guestHomeNewMenuIds !== undefined
      ? normalizeQrHiddenMenuIds(settings.guestHomeNewMenuIds)
      : undefined
  if (featuredMenuIds !== undefined) row.guest_home_featured_menu_ids = featuredMenuIds
  if (newMenuIds !== undefined) row.guest_home_new_menu_ids = newMenuIds
  const categoryImageUrls =
    settings.guestHomeCategoryImageUrls !== undefined
      ? normalizeQrGuestHomeCategoryImageUrls(settings.guestHomeCategoryImageUrls)
      : undefined
  if (categoryImageUrls !== undefined) row.guest_home_category_image_urls = categoryImageUrls
  const hiddenMenuIds =
    settings.hiddenMenuIds !== undefined ? normalizeQrHiddenMenuIds(settings.hiddenMenuIds) : undefined
  if (hiddenMenuIds !== undefined) row.hidden_menu_ids = hiddenMenuIds
  try {
    await upsertRowsTenantStore('pos_qr_order_store_settings', 'store_code', [row], tenantScope)
  } catch (e) {
    if (isMissingGuestHomeBannerColumnError(e)) {
      const hasGuestHomePayload =
        Boolean(String(settings.guestHomeHeroBannerUrl || '').trim()) ||
        Boolean(String(settings.guestHomeNewMenuBannerUrl || '').trim()) ||
        (featuredMenuIds && featuredMenuIds.length > 0) ||
        (newMenuIds && newMenuIds.length > 0) ||
        (categoryImageUrls && Object.keys(categoryImageUrls).length > 0)
      if (hasGuestHomePayload) throw new Error('guest_home_banners_schema_missing')
      delete row.guest_home_hero_banner_url
      delete row.guest_home_new_menu_banner_url
      delete row.guest_home_featured_menu_ids
      delete row.guest_home_new_menu_ids
      delete row.guest_home_category_image_urls
      try {
        await upsertRowsTenantStore('pos_qr_order_store_settings', 'store_code', [row], tenantScope)
      } catch (e2) {
        if (!('hidden_menu_ids' in row) || !isMissingHiddenMenuIdsColumnError(e2)) throw e2
        if (hiddenMenuIds && hiddenMenuIds.length > 0) throw new Error('hidden_menu_ids_schema_missing')
        delete row.hidden_menu_ids
        await upsertRowsTenantStore('pos_qr_order_store_settings', 'store_code', [row], tenantScope)
      }
      invalidateQrStoreSettingsCache(storeCode)
      return loadQrOrderStoreSettings(storeCode, tenantId)
    }
    if (!('hidden_menu_ids' in row) || !isMissingHiddenMenuIdsColumnError(e)) throw e
    if (hiddenMenuIds && hiddenMenuIds.length > 0) throw new Error('hidden_menu_ids_schema_missing')
    delete row.hidden_menu_ids
    await upsertRowsTenantStore('pos_qr_order_store_settings', 'store_code', [row], tenantScope)
  }
  invalidateQrStoreSettingsCache(storeCode)
  return loadQrOrderStoreSettings(storeCode, tenantId)
}

type QrMultiStoreApplyResult = {
  updated: string[]
  unchanged: string[]
  failed: Array<{ storeCode: string; message: string }>
}

async function applyQrSettingsToStores(
  storeCodes: string[],
  patchOne: (cur: QrOrderStoreSettings, storeCode: string) => {
    next: QrOrderStoreSettings
    changed: boolean
  },
  tenantId?: string | null
): Promise<QrMultiStoreApplyResult> {
  const codes = [...new Set(storeCodes.map((c) => String(c || '').trim()).filter(Boolean))].slice(0, 300)
  const updated: string[] = []
  const unchanged: string[] = []
  const failed: Array<{ storeCode: string; message: string }> = []
  const runOne = async (storeCode: string) => {
    try {
      const cur = await loadQrOrderStoreSettings(storeCode, tenantId)
      const { next, changed } = patchOne(cur, storeCode)
      if (!changed) {
        unchanged.push(storeCode)
        return
      }
      await upsertQrOrderStoreSettings(next, tenantId)
      updated.push(storeCode)
    } catch (e) {
      failed.push({ storeCode, message: e instanceof Error ? e.message : String(e || 'error') })
    }
  }
  const CONCURRENCY = 4
  for (let i = 0; i < codes.length; i += CONCURRENCY) {
    await Promise.all(codes.slice(i, i + CONCURRENCY).map(runOne))
  }
  return { updated, unchanged, failed }
}

/** QR 숨김 메뉴를 여러 매장에 병합 적용 — 다른 설정은 그대로, 바뀌는 매장만 저장 */
export async function applyQrHiddenMenusToStores(
  params: { storeCodes: string[]; hideMenuIds: number[]; showMenuIds: number[] },
  tenantId?: string | null
): Promise<QrMultiStoreApplyResult> {
  return applyQrSettingsToStores(
    params.storeCodes,
    (cur, storeCode) => {
      const before = normalizeQrHiddenMenuIds(cur.hiddenMenuIds)
      const nextIds = mergeQrHiddenMenuIds(before, params.hideMenuIds, params.showMenuIds)
      return {
        changed: before.join(',') !== nextIds.join(','),
        next: { ...cur, storeCode, hiddenMenuIds: nextIds },
      }
    },
    tenantId
  )
}

/** 손님 QR 홈 대표·신메뉴 목록을 여러 매장에 동일 적용(덮어쓰기) */
export async function applyQrGuestHomeMenusToStores(
  params: {
    storeCodes: string[]
    guestHomeFeaturedMenuIds: number[]
    guestHomeNewMenuIds: number[]
  },
  tenantId?: string | null
): Promise<QrMultiStoreApplyResult> {
  const featured = normalizeQrHiddenMenuIds(params.guestHomeFeaturedMenuIds)
  const neu = normalizeQrHiddenMenuIds(params.guestHomeNewMenuIds)
  const featuredKey = featured.join(',')
  const newKey = neu.join(',')
  return applyQrSettingsToStores(
    params.storeCodes,
    (cur, storeCode) => {
      const beforeF = normalizeQrHiddenMenuIds(cur.guestHomeFeaturedMenuIds).join(',')
      const beforeN = normalizeQrHiddenMenuIds(cur.guestHomeNewMenuIds).join(',')
      return {
        changed: beforeF !== featuredKey || beforeN !== newKey,
        next: {
          ...cur,
          storeCode,
          guestHomeFeaturedMenuIds: featured,
          guestHomeNewMenuIds: neu,
        },
      }
    },
    tenantId
  )
}

function categoryImageUrlsKey(raw: unknown): string {
  const map = normalizeQrGuestHomeCategoryImageUrls(raw)
  return Object.keys(map)
    .sort()
    .map((k) => `${k}=${map[k]}`)
    .join('\n')
}

/** 손님 QR 홈 카테고리 이미지를 여러 매장에 동일 적용(덮어쓰기) */
export async function applyQrGuestHomeCategoryImagesToStores(
  params: { storeCodes: string[]; guestHomeCategoryImageUrls: Record<string, string> },
  tenantId?: string | null
): Promise<QrMultiStoreApplyResult> {
  const urls = normalizeQrGuestHomeCategoryImageUrls(params.guestHomeCategoryImageUrls)
  const key = categoryImageUrlsKey(urls)
  return applyQrSettingsToStores(
    params.storeCodes,
    (cur, storeCode) => {
      return {
        changed: categoryImageUrlsKey(cur.guestHomeCategoryImageUrls) !== key,
        next: { ...cur, storeCode, guestHomeCategoryImageUrls: urls },
      }
    },
    tenantId
  )
}

export async function loadBuffetTiersForStore(
  storeCode: string,
  opts?: { includeInactive?: boolean; withMenus?: boolean }
): Promise<QrBuffetTier[]> {
  const code = String(storeCode || '').trim()
  if (!code) return []
  const today = getBangkokTodayDateString()
  const filter = opts?.includeInactive
    ? `store_code=eq.${encodeURIComponent(code)}`
    : `store_code=eq.${encodeURIComponent(code)}&active=eq.true`
  const rows = (await supabaseSelectFilter('pos_buffet_tiers', filter, {
    limit: 200,
    order: 'sort_order.asc,id.asc',
  })) as DbTier[]
  const tiers = (rows || []).filter((r) => opts?.includeInactive || tierValidToday(r, today))
  if (!opts?.withMenus || !tiers.length) return tiers.map((r) => mapTier(r))

  const ids = tiers.map((t) => Number(t.id || 0)).filter(Boolean)
  const menuRows = (await supabaseSelectFilter(
    'pos_buffet_tier_menus',
    `tier_id=in.(${ids.join(',')})`,
    { limit: 5000 }
  )) as Array<{ tier_id?: number; menu_id?: number }>
  const byTier = new Map<number, number[]>()
  for (const m of menuRows || []) {
    const tid = Number(m.tier_id || 0)
    const mid = Number(m.menu_id || 0)
    if (!tid || !mid) continue
    const arr = byTier.get(tid) || []
    arr.push(mid)
    byTier.set(tid, arr)
  }
  const extraByTier = new Map<number, number[]>()
  try {
    const extraRows = (await supabaseSelectFilter(
      'pos_buffet_tier_extra_menus',
      `tier_id=in.(${ids.join(',')})`,
      { limit: 5000 }
    )) as Array<{ tier_id?: number; menu_id?: number }>
    for (const m of extraRows || []) {
      const tid = Number(m.tier_id || 0)
      const mid = Number(m.menu_id || 0)
      if (!tid || !mid) continue
      const arr = extraByTier.get(tid) || []
      arr.push(mid)
      extraByTier.set(tid, arr)
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (!/pgrst205|pos_buffet_tier_extra_menus|could not find the table/i.test(msg)) throw e
  }
  return tiers.map((r) =>
    mapTier(r, byTier.get(Number(r.id || 0)) || [], extraByTier.get(Number(r.id || 0)) || [])
  )
}

export async function saveBuffetTier(input: {
  id?: number
  storeCode: string
  code: string
  nameTh?: string
  nameEn?: string
  nameKo?: string
  pricePerPerson: number
  sortOrder?: number
  active?: boolean
  validFrom?: string | null
  validTo?: string | null
  includedMenuIds?: number[]
  extraMenuIds?: number[]
}): Promise<QrBuffetTier> {
  const storeCode = String(input.storeCode || '').trim()
  const code = String(input.code || '').trim().toUpperCase()
  if (!storeCode || !code) throw new Error('tier_required')
  const now = getBangkokDateTimeString()
  const payload = {
    store_code: storeCode,
    code,
    name_th: String(input.nameTh || ''),
    name_en: String(input.nameEn || ''),
    name_ko: String(input.nameKo || ''),
    price_per_person: Math.max(0, asNum(input.pricePerPerson)),
    sort_order: Math.floor(asNum(input.sortOrder)),
    active: input.active !== false,
    valid_from: input.validFrom || null,
    valid_to: input.validTo || null,
    updated_at: now,
  }

  let tierId = Number(input.id || 0)
  if (tierId > 0) {
    await supabaseUpdateByFilter('pos_buffet_tiers', `id=eq.${tierId}`, payload)
  } else {
    const inserted = (await supabaseInsertWithPgrst204Fallback(
      'pos_buffet_tiers',
      { ...payload, created_at: now },
      'posBuffetTierInsert'
    )) as DbTier[]
    tierId = Number(inserted?.[0]?.id || 0)
    if (!tierId) throw new Error('tier_insert_failed')
  }

  if (Array.isArray(input.includedMenuIds)) {
    await supabaseDeleteByFilter('pos_buffet_tier_menus', `tier_id=eq.${tierId}`)
    const menuIds = [...new Set(input.includedMenuIds.map((x) => Math.floor(Number(x))).filter((x) => x > 0))]
    for (const menu_id of menuIds) {
      await supabaseInsert('pos_buffet_tier_menus', { tier_id: tierId, menu_id })
    }
    // 포함으로 고른 메뉴는 buffet_includable 자동 ON (메뉴 관리 이중 설정 불필요)
    if (menuIds.length > 0) {
      try {
        await supabaseUpdateByFilter(
          'pos_menus',
          `id=in.(${menuIds.join(',')})`,
          { buffet_includable: true }
        )
      } catch {
        // 컬럼 미배포 시 무시 — 티어 메뉴 연결만으로도 손님 앱 포함 동작
      }
    }
  }

  if (Array.isArray(input.extraMenuIds)) {
    const extraIds = [
      ...new Set(input.extraMenuIds.map((x) => Math.floor(Number(x))).filter((x) => x > 0)),
    ].filter((id) => !new Set(input.includedMenuIds || []).has(id))
    try {
      await supabaseDeleteByFilter('pos_buffet_tier_extra_menus', `tier_id=eq.${tierId}`)
      for (const menu_id of extraIds) {
        await supabaseInsert('pos_buffet_tier_extra_menus', { tier_id: tierId, menu_id })
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (!/pgrst205|pos_buffet_tier_extra_menus|could not find the table|column/i.test(msg)) throw e
    }
  }

  const tiers = await loadBuffetTiersForStore(storeCode, { includeInactive: true, withMenus: true })
  const found = tiers.find((t) => t.id === tierId)
  if (!found) throw new Error('tier_not_found')
  return found
}

export async function deleteBuffetTier(tierId: number): Promise<void> {
  const id = Math.floor(Number(tierId))
  if (!id) throw new Error('tier_required')
  await supabaseDeleteByFilter('pos_buffet_tiers', `id=eq.${id}`)
}

export async function findQrTokenByValue(token: string): Promise<QrTableToken | null> {
  const t = String(token || '').trim()
  if (!t) return null
  const rows = (await supabaseSelectFilter(
    'pos_table_qr_tokens',
    `token=eq.${encodeURIComponent(t)}&active=eq.true`,
    { limit: 1 }
  )) as DbToken[]
  const row = rows?.[0]
  return row ? mapToken(row) : null
}

export async function listQrTokensForStore(storeCode: string, origin?: string): Promise<QrTableToken[]> {
  const code = String(storeCode || '').trim()
  if (!code) return []
  const rows = (await supabaseSelectFilter(
    'pos_table_qr_tokens',
    `store_code=eq.${encodeURIComponent(code)}&active=eq.true`,
    { limit: 500, order: 'table_name.asc' }
  )) as DbToken[]
  return (rows || []).map((r) => mapToken(r, origin))
}

export async function ensureQrTokensForTables(params: {
  storeCode: string
  tableNames: string[]
  origin?: string
}): Promise<QrTableToken[]> {
  const storeCode = String(params.storeCode || '').trim()
  if (!storeCode) throw new Error('store_required')
  const names = [...new Set((params.tableNames || []).map((n) => String(n || '').trim()).filter(Boolean))]
  const existing = await listQrTokensForStore(storeCode, params.origin)
  const byName = new Map(existing.map((t) => [t.tableName, t]))
  const now = getBangkokDateTimeString()
  for (const tableName of names) {
    if (byName.has(tableName)) continue
    const token = generateQrTableTokenValue()
    const inserted = (await supabaseInsertWithPgrst204Fallback(
      'pos_table_qr_tokens',
      {
        store_code: storeCode,
        table_name: tableName,
        token,
        active: true,
        created_at: now,
        updated_at: now,
      },
      'posTableQrTokenInsert'
    )) as DbToken[]
    const row = inserted?.[0]
    if (row) byName.set(tableName, mapToken(row, params.origin))
  }
  return [...byName.values()].sort((a, b) => a.tableName.localeCompare(b.tableName))
}

export async function rotateQrToken(params: {
  storeCode: string
  tableName: string
  origin?: string
}): Promise<QrTableToken> {
  const storeCode = String(params.storeCode || '').trim()
  const tableName = String(params.tableName || '').trim()
  if (!storeCode || !tableName) throw new Error('table_required')
  const now = getBangkokDateTimeString()
  await supabaseUpdateByFilter(
    'pos_table_qr_tokens',
    `store_code=eq.${encodeURIComponent(storeCode)}&table_name=eq.${encodeURIComponent(tableName)}&active=eq.true`,
    { active: false, rotated_at: now, updated_at: now }
  )
  const token = generateQrTableTokenValue()
  const inserted = (await supabaseInsertWithPgrst204Fallback(
    'pos_table_qr_tokens',
    {
      store_code: storeCode,
      table_name: tableName,
      token,
      active: true,
      created_at: now,
      updated_at: now,
    },
    'posTableQrTokenRotate'
  )) as DbToken[]
  const row = inserted?.[0]
  if (!row) throw new Error('token_rotate_failed')
  return mapToken(row, params.origin)
}

export async function loadSessionById(sessionId: number): Promise<(QrTableSession & { secretHash: string }) | null> {
  const id = Math.floor(Number(sessionId))
  if (!id) return null
  const rows = (await supabaseSelectFilter('pos_qr_table_sessions', `id=eq.${id}`, {
    limit: 1,
  })) as DbSession[]
  const row = rows?.[0]
  if (!row?.id) return null
  return { ...mapSession(row), secretHash: String(row.session_secret_hash || '') }
}

export async function loadActiveSessionForTable(
  storeCode: string,
  tableName: string
): Promise<QrTableSession | null> {
  const code = String(storeCode || '').trim()
  const table = String(tableName || '').trim()
  if (!code || !table) return null
  const rows = (await supabaseSelectFilter(
    'pos_qr_table_sessions',
    `store_code=eq.${encodeURIComponent(code)}&table_name=eq.${encodeURIComponent(table)}&status=in.(awaiting_entry,active)`,
    { limit: 1, order: 'id.desc' }
  )) as DbSession[]
  const exact = rows?.[0]
  if (exact) return expireSessionIfStale(mapSession(exact))
  const loose = (await supabaseSelectFilter(
    'pos_qr_table_sessions',
    `store_code=eq.${encodeURIComponent(code)}&status=in.(awaiting_entry,active)`,
    { limit: 40, order: 'id.desc' }
  )) as DbSession[]
  const hit = (loose || []).find((row) => qrTableNamesMatch(row.table_name, table))
  if (!hit) return null
  return expireSessionIfStale(mapSession(hit))
}

export async function requireQrGuestSession(
  sessionId: number,
  rawSecret: string
): Promise<QrTableSession> {
  const session = await loadSessionById(sessionId)
  if (!session) throw new Error('session_not_found')
  if (!verifyQrSessionSecret(rawSecret, session.secretHash)) throw new Error('session_forbidden')
  const live = await expireSessionIfStale(session)
  if (!live || live.status === 'closed' || live.status === 'expired') throw new Error('session_expired')
  return live
}

function sessionAgeMinutes(createdAt: string): number {
  const t = parseBangkokWallClockToMs(createdAt) ?? Date.parse(String(createdAt || ''))
  if (!Number.isFinite(t)) return 0
  return Math.max(0, (Date.now() - t) / 60000)
}

/** Soft-expire open sessions past max_open_minutes (lazy + cron). */
export async function expireSessionIfStale(session: QrTableSession): Promise<QrTableSession | null> {
  if (session.status === 'closed' || session.status === 'expired') return null
  try {
    // max_open_minutes 하한은 30분 — 그 안이면 설정 조회 없이 통과 (카트 제출 핫패스)
    if (sessionAgeMinutes(session.createdAt) < 30) return session
    const settings = await loadQrOrderStoreSettings(session.storeCode)
    const maxMin = Math.max(30, Math.floor(settings.maxOpenMinutes || 720))
    if (sessionAgeMinutes(session.createdAt) < maxMin) return session
    const now = getBangkokDateTimeString()
    await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${session.id}`, {
      status: 'expired',
      closed_at: now,
      updated_at: now,
      staff_call_at: null,
      staff_call_note: null,
    })
    return null
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (/pgrst205|schema_missing|pos_qr_table_sessions|could not find/i.test(msg)) return session
    console.error('expireSessionIfStale:', e)
    return session
  }
}

export async function expireStaleQrSessionsBatch(limit = 200): Promise<number> {
  const rows = (await supabaseSelectFilter(
    'pos_qr_table_sessions',
    `status=in.(awaiting_entry,active)`,
    { limit, order: 'id.asc', select: 'id,store_code,created_at,status,guest_count,tier_id,tier_price_snapshot,entry_total,entry_payment_mode_resolved,extras_payment_mode_resolved,entry_paid,entry_paid_at,entry_payment_channel,pos_order_id,opened_by,staff_call_at,staff_call_note,token_id,table_name,updated_at' }
  )) as DbSession[]
  let n = 0
  for (const row of rows || []) {
    const mapped = mapSession(row)
    const next = await expireSessionIfStale(mapped)
    if (!next) n += 1
  }
  return n
}

export async function syncQrSessionTableNameForOrder(params: {
  orderId: number
  targetTableName: string
}): Promise<void> {
  const orderId = Math.trunc(Number(params.orderId || 0))
  const table = String(params.targetTableName || '').trim()
  if (!orderId || !table) return
  try {
    const now = getBangkokDateTimeString()
    const rows = (await supabaseSelectFilter(
      'pos_qr_table_sessions',
      `pos_order_id=eq.${orderId}&status=in.(awaiting_entry,active)`,
      { limit: 20, select: 'id' }
    )) as Array<{ id?: number }>
    for (const r of rows || []) {
      const id = Number(r.id || 0)
      if (!id) continue
      await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${id}`, {
        table_name: table,
        updated_at: now,
      })
    }
  } catch (e) {
    console.error('syncQrSessionTableNameForOrder:', e)
  }
}

/**
 * 테이블 이동 대상에 QR만 열린 빈 주문이 있으면 그 QR 세션을 닫고 빈 주문을 취소한다.
 * 호출 전에 `isEmptyQrTableShellOrder`로 결제·품목이 없음을 확인해야 한다.
 */
export async function releaseEmptyQrShellOrdersForTableMove(shellOrderIds: number[]): Promise<void> {
  const nowIso = new Date().toISOString()
  for (const raw of shellOrderIds) {
    const id = Math.trunc(Number(raw || 0))
    if (!id) continue
    await closeQrTableSessionsForPosOrder({ orderId: id, reason: 'table_move' })
    await supabaseUpdateByFilter('pos_orders', `id=eq.${id}`, {
      status: 'cancelled',
      updated_at: nowIso,
    })
  }
}

/** Absorb 주문에 묶인 QR 세션은 종료. keep 주문 세션은 유지. */
export async function closeQrSessionsForAbsorbedOrder(absorbOrderId: number): Promise<void> {
  const orderId = Math.trunc(Number(absorbOrderId || 0))
  if (!orderId) return
  try {
    await closeQrTableSessionsForPosOrder({ orderId, reason: 'merged' })
  } catch (e) {
    console.error('closeQrSessionsForAbsorbedOrder:', e)
  }
}

export async function requestStaffCall(params: {
  session: QrTableSession
  note?: string
}): Promise<QrTableSession> {
  if (params.session.status !== 'active' && params.session.status !== 'awaiting_entry') {
    throw new Error('session_closed')
  }
  const now = getBangkokDateTimeString()
  const note = String(params.note || '').trim().slice(0, 120)
  await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${params.session.id}`, {
    staff_call_at: now,
    staff_call_note: note || null,
    updated_at: now,
  })
  const next = await loadSessionById(params.session.id)
  if (!next) throw new Error('session_not_found')
  return next
}

export async function ackStaffCall(sessionId: number): Promise<QrTableSession> {
  const id = Math.trunc(Number(sessionId || 0))
  if (!id) throw new Error('session_not_found')
  const now = getBangkokDateTimeString()
  await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${id}`, {
    staff_call_at: null,
    staff_call_note: null,
    updated_at: now,
  })
  const next = await loadSessionById(id)
  if (!next) throw new Error('session_not_found')
  return next
}

export type QrFloorSessionHint = {
  tableName: string
  status: QrSessionStatus
  entryPaid: boolean
  staffCallAt: string | null
  staffCallNote: string | null
  posOrderId: number | null
}

const qrPayReconcileAt = new Map<number, number>()
const QR_PAY_RECONCILE_GAP_MS = 25_000
const QR_PAY_RECONCILE_MAX = 2
const QR_PAY_RECONCILE_TIMEOUT_MS = 4_000

function sessionHasPendingQrPay(row: DbSession): boolean {
  if (String(row.pending_bill_partner_txn_id || '').trim() && asNum(row.pending_bill_amount) >= 1) return true
  if (String(row.pending_extras_partner_txn_id || '').trim() && asNum(row.pending_extras_amount) >= 1) {
    return true
  }
  if (String(row.pending_entry_partner_txn_id || '').trim() && row.entry_paid !== true) return true
  return false
}

/** 손님 폰이 QR을 닫아도, 켜진 POS 홀 조회가 입금을 확인해 테이블을 닫는다. */
async function reconcilePendingQrPays(rows: DbSession[]): Promise<Set<number>> {
  const closed = new Set<number>()
  const now = Date.now()
  const due: DbSession[] = []
  for (const row of rows) {
    const id = Math.floor(Number(row.id || 0))
    if (!id || !sessionHasPendingQrPay(row)) continue
    const last = qrPayReconcileAt.get(id) || 0
    if (now - last < QR_PAY_RECONCILE_GAP_MS) continue
    qrPayReconcileAt.set(id, now)
    due.push(row)
    if (due.length >= QR_PAY_RECONCILE_MAX) break
  }
  await Promise.all(
    due.map(async (row) => {
      const id = Math.floor(Number(row.id || 0))
      try {
        if (String(row.pending_bill_partner_txn_id || '').trim() && asNum(row.pending_bill_amount) >= 1) {
          const result = await pollBillPayStatus(id, { timeoutMs: QR_PAY_RECONCILE_TIMEOUT_MS })
          if (result.paid) closed.add(id)
          return
        }
        if (String(row.pending_extras_partner_txn_id || '').trim() && asNum(row.pending_extras_amount) >= 1) {
          const result = await pollExtrasPayStatus(id, { timeoutMs: QR_PAY_RECONCILE_TIMEOUT_MS })
          if (result.paid) closed.add(id)
          return
        }
        if (String(row.pending_entry_partner_txn_id || '').trim() && row.entry_paid !== true) {
          const result = await pollEntryPayStatus(id, { timeoutMs: QR_PAY_RECONCILE_TIMEOUT_MS })
          if (result.entryPaid) closed.add(id)
        }
      } catch {
        /* 홀 배지는 유지. 다음 폴링에서 다시 조회 */
      }
    })
  )
  return closed
}

/**
 * POS 홀 배지용 활성 QR 세션 맵.
 * QR 미사용 매장은 세션 조회·만료 루프를 건너뛴다 (Vercel Fluid CPU 절감).
 */
export async function listActiveQrSessionsForStore(
  storeCode: string
): Promise<{ enabled: boolean; sessions: QrFloorSessionHint[] }> {
  const code = String(storeCode || '').trim()
  if (!code) return { enabled: false, sessions: [] }
  try {
    const settings = await loadQrOrderStoreSettings(code)
    if (!settings.enabled) return { enabled: false, sessions: [] }

    const maxMin = Math.max(30, Math.floor(settings.maxOpenMinutes || 720))
    const rows = (await supabaseSelectFilter(
      'pos_qr_table_sessions',
      `store_code=eq.${encodeURIComponent(code)}&status=in.(awaiting_entry,active)`,
      {
        limit: 500,
        order: 'id.desc',
        select:
          'id,store_code,table_name,status,entry_paid,staff_call_at,pos_order_id,created_at,guest_count,tier_id,tier_price_snapshot,entry_total,entry_payment_mode_resolved,extras_payment_mode_resolved,entry_paid_at,entry_payment_channel,opened_by,token_id,updated_at,staff_call_note,pending_entry_partner_txn_id,pending_extras_partner_txn_id,pending_extras_amount,pending_bill_partner_txn_id,pending_bill_amount',
      }
    )) as DbSession[]
    const closedPaid = await reconcilePendingQrPays(rows || [])
    const out: QrFloorSessionHint[] = []
    const seen = new Set<string>()
    const now = getBangkokDateTimeString()
    for (const row of rows || []) {
      if (closedPaid.has(Math.floor(Number(row.id || 0)))) continue
      const mapped = mapSession(row)
      // settings는 위에서 1회만 로드 — 행마다 loadQrOrderStoreSettings 호출하지 않음
      let live: QrTableSession | null = mapped
      if (sessionAgeMinutes(mapped.createdAt) >= maxMin) {
        try {
          await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${mapped.id}`, {
            status: 'expired',
            closed_at: now,
            updated_at: now,
            staff_call_at: null,
            staff_call_note: null,
          })
          live = null
        } catch {
          // expireSessionIfStale와 동일: UPDATE 실패 시 힌트는 유지 (배지만 사라지지 않게)
        }
      }
      if (!live) continue
      const key = live.tableName.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push({
        tableName: live.tableName,
        status: live.status,
        entryPaid: live.entryPaid,
        staffCallAt: live.staffCallAt || null,
        staffCallNote: live.staffCallNote || null,
        posOrderId: live.posOrderId,
      })
    }
    return { enabled: true, sessions: out }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (/pgrst205|schema_missing|pos_qr_table_sessions|pos_qr_order_store_settings|could not find/i.test(msg)) {
      return { enabled: false, sessions: [] }
    }
    throw e
  }
}

function menuIdInFilter(ids: number[]): string {
  const uniq = [...new Set(ids.map((n) => Math.floor(Number(n) || 0)).filter((n) => n > 0))]
  if (!uniq.length) return ''
  return `&menu_id=in.(${uniq.join(',')})`
}

async function loadIncludedMenuIdSet(tierId: number, onlyMenuIds?: number[]): Promise<Set<number>> {
  const idFilter = menuIdInFilter(onlyMenuIds || [])
  const rows = (await supabaseSelectFilter(
    'pos_buffet_tier_menus',
    `tier_id=eq.${tierId}${idFilter}`,
    {
      limit: onlyMenuIds?.length ? onlyMenuIds.length + 10 : 5000,
      select: 'menu_id',
    }
  )) as Array<{ menu_id?: number }>
  return new Set((rows || []).map((r) => Number(r.menu_id || 0)).filter(Boolean))
}

async function loadExtraMenuAllowForCart(
  tierId: number,
  requestedIds: number[]
): Promise<{ restricted: boolean; allowed: Set<number> }> {
  try {
    const idFilter = menuIdInFilter(requestedIds)
    const [anyRow, rows] = await Promise.all([
      supabaseSelectFilter('pos_buffet_tier_extra_menus', `tier_id=eq.${tierId}`, {
        limit: 1,
        select: 'menu_id',
      }) as Promise<Array<{ menu_id?: number }>>,
      idFilter
        ? (supabaseSelectFilter('pos_buffet_tier_extra_menus', `tier_id=eq.${tierId}${idFilter}`, {
            limit: requestedIds.length + 10,
            select: 'menu_id',
          }) as Promise<Array<{ menu_id?: number }>>)
        : Promise.resolve([] as Array<{ menu_id?: number }>),
    ])
    return {
      restricted: (anyRow || []).length > 0,
      allowed: new Set((rows || []).map((r) => Number(r.menu_id || 0)).filter(Boolean)),
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (/pgrst205|pos_buffet_tier_extra_menus|could not find the table/i.test(msg)) {
      return { restricted: false, allowed: new Set() }
    }
    throw e
  }
}

async function loadExtraMenuIdSet(tierId: number): Promise<Set<number>> {
  try {
    const rows = (await supabaseSelectFilter('pos_buffet_tier_extra_menus', `tier_id=eq.${tierId}`, {
      limit: 5000,
      select: 'menu_id',
    })) as Array<{ menu_id?: number }>
    return new Set((rows || []).map((r) => Number(r.menu_id || 0)).filter(Boolean))
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (/pgrst205|pos_buffet_tier_extra_menus|could not find the table/i.test(msg)) return new Set()
    throw e
  }
}

async function loadPosMenusByIds(menuIds: number[]): Promise<DbMenu[]> {
  const ids = [...new Set(menuIds.map((n) => Math.floor(Number(n) || 0)).filter((n) => n > 0))]
  if (!ids.length) return []
  const chunkSize = 80
  const chunks: number[][] = []
  for (let i = 0; i < ids.length; i += chunkSize) {
    chunks.push(ids.slice(i, i + chunkSize))
  }
  const parts = await Promise.all(
    chunks.map(async (chunk) => {
      const rows = (await supabaseSelectFilter(
        'pos_menus',
        `id=in.(${chunk.join(',')})&is_active=eq.true`,
        { limit: chunk.length + 10 }
      )) as DbMenu[]
      return rows || []
    })
  )
  return parts.flat()
}

async function loadHallMenusForStore(storeCode: string): Promise<DbMenu[]> {
  const code = String(storeCode || '').trim()
  const tenantScope = await resolveSaasTenantScope({ storeCode: code })
  /** POS getPosMenus 와 동일: 충만(호환)은 스코프 없는 메뉴도 노출, Omni(enforce)는 엄격 */
  const compatibilityMode = !tenantScope.enforce && isPosMenuScopeCompatibilityModeEnabled()

  const allHall = (await supabaseSelectFilter('pos_menus', `is_active=eq.true&sell_hall=eq.true`, {
    limit: 2000,
    order: 'sort_order.asc,id.asc',
  })) as DbMenu[]
  if (!code) return (allHall || []).filter((r) => r.sell_hall !== false)

  const menuIds = [...new Set((allHall || []).map((r) => Number(r.id || 0)).filter(Boolean))]
  const { byMenuId: storeCodesByMenuId, scopeSchemaReady } = await loadStoreCodesByMenuIds(menuIds)

  return (allHall || []).filter((r) => {
    if (r.sell_hall === false) return false
    const menuId = Number(r.id || 0)
    return shouldMenuBeVisibleForStore({
      requestedStoreCode: code,
      scopedStores: storeCodesByMenuId.get(menuId) || [],
      compatibilityMode,
      scopeSchemaReady,
    })
  })
}

function parseJsonArray(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const p = JSON.parse(raw)
      if (Array.isArray(p)) return p
    } catch {
      /* ignore */
    }
  }
  return []
}

function parseOptionSelectionGroups(raw: unknown): string[] {
  return parseJsonArray(raw)
    .map((x) => String(x ?? '').trim())
    .filter(Boolean)
}

function parseOptionSelectionConfig(raw: unknown): Array<{
  key: string
  label?: string
  audience?: 'all' | 'hall' | 'delivery'
  required?: boolean
}> {
  const out: Array<{ key: string; label?: string; audience?: 'all' | 'hall' | 'delivery'; required?: boolean }> = []
  for (const row of parseJsonArray(raw)) {
    if (!row || typeof row !== 'object') continue
    const rec = row as Record<string, unknown>
    const key = String(rec.key ?? '').trim()
    if (!key) continue
    const audience = String(rec.audience || '').trim()
    out.push({
      key,
      label: rec.label != null ? String(rec.label) : undefined,
      audience: audience === 'hall' || audience === 'delivery' || audience === 'all' ? audience : undefined,
      required: rec.required === false ? false : rec.required === true ? true : undefined,
    })
  }
  return out
}

function parseBanbanFlavorMenuIds(raw: unknown): string[] | undefined {
  if (raw == null) return undefined
  return parseJsonArray(raw)
    .map((x) => String(x ?? '').trim())
    .filter(Boolean)
}

async function loadBanbanFlavorIdsByMenuId(menuIds: number[]): Promise<Map<number, string[]>> {
  const ids = [...new Set(menuIds.map((n) => Math.floor(Number(n) || 0)).filter((n) => n > 0))]
  const out = new Map<number, string[]>()
  if (!ids.length) return out
  try {
    const chunkSize = 80
    const chunks: number[][] = []
    for (let i = 0; i < ids.length; i += chunkSize) chunks.push(ids.slice(i, i + chunkSize))
    const parts = await Promise.all(
      chunks.map((chunk) =>
        supabaseSelectFilter('pos_banban_flavor_links', `banban_menu_id=in.(${chunk.join(',')})`, {
          limit: 20000,
          select: 'banban_menu_id,flavor_menu_id,enabled,sort_order',
        }) as Promise<
          Array<{
            banban_menu_id?: number | null
            flavor_menu_id?: number | null
            enabled?: boolean | null
            sort_order?: number | null
          }>
        >
      )
    )
    const rows = parts.flat().filter((row) => row.enabled !== false)
    rows.sort((a, b) => {
      const aMenuId = Number(a.banban_menu_id || 0)
      const bMenuId = Number(b.banban_menu_id || 0)
      if (aMenuId !== bMenuId) return aMenuId - bMenuId
      const aSort = Number(a.sort_order || 0)
      const bSort = Number(b.sort_order || 0)
      if (aSort !== bSort) return aSort - bSort
      return Number(a.flavor_menu_id || 0) - Number(b.flavor_menu_id || 0)
    })
    for (const row of rows) {
      const menuId = Number(row.banban_menu_id || 0)
      const flavorMenuId = String(row.flavor_menu_id || '').trim()
      if (!menuId || !flavorMenuId) continue
      const list = out.get(menuId) || []
      if (!list.includes(flavorMenuId)) list.push(flavorMenuId)
      out.set(menuId, list)
    }
  } catch (e) {
    console.error('qr_table banban flavor links load:', e)
  }
  return out
}

function parseOptionStepValues(raw: unknown): Record<string, string> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = String(k || '').trim()
    if (!key) continue
    out[key] = String(v ?? '').trim()
  }
  return Object.keys(out).length ? out : null
}

function filterHallOptionsByPartSoldOut(
  optionsByMenuId: Map<number, QrGuestMenuOption[]>,
  soldOutKeys: ReadonlySet<string>
): Map<number, QrGuestMenuOption[]> {
  if (!soldOutKeys.size) return optionsByMenuId
  const out = new Map<number, QrGuestMenuOption[]>()
  for (const [menuId, list] of optionsByMenuId.entries()) {
    out.set(
      menuId,
      (list || []).filter((opt) => !isOptionStepSoldOutForStore(opt.optionStepValues, soldOutKeys))
    )
  }
  return out
}

async function loadHallOptionsByMenuIds(menuIds: number[]): Promise<Map<number, QrGuestMenuOption[]>> {
  const ids = [...new Set(menuIds.map((n) => Math.floor(Number(n) || 0)).filter((n) => n > 0))]
  const out = new Map<number, QrGuestMenuOption[]>()
  if (!ids.length) return out
  const chunkSize = 80
  const withNameI18n =
    'id,menu_id,name,name_i18n,name_th,name_en,name_ko,option_code,price_modifier,sort_order,option_type,option_step_values,sell_hall,image'
  const fullCols =
    'id,menu_id,name,option_code,price_modifier,sort_order,option_type,option_step_values,sell_hall,image'
  const fullColsNoImage =
    'id,menu_id,name,option_code,price_modifier,sort_order,option_type,option_step_values,sell_hall'
  const minCols = 'id,menu_id,name,price_modifier,sort_order'
  let cols = withNameI18n
  const loadChunk = async (chunk: number[]) =>
    (await supabaseSelectFilter('pos_menu_options', `menu_id=in.(${chunk.join(',')})`, {
      limit: 3000,
      order: 'sort_order.asc,id.asc',
      select: cols,
    })) as Array<{
      id?: number
      menu_id?: number
      name?: string
      name_i18n?: unknown
      name_th?: string | null
      name_en?: string | null
      name_ko?: string | null
      option_code?: string | null
      price_modifier?: number | string
      sort_order?: number
      option_type?: string
      option_step_values?: unknown
      sell_hall?: boolean
      image?: string | null
    }>

  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize)
    let rows: Awaited<ReturnType<typeof loadChunk>> = []
    try {
      rows = await loadChunk(chunk)
    } catch (e) {
      if (cols === withNameI18n) {
        cols = fullCols
        try {
          rows = await loadChunk(chunk)
        } catch {
          cols = fullColsNoImage
          try {
            rows = await loadChunk(chunk)
          } catch {
            cols = minCols
            rows = await loadChunk(chunk)
          }
        }
      } else if (cols === fullCols) {
        cols = fullColsNoImage
        try {
          rows = await loadChunk(chunk)
        } catch {
          cols = minCols
          rows = await loadChunk(chunk)
        }
      } else if (cols !== minCols) {
        cols = minCols
        rows = await loadChunk(chunk)
      } else {
        throw e
      }
    }
    for (const row of rows || []) {
      const id = Number(row.id || 0)
      const menuId = Number(row.menu_id || 0)
      if (!id || !menuId) continue
      if (row.sell_hall === false) continue
      const imageUrl = String(row.image ?? '').trim()
      const nameI18n = collectQrGuestNameI18n(row)
      const opt: QrGuestMenuOption = {
        id,
        menuId,
        name: String(row.name || ''),
        optionCode: String(row.option_code || '').trim(),
        priceModifier: asNum(row.price_modifier),
        optionType: row.option_type === 'additive' ? 'additive' : 'substitution',
        sortOrder: asNum(row.sort_order),
        optionStepValues: parseOptionStepValues(row.option_step_values),
        sellHall: row.sell_hall != null ? !!row.sell_hall : true,
        ...(imageUrl ? { imageUrl } : {}),
        ...(Object.keys(nameI18n).length ? { nameI18n } : {}),
      }
      const list = out.get(menuId) || []
      list.push(opt)
      out.set(menuId, list)
    }
  }
  return out
}

/**
 * 카트 제출용 — 요청 menuId만 조회 (전체 홀 메뉴 순차 로드 제거).
 * 매장 스코프가 있으면 스코프 안 메뉴만 허용.
 */
async function loadCartMenusByIdsForStore(
  storeCode: string,
  requestedMenuIds: number[]
): Promise<Map<number, DbMenu>> {
  const ids = [...new Set(requestedMenuIds.map((n) => Math.floor(Number(n) || 0)).filter((n) => n > 0))]
  const out = new Map<number, DbMenu>()
  if (!ids.length) return out

  const code = String(storeCode || '').trim()
  const tenantScope = await resolveSaasTenantScope({ storeCode: code })
  const compatibilityMode = !tenantScope.enforce && isPosMenuScopeCompatibilityModeEnabled()
  const [menuRows, scopeLoad] = await Promise.all([
    loadPosMenusByIds(ids),
    loadStoreCodesByMenuIds(ids),
  ])

  for (const r of menuRows || []) {
    const id = Number(r.id || 0)
    if (!id || r.sell_hall === false) continue
    if (
      code &&
      !shouldMenuBeVisibleForStore({
        requestedStoreCode: code,
        scopedStores: scopeLoad.byMenuId.get(id) || [],
        compatibilityMode,
        scopeSchemaReady: scopeLoad.scopeSchemaReady,
      })
    ) {
      continue
    }
    out.set(id, r)
  }
  return out
}

async function loadQrPromoComposeByPromoIds(
  rawIds: Array<number | string | null | undefined>
): Promise<Map<string, QrGuestPromoCompose>> {
  const promoIds = [
    ...new Set(
      rawIds
        .map((id) => String(id ?? '').trim())
        .filter((id) => id && id !== '0' && /^\d+$/.test(id))
    ),
  ]
  const out = new Map<string, QrGuestPromoCompose>()
  if (!promoIds.length) return out

  type PromoRow = { id?: number | string; code?: string | null }
  type ItemRow = {
    promo_id?: number | string
    menu_id?: number | string
    option_id?: number | string | null
    option_code?: string | null
    quantity?: number
    choice_group?: string | null
    choice_pick_count?: number | null
  }
  const codeById = new Map<string, string>()
  try {
    const promos = (await supabaseSelectFilter('pos_promos', `id=in.(${promoIds.join(',')})`, {
      limit: promoIds.length + 5,
      select: 'id,code',
    })) as PromoRow[]
    for (const row of promos || []) {
      const id = String(row.id ?? '').trim()
      if (!id) continue
      codeById.set(id, String(row.code || '').trim())
    }
  } catch (e) {
    console.error('qr_table promo codes:', e)
  }

  const itemSelectAttempts = [
    'promo_id,menu_id,option_id,option_code,quantity,choice_group,choice_pick_count',
    'promo_id,menu_id,option_id,quantity,choice_group,choice_pick_count',
    'promo_id,menu_id,option_id,quantity',
  ]
  let itemRows: ItemRow[] = []
  for (const select of itemSelectAttempts) {
    try {
      itemRows = (await supabaseSelectFilter('pos_promo_items', `promo_id=in.(${promoIds.join(',')})`, {
        limit: 2000,
        order: 'sort_order.asc,id.asc',
        select,
      })) as ItemRow[]
      break
    } catch {
      itemRows = []
    }
  }

  const menuIds = new Set<number>()
  const optionIds = new Set<number>()
  for (const row of itemRows || []) {
    const menuId = Math.floor(Number(row.menu_id) || 0)
    const optionId = Math.floor(Number(row.option_id) || 0)
    if (menuId) menuIds.add(menuId)
    if (optionId) optionIds.add(optionId)
  }
  const menuNameById = new Map<number, string>()
  const optionById = new Map<number, { name: string; code: string }>()
  if (menuIds.size) {
    const ids = [...menuIds]
    try {
      const menus = (await supabaseSelectFilter('pos_menus', `id=in.(${ids.join(',')})`, {
        limit: ids.length + 10,
        select: 'id,name',
      })) as Array<{ id?: number; name?: string }>
      for (const row of menus || []) {
        const id = Math.floor(Number(row.id) || 0)
        const name = String(row.name || '').trim()
        if (id && name) menuNameById.set(id, name)
      }
    } catch (e) {
      console.error('qr_table promo menu names:', e)
    }
  }
  if (optionIds.size) {
    const ids = [...optionIds]
    try {
      const options = (await supabaseSelectFilter('pos_menu_options', `id=in.(${ids.join(',')})`, {
        limit: ids.length + 10,
        select: 'id,name,option_code',
      })) as Array<{ id?: number; name?: string; option_code?: string | null }>
      for (const row of options || []) {
        const id = Math.floor(Number(row.id) || 0)
        if (!id) continue
        optionById.set(id, {
          name: String(row.name || '').trim(),
          code: String(row.option_code || '').trim(),
        })
      }
    } catch (e) {
      console.error('qr_table promo option names:', e)
    }
  }

  const linesByPromo = new Map<string, QrGuestPromoLine[]>()
  for (const row of itemRows || []) {
    const promoId = String(row.promo_id ?? '').trim()
    const menuId = Math.floor(Number(row.menu_id) || 0)
    if (!promoId || !menuId) continue
    const optionId = Math.floor(Number(row.option_id) || 0)
    const option = optionId ? optionById.get(optionId) : undefined
    const optionCode = String(row.option_code || option?.code || '').trim()
    const line: QrGuestPromoLine = {
      menuId,
      menuName: menuNameById.get(menuId) || '',
      optionId: optionId > 0 ? optionId : null,
      optionName: option?.name || '',
      optionCode,
      quantity: Math.min(20, Math.max(1, Math.floor(Number(row.quantity) || 1))),
      choiceGroup: String(row.choice_group || '').trim() || null,
      choicePickCount:
        row.choice_pick_count != null && Number.isFinite(Number(row.choice_pick_count))
          ? Math.max(1, Math.floor(Number(row.choice_pick_count)))
          : null,
    }
    const list = linesByPromo.get(promoId) || []
    list.push(line)
    linesByPromo.set(promoId, list)
  }
  for (const promoId of promoIds) {
    const lines = linesByPromo.get(promoId) || []
    if (!lines.length) continue
    out.set(promoId, { id: promoId, code: codeById.get(promoId) || '', lines })
  }
  return out
}

export type QrGuestOrderSummary = {
  orderId: number | null
  items: Array<Record<string, unknown>>
  subtotal: number
  total: number
  paymentQr: number
  balanceDue: number
  status: string
}

function buildGuestOrderSummaryFromOrderRow(params: {
  orderId: number
  items: Array<Record<string, unknown>>
  subtotal: number
  total: number
  paymentQr?: number
  paymentCash?: number
  paymentCard?: number
  paymentOther?: number
  status?: string
}): QrGuestOrderSummary {
  const paid =
    asNum(params.paymentQr) +
    asNum(params.paymentCash) +
    asNum(params.paymentCard) +
    asNum(params.paymentOther)
  const total = asNum(params.total)
  return {
    orderId: params.orderId,
    items: params.items,
    subtotal: asNum(params.subtotal),
    total,
    paymentQr: asNum(params.paymentQr),
    balanceDue: Math.max(0, Math.round((total - paid) * 100) / 100),
    status: String(params.status || ''),
  }
}

export async function getPublicSessionBootstrap(token: string, origin?: string) {
  const tok = await findQrTokenByValue(token)
  if (!tok) throw new Error('invalid_token')
  const settings = await loadQrOrderStoreSettings(tok.storeCode)
  if (!settings.enabled) throw new Error('store_disabled')
  const tiers =
    settings.mode === 'a_la_carte'
      ? []
      : await loadBuffetTiersForStore(tok.storeCode, { withMenus: true })
  const activeSession = await loadActiveSessionForTable(tok.storeCode, tok.tableName)
  return {
    token: {
      ...tok,
      publicUrl: origin && tok.token ? `${origin.replace(/\/$/, '')}/t/${tok.token}` : undefined,
    },
    settings,
    tiers,
    activeSession,
    canGuestOpen: !settings.requireStaffOpen,
  }
}

export async function claimQrTableSession(params: {
  token: string
  existingSessionId?: number
  existingRawSecret?: string
}): Promise<{ session: QrTableSession; rawSecret: string }> {
  const tok = await findQrTokenByValue(params.token)
  if (!tok) throw new Error('invalid_token')
  const settings = await loadQrOrderStoreSettings(tok.storeCode)
  if (!settings.enabled) throw new Error('store_disabled')

  const existingLite = await loadActiveSessionForTable(tok.storeCode, tok.tableName)
  if (!existingLite) throw new Error('session_not_found')
  if (existingLite.status === 'closed' || existingLite.status === 'expired') throw new Error('session_closed')

  const existing = await loadSessionById(existingLite.id)
  if (!existing) throw new Error('session_not_found')

  const existingSecret = String(params.existingRawSecret || '').trim()
  const existingSid = Math.floor(Number(params.existingSessionId) || 0)
  if (
    existingSid === existing.id &&
    existingSecret &&
    verifyQrSessionSecret(existingSecret, existing.secretHash)
  ) {
    return { session: existing, rawSecret: existingSecret }
  }

  const joinRaw = deriveQrTableJoinSecret(existing.id, tok.token)
  const joinHash = hashQrSessionSecret(joinRaw)
  const hashes = parseQrSessionSecretHashes(existing.secretHash)
  if (!hashes.includes(joinHash)) {
    if (hashes.length >= QR_TABLE_MAX_GUEST_DEVICE_HASHES) throw new Error('session_device_limit')
    const nextHashes = [...hashes, joinHash]
    await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${existing.id}`, {
      session_secret_hash: serializeQrSessionSecretHashes(nextHashes),
      updated_at: getBangkokDateTimeString(),
    })
  }
  const session = await loadSessionById(existing.id)
  if (!session) throw new Error('session_not_found')
  return { session, rawSecret: joinRaw }
}

export async function openQrTableSession(params: {
  storeCode: string
  tableName: string
  tokenId?: number | null
  guestCount: number
  tierId: number
  entryPaymentChoice?: string | null
  extrasPaymentChoice?: string | null
  openedBy: string
  forceStaff?: boolean
}): Promise<{ session: QrTableSession; rawSecret: string }> {
  const storeCode = String(params.storeCode || '').trim()
  const tableName = String(params.tableName || '').trim()
  const guestCount = Math.min(99, Math.max(1, Math.floor(Number(params.guestCount) || 1)))
  let tierId = Math.floor(Number(params.tierId) || 0)
  if (!storeCode || !tableName) throw new Error('open_required')

  const settings = await loadQrOrderStoreSettings(storeCode)
  if (!settings.enabled) throw new Error('store_disabled')
  if (settings.requireStaffOpen && !params.forceStaff) throw new Error('staff_open_required')

  const existing = await loadActiveSessionForTable(storeCode, tableName)
  if (existing) throw new Error('table_busy')

  const isAlaCarteOnly = settings.mode === 'a_la_carte'
  if (isAlaCarteOnly) tierId = 0
  if (!isAlaCarteOnly && !tierId) throw new Error('tier_required')

  let tier: QrBuffetTier | null = null
  let entryTotal = 0
  let tierPriceSnapshot = 0
  if (tierId > 0) {
    const tiers = await loadBuffetTiersForStore(storeCode, { withMenus: false })
    tier = tiers.find((t) => t.id === tierId) || null
    if (!tier || !tier.active) throw new Error('tier_not_found')
    tierPriceSnapshot = tier.pricePerPerson
    entryTotal = Math.round(tier.pricePerPerson * guestCount * 100) / 100
  }

  const guestPayOn = settings.guestBillPayEnabled !== false
  const entryMode = guestPayOn
    ? resolvePaymentChoice(settings.entryPaymentMode, params.entryPaymentChoice)
    : 'postpay'
  const extrasMode = guestPayOn
    ? resolvePaymentChoice(settings.extrasPaymentMode, params.extrasPaymentChoice)
    : 'postpay'
  // À la carte: no buffet entry fee — unlock immediately (postpay path) or via staff
  const effectiveEntryMode: QrResolvedPaymentMode =
    !tierId ? 'postpay' : entryMode
  const { raw, hash } = generateQrSessionSecret()
  const now = getBangkokDateTimeString()

  let resolvedStatus: QrSessionStatus = 'awaiting_entry'
  let resolvedEntryPaid = false
  if (!tierId) {
    // No entry fee: staff open unlocks; guest open also unlocks when staff-open not required
    resolvedStatus = 'active'
    resolvedEntryPaid = true
  } else if (effectiveEntryMode === 'postpay' && params.forceStaff) {
    resolvedStatus = 'active'
    resolvedEntryPaid = true
  } else if (effectiveEntryMode === 'prepay') {
    resolvedStatus = 'awaiting_entry'
    resolvedEntryPaid = false
  } else {
    resolvedStatus = 'awaiting_entry'
    resolvedEntryPaid = false
  }

  const inserted = (await supabaseInsertWithPgrst204Fallback(
    'pos_qr_table_sessions',
    {
      store_code: storeCode,
      table_name: tableName,
      token_id: params.tokenId ?? null,
      status: resolvedStatus,
      guest_count: guestCount,
      tier_id: tierId > 0 ? tierId : null,
      tier_price_snapshot: tierPriceSnapshot,
      entry_total: entryTotal,
      entry_payment_mode_resolved: effectiveEntryMode,
      extras_payment_mode_resolved: extrasMode,
      entry_paid: resolvedEntryPaid,
      entry_paid_at: resolvedEntryPaid ? now : null,
      entry_payment_channel: resolvedEntryPaid ? (params.forceStaff ? 'pos' : 'qr') : null,
      pos_order_id: null,
      session_secret_hash: hash,
      opened_by: String(params.openedBy || 'guest_qr'),
      created_at: now,
      updated_at: now,
    },
    'posQrTableSessionInsert'
  )) as DbSession[]

  const row = inserted?.[0]
  if (!row?.id) throw new Error('session_insert_failed')

  let session = mapSession(row)

  const orderId = await createOrEnsurePosOrderForSession(session, tier)
  await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${session.id}`, {
    pos_order_id: orderId,
    updated_at: getBangkokDateTimeString(),
  })
  session = { ...session, posOrderId: orderId }

  return { session, rawSecret: raw }
}

async function createOrEnsurePosOrderForSession(
  session: QrTableSession,
  tier: QrBuffetTier | null
): Promise<number> {
  if (session.posOrderId) return session.posOrderId

  const existingOpenId = await findOpenDineInOrderIdForTable(session.storeCode, session.tableName)
  if (existingOpenId > 0) {
    try {
      await foldSeparateOpenBillsIntoOldest({
        storeCode: session.storeCode,
        tableName: session.tableName,
        sessionId: session.id,
        sessionOrderId: existingOpenId,
      })
    } catch (e) {
      console.error('qr fold open bills:', e)
    }
    return existingOpenId
  }

  /** items.addedAt 은 손님 UI용 방콕 벽시계; pos_orders.created_at 은 timestamptz → ISO(UTC) */
  const nowBkk = getBangkokDateTimeString()
  const nowIso = new Date().toISOString()
  const items: Array<Record<string, unknown>> = []
  if (tier && session.tierId) {
    items.push({
      id: `buffet-entry-${session.id}`,
      name: `[Buffet] ${buffetTierDisplayName(tier, 'en')} × ${session.guestCount}`,
      price: session.tierPriceSnapshot,
      qty: session.guestCount,
      quantity: session.guestCount,
      note: '',
      isBuffetEntry: true,
      buffetTierId: tier.id,
      source: 'qr_table',
      kitchenPrinter: 0,
      addedAt: nowBkk,
    })
  }

  const { subtotal, pricing } = await computeQrTableOrderFinancials(session.storeCode, items)
  /** Omni Realtime은 tenant_id 필터 — 비우면 메인 POS가 폴링(5~15s)까지 메뉴를 못 봄 */
  const tenantId = (await resolveTenantIdForStoreCode(session.storeCode)) || ''
  const orderNo = await allocateNextPosOrderNo(session.storeCode, { tenantId })
  const memo = tier
    ? `[QR Table] ${buffetTierDisplayName(tier)} / ${session.guestCount}pax`
    : `[QR Table] à la carte / ${session.guestCount}pax`

  const row = enrichPosOrderRowForSaaS(
    {
      order_no: orderNo,
      store_code: session.storeCode,
      order_type: coercePosOrderTypeForDb('dine_in'),
      table_name: session.tableName,
      memo,
      discount_amt: 0,
      discount_reason: null,
      service_amt: pricing.serviceFeeAmt,
      service_reason: null,
      delivery_fee: 0,
      packaging_fee: 0,
      items_json: JSON.stringify(items),
      subtotal,
      vat: pricing.vatFeeAmt,
      total: pricing.finalTotal,
      status: 'pending',
      payment_cash: 0,
      payment_card: 0,
      payment_qr: 0,
      payment_other: 0,
      payment_delivery_app: 0,
      guest_count: session.guestCount,
      created_by: `${QR_TABLE_CREATED_BY_PREFIX}${session.id}`,
      created_at: nowIso,
      updated_at: nowIso,
    },
    { tenantId }
  )

  const inserted = (await supabaseInsertWithPgrst204Fallback(
    'pos_orders',
    row,
    'qrTablePosOrderInsert'
  )) as { id?: number }[]
  const orderId = Number(inserted?.[0]?.id || 0)
  if (!orderId) throw new Error('order_insert_failed')
  return orderId
}

export async function confirmEntryPostpay(params: {
  sessionId: number
  staffLabel: string
}): Promise<QrTableSession> {
  const session = await loadSessionById(params.sessionId)
  if (!session) throw new Error('session_not_found')
  if (session.status === 'closed' || session.status === 'expired') throw new Error('session_closed')
  if (session.entryPaymentModeResolved === 'prepay' && !session.entryPaid) {
    throw new Error('entry_requires_prepay')
  }
  const now = getBangkokDateTimeString()
  await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${session.id}`, {
    status: 'active',
    entry_paid: true,
    entry_paid_at: now,
    entry_payment_channel: session.entryPaymentChannel || 'pos',
    updated_at: now,
  })
  const next = await loadSessionById(session.id)
  if (!next) throw new Error('session_not_found')
  void params.staffLabel
  return next
}

export async function markEntryPaidByQr(sessionId: number, amount: number): Promise<QrTableSession> {
  const session = await loadSessionById(sessionId)
  if (!session) throw new Error('session_not_found')
  if (session.entryPaid) return session

  const orderId = session.posOrderId
  if (!orderId) throw new Error('order_missing')

  const orderRows = (await supabaseSelectFilter('pos_orders', `id=eq.${orderId}`, {
    limit: 1,
    select: 'id,payment_qr,status,total',
  })) as Array<{ id?: number; payment_qr?: number; status?: string; total?: number }>
  const order = orderRows?.[0]
  if (!order?.id) throw new Error('order_missing')
  if (String(order.status || '').toLowerCase() === 'paid') throw new Error('order_already_paid')

  const payAmt = Math.max(0, asNum(amount) || session.entryTotal)
  const nextQr = Math.round((asNum(order.payment_qr) + payAmt) * 100) / 100
  const now = getBangkokDateTimeString()

  // Keep status pending — partial QR only
  await supabaseUpdateByFilter('pos_orders', `id=eq.${orderId}`, {
    payment_qr: nextQr,
    updated_at: now,
  })
  await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${sessionId}`, {
    entry_paid: true,
    entry_paid_at: now,
    entry_payment_channel: 'qr',
    status: 'active',
    pending_entry_partner_txn_id: null,
    updated_at: now,
  })

  const next = await loadSessionById(sessionId)
  if (!next) throw new Error('session_not_found')
  return next
}

export async function issueEntryPayQr(sessionId: number): Promise<{
  partnerTransactionId: string
  qrPayload: string
  qrAmount: number
}> {
  const session = await loadSessionById(sessionId)
  if (!session) throw new Error('session_not_found')
  await assertGuestTableQrPayAllowed(session.storeCode)
  if (session.entryPaid) throw new Error('already_paid')
  if (session.entryPaymentModeResolved !== 'prepay') throw new Error('entry_not_prepay')
  if (!session.posOrderId) throw new Error('order_missing')

  const amount = Math.max(0, session.entryTotal)
  if (amount < 1) throw new Error('amount_below_minimum')

  const pendingRows = (await supabaseSelectFilter('pos_qr_table_sessions', `id=eq.${sessionId}`, {
    limit: 1,
    select: 'pending_entry_partner_txn_id',
  })) as Array<{ pending_entry_partner_txn_id?: string | null }>
  const reuseEntryTxn = String(pendingRows?.[0]?.pending_entry_partner_txn_id || '').trim()
  /** 입장료는 금액 고정 — 재시도 시 동일 partner txn 재사용(이중 입금 방지) */
  const partnerTransactionId =
    reuseEntryTxn || `QTE${session.id}${Date.now()}`.slice(0, 32)

  const tenantId = await resolveTenantIdForStoreCode(session.storeCode)
  const gen = await generateMemberPortalKbankQr({
    amount,
    orderId: session.posOrderId,
    storeCode: session.storeCode,
    tenantId: tenantId || undefined,
    partnerTransactionId,
  })
  if (!gen.ok || !gen.qrPayload) throw new Error(gen.statusMessage || 'qr_failed')

  await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${sessionId}`, {
    pending_entry_partner_txn_id: gen.partnerTransactionId,
    updated_at: getBangkokDateTimeString(),
  })

  return {
    partnerTransactionId: gen.partnerTransactionId,
    qrPayload: gen.qrPayload,
    qrAmount: amount,
  }
}

export async function pollEntryPayStatus(
  sessionId: number,
  opts?: { timeoutMs?: number }
): Promise<{
  entryPaid: boolean
  status: QrSessionStatus
}> {
  const session = await loadSessionById(sessionId)
  if (!session) throw new Error('session_not_found')
  if (session.entryPaid) return { entryPaid: true, status: session.status }

  const rows = (await supabaseSelectFilter('pos_qr_table_sessions', `id=eq.${sessionId}`, {
    limit: 1,
    select: 'pending_entry_partner_txn_id,store_code,entry_total',
  })) as Array<{ pending_entry_partner_txn_id?: string | null; store_code?: string; entry_total?: number }>
  const partnerTxn = String(rows?.[0]?.pending_entry_partner_txn_id || '').trim()
  if (!partnerTxn) return { entryPaid: false, status: session.status }

  const runtime = await resolveKbankRuntimeForStoreCode(session.storeCode)
  try {
    const result = await checkKbankQrStatus(
      {
        orderId: session.posOrderId || undefined,
        partnerTransactionId: partnerTxn,
        originalTransactionId: partnerTxn,
        payload: { origPartnerTxnUid: partnerTxn },
      },
      { runtime, ...(opts?.timeoutMs ? { timeoutMs: opts.timeoutMs } : {}) }
    )
    const response =
      result.response && typeof result.response === 'object'
        ? (result.response as Record<string, unknown>)
        : {}
    if (isKbankInquiryPayloadApproved(response)) {
      await markEntryPaidByQr(sessionId, asNum(rows?.[0]?.entry_total) || session.entryTotal)
      const next = await loadSessionById(sessionId)
      return { entryPaid: true, status: next?.status || 'active' }
    }
  } catch {
    /* keep pending */
  }
  return { entryPaid: false, status: session.status }
}

function menuImageUrl(m: DbMenu): string {
  return String(m.image || m.image_url || '').trim()
}

/** 옵션 그룹 마스터의 표시명·언어별 이름. 컬럼이 없는 DB는 name 만 읽는다. */
async function loadQrOptionGroupNamesByKey(): Promise<
  Map<string, { name: string; nameI18n: ReturnType<typeof collectQrGuestNameI18n> }>
> {
  const selects = [
    'group_key,name,name_th,name_en,name_ko,name_zh,name_ja,name_vi,name_my,name_ru,name_hi,name_ar,name_pt,name_i18n,translations',
    'group_key,name,name_th,name_en,name_ko,name_i18n,translations',
    'group_key,name',
  ]
  let lastError: unknown
  for (const select of selects) {
    try {
      const rows = (await supabaseSelect('pos_option_groups', {
        select,
        limit: 5000,
        order: 'sort_order.asc,id.asc',
      })) as Array<Record<string, unknown>>
      const map = new Map<string, { name: string; nameI18n: ReturnType<typeof collectQrGuestNameI18n> }>()
      for (const row of rows || []) {
        const key = String(row.group_key ?? '').trim()
        if (!key) continue
        map.set(normalizeQrGuestOptionKey(key), {
          name: String(row.name ?? '').trim(),
          nameI18n: collectQrGuestNameI18n(row),
        })
      }
      return map
    } catch (e) {
      lastError = e
    }
  }
  console.error('qr option group names load failed', lastError)
  return new Map()
}

export async function loadQrMenusForSession(session: QrTableSession) {
  if (!session.entryPaid && session.status !== 'active') {
    throw new Error('entry_not_ready')
  }
  const tierId = Number(session.tierId || 0)
  const storeCode = session.storeCode
  // Wave 1: menuIds 불필요 조회는 한 번에 (기존 3단 순차 await 제거)
  const [
    included,
    extraAllow,
    hallMenus,
    storeSettings,
    tabOrder,
    soldOutLoad,
    optionStepSoldOut,
    banbanFlavorSoldOut,
    optionGroupsByKey,
  ] = await Promise.all([
    tierId > 0 ? loadIncludedMenuIdSet(tierId) : Promise.resolve(new Set<number>()),
    tierId > 0 ? loadExtraMenuIdSet(tierId) : Promise.resolve(new Set<number>()),
    loadHallMenusForStore(storeCode),
    loadQrOrderStoreSettings(storeCode),
    resolvePosCatalogTenantScope({ storeCode }).then((catalogScope) => readPosCategoryTabOrder(catalogScope)),
    loadStoreMenuSoldOutMap(storeCode).catch(() => ({
      byMenuId: new Map<number, string>(),
      schemaReady: false,
    })),
    loadStoreOptionStepSoldOut(storeCode, { channel: 'storefront' }).catch(() => ({
      byKey: new Map<string, string>(),
      scopeByKey: new Map(),
      soldOutKeys: new Set<string>(),
      schemaReady: false,
    })),
    loadStoreBanbanFlavorSoldOut(storeCode, { channel: 'storefront' }).catch(() => ({
      byMenuId: new Map<number, string>(),
      scopeByMenuId: new Map(),
      soldOutMenuIds: new Set<string>(),
      schemaReady: false,
    })),
    loadQrOptionGroupNamesByKey(),
  ])
  const limitExtras = extraAllow.size > 0
  const hiddenMenuIds = new Set(storeSettings.hiddenMenuIds || [])
  const menus = hallMenus.filter((m) => !hiddenMenuIds.has(Number(m.id || 0)))
  menus.sort((a, b) => compareQrMenuDisplayOrder(a, b, tabOrder))

  const menuIds = menus.map((m) => Number(m.id || 0)).filter((id) => id > 0)
  const [optionsByMenuIdRaw, flavorIdsByBanban, promoById] = await Promise.all([
    loadHallOptionsByMenuIds(menuIds).catch((e) => {
      console.error('qr_table menus options load:', e)
      return new Map<number, QrGuestMenuOption[]>()
    }),
    loadBanbanFlavorIdsByMenuId(menuIds),
    loadQrPromoComposeByPromoIds(menus.map((m) => m.promo_id)).catch((e) => {
      console.error('qr_table menus promo load:', e)
      return new Map<string, QrGuestPromoCompose>()
    }),
  ])
  const optionsByMenuId = filterHallOptionsByPartSoldOut(
    optionsByMenuIdRaw,
    optionStepSoldOut.soldOutKeys
  )

  const includedMenus = []
  const extraMenus = []
  for (const m of menus) {
    const id = Number(m.id || 0)
    if (!id) continue
    const menuSoldOut = isMenuSoldOutForStore({
      menuId: id,
      globalSoldOutDate: m.sold_out_date,
      storeMap: soldOutLoad.byMenuId,
      useStoreScope: soldOutLoad.schemaReady,
    })
    const rawOpts = optionsByMenuIdRaw.get(id) || []
    const filteredOpts = optionsByMenuId.get(id) || []
    const soldOut =
      menuSoldOut || isMenuUnavailableDueToPartSoldOut(rawOpts, filteredOpts)
    const isIncluded = included.has(id)
    const categoryMain = normalizePromotionCategoryMain(m.category_main)
    const category = String(m.category || '').trim()
    const linkedFlavors = flavorIdsByBanban.get(id)
    const description = resolvePosMenuDescriptionForChannel(
      {
        descriptionDefault: String(m.description_default || ''),
        descriptionTable: m.description_table,
      },
      'dine_in'
    )
    const item = {
      id: String(id),
      menuId: id,
      code: String(m.code || ''),
      name: String(m.name || ''),
      nameI18n: parsePosMenuI18nMap(m.name_i18n),
      category,
      categoryMain,
      price: isIncluded ? 0 : asNum(m.price),
      listPrice: asNum(m.price),
      imageUrl: menuImageUrl(m),
      soldOut,
      banbanFlavorSoldOut: banbanFlavorSoldOut.soldOutMenuIds.has(String(id)),
      buffetIncluded: isIncluded,
      isBanban: m.is_banban === true,
      banbanFlavorMenuIds:
        linkedFlavors && linkedFlavors.length > 0
          ? linkedFlavors
          : parseBanbanFlavorMenuIds(m.banban_flavor_menu_ids),
      optionSelectionGroups: parseOptionSelectionGroups(m.option_selection_groups),
      optionSelectionConfig: attachQrGuestOptionGroupNames(
        parseOptionSelectionConfig(m.option_selection_config),
        optionGroupsByKey
      ),
      options: optionsByMenuId.get(id) || [],
      sortOrder: asNum(m.sort_order),
      // description은 채널 해석본만 — descriptionDefault/kitchenPrinter는 손님 페이로드에서 생략
      descriptionI18n: parsePosMenuI18nMap(m.description_i18n),
      description,
      promo: promoById.get(String(m.promo_id ?? '').trim()) || null,
    }
    if (tierId > 0 && isIncluded) includedMenus.push(item)
    else if (!limitExtras || extraAllow.has(id)) extraMenus.push(item)
  }
  return {
    includedMenus: overlayBanbanFlavorMenuIds(includedMenus, flavorIdsByBanban),
    extraMenus: overlayBanbanFlavorMenuIds(extraMenus, flavorIdsByBanban),
    categoryTabOrder: tabOrder,
    mode: tierId > 0 ? 'buffet' : 'a_la_carte',
  }
}

function savedLabelRank(label: string, saved: readonly string[] | undefined, fallback: number): number {
  if (!saved || saved.length === 0) return fallback
  const index = saved.indexOf(label)
  return index >= 0 ? index : 1_000_000 + fallback
}

function compareQrMenuDisplayOrder(
  a: { category_main?: string | null; category?: string | null; sort_order?: number | null; id?: number | null },
  b: { category_main?: string | null; category?: string | null; sort_order?: number | null; id?: number | null },
  tabOrder: PosCategoryTabOrder
): number {
  const mainA = normalizePromotionCategoryMain(a.category_main)
  const mainB = normalizePromotionCategoryMain(b.category_main)
  if (mainA !== mainB) {
    const rankA = savedLabelRank(mainA, tabOrder.mains, posMainCategoryTabRank(mainA))
    const rankB = savedLabelRank(mainB, tabOrder.mains, posMainCategoryTabRank(mainB))
    if (rankA !== rankB) return rankA - rankB
    return mainA.localeCompare(mainB)
  }
  const catA =
    mainA === PROMOTION_MAIN_CATEGORY
      ? normalizePromotionSubcategory(a.category)
      : String(a.category || '').trim()
  const catB =
    mainA === PROMOTION_MAIN_CATEGORY
      ? normalizePromotionSubcategory(b.category)
      : String(b.category || '').trim()
  if (catA !== catB) {
    const savedSubs = tabOrder.subsByMain[mainA]
    const fallback = catA < catB ? -1 : 1
    if (!savedSubs || savedSubs.length === 0) return fallback
    const rankA = savedLabelRank(catA, savedSubs, 0)
    const rankB = savedLabelRank(catB, savedSubs, 0)
    if (rankA !== rankB) return rankA - rankB
    return fallback
  }
  const so = asNum(a.sort_order) - asNum(b.sort_order)
  if (so !== 0) return so
  return asNum(a.id) - asNum(b.id)
}

const OPEN_DINE_IN_ORDER_STATUSES = ['pending', 'cooking', 'ready'] as const

function isOpenDineInOrderType(orderType: unknown): boolean {
  const type = String(orderType || '').trim().toLowerCase().replace(/-/g, '_')
  return !type || type === 'dine_in'
}

function posOrderItemsHaveFood(raw: unknown): boolean {
  return parsePosOrderItemsJson(raw).some((it) => {
    if (String(it.cancelledAt ?? it.cancelled_at ?? '').trim()) return false
    return !isQrBuffetPackageKitchenSkipLine(it)
  })
}

const OPEN_DINE_IN_ATTACH_SELECT =
  'id,order_type,status,table_name,created_at,order_no,memo,guest_count,items_json,discount_amt,coupon_discount_amt,payment_cash,payment_card,payment_qr,payment_other,payment_delivery_app,subtotal,total,store_code,updated_at'

type OpenDineInAttachRow = {
  id?: number
  order_type?: string
  status?: string
  table_name?: string
  created_at?: string
  order_no?: string
  memo?: string
  guest_count?: number
  items_json?: unknown
  discount_amt?: number
  coupon_discount_amt?: number
  payment_cash?: number
  payment_card?: number
  payment_qr?: number
  payment_other?: number
  payment_delivery_app?: number
  subtotal?: number
  total?: number
  store_code?: string
  updated_at?: string
}

function toQrBillAttachCandidate(row: OpenDineInAttachRow): QrBillAttachCandidate {
  return {
    id: Math.trunc(Number(row.id || 0)),
    tableName: String(row.table_name || ''),
    orderType: row.order_type,
    status: row.status,
    createdAt: row.created_at,
    paymentSum: posOrderOpenPaymentSum(row),
  }
}

async function listRecentOpenDineInOrders(storeCode: string): Promise<OpenDineInAttachRow[]> {
  const code = String(storeCode || '').trim()
  if (!code) return []
  /** 오늘 POS 목록에 없는 며칠 전 미종료 주문에 붙으면 바닥 타일이 비어 보인다. */
  const sinceIso = new Date(Date.now() - 36 * 60 * 60 * 1000).toISOString()
  const rows = (await supabaseSelectFilter(
    'pos_orders',
    `store_code=eq.${encodeURIComponent(code)}&status=in.(${OPEN_DINE_IN_ORDER_STATUSES.join(',')})&created_at=gte.${encodeURIComponent(sinceIso)}`,
    { limit: 200, order: 'id.desc', select: OPEN_DINE_IN_ATTACH_SELECT }
  )) as OpenDineInAttachRow[]
  return rows || []
}

/** 같은 테이블에 이미 열린 홀 주문이 있으면 QR은 새 주문을 만들지 않고 그 주문에 붙인다. `7`과 `7번`도 같은 테이블. */
async function findOpenDineInOrderIdForTable(storeCode: string, tableName: string): Promise<number> {
  const table = String(tableName || '').trim()
  if (!String(storeCode || '').trim() || !table) return 0
  const rows = await listRecentOpenDineInOrders(storeCode)
  const attach = resolveQrBillAttach({
    sessionOrderId: 0,
    tableName: table,
    openOrders: rows.map(toQrBillAttachCandidate),
  })
  return attach.targetOrderId > 0 ? attach.targetOrderId : 0
}

/**
 * QR로 나중에 나온 음료 빌을 같은 테이블의 먼저 열린 음식 빌에 합친다.
 * 세션은 닫지 않고 합쳐진 주문으로만 옮긴다.
 */
async function foldSeparateOpenBillsIntoOldest(params: {
  storeCode: string
  tableName: string
  sessionId: number
  sessionOrderId: number
  /** 호출부가 미리 시작한 `listRecentOpenDineInOrders` 결과 — 없으면 여기서 조회 */
  openOrders?: OpenDineInAttachRow[]
}): Promise<OpenDineInAttachRow | null> {
  const tableName = String(params.tableName || '').trim()
  const sessionOrderId = Math.trunc(Number(params.sessionOrderId) || 0)
  if (!tableName) return null
  const rows = params.openOrders ?? (await listRecentOpenDineInOrders(params.storeCode))
  const attach = resolveQrBillAttach({
    sessionOrderId,
    tableName,
    openOrders: rows.map(toQrBillAttachCandidate),
  })
  const keepId = Math.trunc(Number(attach.targetOrderId) || 0)
  if (!keepId) return null
  const keep = rows.find((row) => Math.trunc(Number(row.id || 0)) === keepId)
  if (!keep?.id) return null
  const absorbIds = attach.absorbOrderIds.filter((id) => id !== keepId)
  // 미리 받아 둔 목록은 메뉴 검증 시간만큼 오래됐다. 합치기·세션 이동처럼 쓰기가 필요하면 최신 목록으로 다시 판정한다.
  if (params.openOrders && (absorbIds.length > 0 || keepId !== sessionOrderId)) {
    return foldSeparateOpenBillsIntoOldest({ ...params, openOrders: undefined })
  }
  if (absorbIds.length === 0) {
    if (keepId !== sessionOrderId && params.sessionId > 0) {
      await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${params.sessionId}`, {
        pos_order_id: keepId,
        updated_at: getBangkokDateTimeString(),
      })
      return keep
    }
    return null
  }

  let items = parseItemsJson(keep.items_json)
  let memo = String(keep.memo || '')
  let guestCount = Math.max(0, Math.trunc(Number(keep.guest_count) || 0))
  const absorbRows: OpenDineInAttachRow[] = []
  for (const absorbId of absorbIds) {
    const absorb = rows.find((row) => Math.trunc(Number(row.id || 0)) === absorbId)
    if (!absorb?.id) continue
    absorbRows.push(absorb)
    guestCount = Math.max(guestCount, Math.max(0, Math.trunc(Number(absorb.guest_count) || 0)))
    if (memoAlreadyAbsorbedOrder(memo, absorbId)) continue
    const existingIds = new Set(items.map((line) => String(line.id ?? '').trim()).filter(Boolean))
    const remapped = parseItemsJson(absorb.items_json)
      .map((line, index) => remapAbsorbedPosOrderLine(line, absorbId, index))
      .filter((line) => !existingIds.has(String(line.id ?? '').trim()))
    items = consolidatePosOrderLinesAfterMerge([...items, ...remapped])
    memo = appendPosOrderMergedKeepStamp(memo, { absorbOrderId: absorbId })
  }

  const { subtotal, pricing } = await computeQrTableOrderFinancials(params.storeCode, items)
  const now = getBangkokDateTimeString()
  await supabaseUpdateByFilter('pos_orders', `id=eq.${keepId}`, {
    items_json: JSON.stringify(items),
    subtotal,
    vat: pricing.vatFeeAmt,
    service_amt: pricing.serviceFeeAmt,
    total: pricing.finalTotal,
    guest_count: guestCount,
    memo,
    updated_at: now,
  })

  const sessionIds = new Set<number>()
  if (params.sessionId > 0) sessionIds.add(params.sessionId)
  try {
    const sessions = (await supabaseSelectFilter(
      'pos_qr_table_sessions',
      `store_code=eq.${encodeURIComponent(params.storeCode)}&status=in.(awaiting_entry,active)`,
      { limit: 40, select: 'id,table_name,pos_order_id' }
    )) as Array<{ id?: number; table_name?: string; pos_order_id?: number | null }>
    for (const row of sessions || []) {
      const id = Math.trunc(Number(row.id || 0))
      if (!id || !qrTableNamesMatch(row.table_name, tableName)) continue
      const linked = Math.trunc(Number(row.pos_order_id || 0))
      if (linked === keepId) continue
      if (linked === sessionOrderId || absorbIds.includes(linked)) sessionIds.add(id)
    }
  } catch (e) {
    console.error('qr fold list sessions:', e)
  }
  for (const id of sessionIds) {
    await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${id}`, {
      pos_order_id: keepId,
      updated_at: now,
    })
  }

  for (const absorb of absorbRows) {
    const absorbId = Math.trunc(Number(absorb.id || 0))
    if (!absorbId) continue
    await supabaseUpdateByFilter('pos_orders', `id=eq.${absorbId}`, {
      status: 'cancelled',
      memo: appendPosOrderMergedAbsorbStamp(absorb.memo, {
        keepOrderId: keepId,
        keepOrderNo: String(keep.order_no || ''),
      }),
      updated_at: now,
    })
  }

  return {
    ...keep,
    items_json: JSON.stringify(items),
    subtotal,
    total: pricing.finalTotal,
    guest_count: guestCount,
    memo,
    updated_at: now,
  }
}

/**
 * 홀 결제·취소 시 그 테이블에 남아 있는 QR 세션을 닫고,
 * 음식 없이 QR만 열어 생긴 빈 주문은 취소한다. 이미 결제된 주문은 건드리지 않는다.
 */
async function cancelEmptyQrShellOrdersOnTable(params: {
  storeCode: string
  tableName: string
  keepOrderId: number
}): Promise<void> {
  const rows = (await supabaseSelectFilter(
    'pos_orders',
    `store_code=eq.${encodeURIComponent(params.storeCode)}&table_name=eq.${encodeURIComponent(params.tableName)}&status=in.(${OPEN_DINE_IN_ORDER_STATUSES.join(',')})`,
    {
      limit: 20,
      select:
        'id,status,order_type,created_by,memo,items_json,payment_cash,payment_card,payment_qr,payment_other,payment_delivery_app',
    }
  )) as Array<{
    id?: number
    order_type?: string
    created_by?: string
    memo?: string
    items_json?: unknown
    payment_cash?: number
    payment_card?: number
    payment_qr?: number
    payment_other?: number
    payment_delivery_app?: number
  }>
  const nowIso = new Date().toISOString()
  for (const row of rows || []) {
    const id = Math.trunc(Number(row.id || 0))
    if (!id || id === params.keepOrderId) continue
    if (!isOpenDineInOrderType(row.order_type)) continue
    const paid =
      Number(row.payment_cash || 0) +
      Number(row.payment_card || 0) +
      Number(row.payment_qr || 0) +
      Number(row.payment_other || 0) +
      Number(row.payment_delivery_app || 0)
    if (paid > 0.005) continue
    if (posOrderItemsHaveFood(row.items_json)) continue
    const qrShell =
      isQrTableCreatedBy(row.created_by) || /\[QR테이블\]|\[QR Table\]/i.test(String(row.memo || ''))
    if (!qrShell) continue
    await supabaseUpdateByFilter('pos_orders', `id=eq.${id}`, {
      status: 'cancelled',
      updated_at: nowIso,
    })
  }
}

/** POS 결제·취소·환불 시 연결된 QR 세션을 closed 로 전환 (Realtime 영수증과 무관). */
export async function closeQrTableSessionsForPosOrder(params: {
  orderId: number
  reason?: string
}): Promise<number> {
  const orderId = Math.trunc(Number(params.orderId || 0))
  if (!orderId) return 0
  try {
    const orderRows = (await supabaseSelectFilter('pos_orders', `id=eq.${orderId}`, {
      limit: 1,
      select: 'id,store_code,table_name,order_type',
    })) as Array<{ store_code?: string; table_name?: string; order_type?: string }>
    const storeCode = String(orderRows?.[0]?.store_code || '').trim()
    const tableName = String(orderRows?.[0]?.table_name || '').trim()
    const dineIn = isOpenDineInOrderType(orderRows?.[0]?.order_type)
    const byOrder = (await supabaseSelectFilter(
      'pos_qr_table_sessions',
      `pos_order_id=eq.${orderId}&status=in.(awaiting_entry,active)`,
      { limit: 50, select: 'id' }
    )) as Array<{ id?: number }>
    const byTable =
      dineIn && storeCode && tableName
        ? ((await supabaseSelectFilter(
            'pos_qr_table_sessions',
            `store_code=eq.${encodeURIComponent(storeCode)}&table_name=eq.${encodeURIComponent(tableName)}&status=in.(awaiting_entry,active)`,
            { limit: 50, select: 'id' }
          )) as Array<{ id?: number }>)
        : []
    const ids = Array.from(
      new Set(
        [...(byOrder || []), ...(byTable || [])].map((r) => Math.trunc(Number(r.id || 0))).filter((id) => id > 0)
      )
    )
    const nowIso = new Date().toISOString()
    for (const id of ids) {
      await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${id}`, {
        status: 'closed',
        closed_at: nowIso,
        updated_at: nowIso,
      })
    }
    if (dineIn && storeCode && tableName) {
      await cancelEmptyQrShellOrdersOnTable({ storeCode, tableName, keepOrderId: orderId })
    }
    void params.reason
    return ids.length
  } catch (e) {
    // Schema not deployed yet — ignore
    const msg = e instanceof Error ? e.message : String(e)
    if (/pgrst205|schema_missing|pos_qr_table_sessions|could not find the table/i.test(msg)) return 0
    console.error('closeQrTableSessionsForPosOrder:', e)
    return 0
  }
}

export async function submitQrCart(params: {
  session: QrTableSession
  lines: QrCartLineInput[]
  timing?: ServerTiming
  /** 응답 뒤로 미뤄도 되는 후처리 — 라우트는 `after()`를 넘긴다. 없으면 즉시 await */
  deferAfterResponse?: (task: () => Promise<void>) => void
}): Promise<{ orderId: number; addedCount: number; order: QrGuestOrderSummary }> {
  const session = params.session
  const timing = params.timing
  if (session.status !== 'active' || !session.entryPaid) throw new Error('entry_not_ready')
  if (!session.posOrderId) throw new Error('order_missing')
  if (session.extrasPaymentModeResolved === 'prepay') {
    // Phase 3: allow submit but lines stay unpaid until extras QR — still add to order for kitchen after pay
    // For prepay extras we still add items then require pay before kitchen — simplify: reject until we issue batch
  }

  const tierId = Number(session.tierId || 0)
  const requestedIds = (params.lines || [])
    .map((line) => Math.floor(Number(line.menuId) || 0))
    .filter((id) => id > 0)

  const flavorIds = (params.lines || [])
    .flatMap((line) => [Math.floor(Number(line.menuId1) || 0), Math.floor(Number(line.menuId2) || 0)])
    .filter((id) => id > 0)
  const optionLookupIds = [...requestedIds, ...flavorIds]

  // byId가 끝나는 즉시 promo를 시작해, 다른 병렬 조회와 겹침 (기존: 전부 끝난 뒤 순차)
  const byIdPromise = loadCartMenusByIdsForStore(session.storeCode, optionLookupIds)
  const promoComposePromise = byIdPromise
    .then((map) => loadQrPromoComposeByPromoIds([...map.values()].map((m) => m.promo_id)))
    .catch((e) => {
      console.error('qr_table cart promo load:', e)
      return new Map<string, QrGuestPromoCompose>()
    })
  // 빌 합치기용 열린 주문 목록도 메뉴 검증과 동시에 시작 (검증 실패로 먼저 throw해도 unhandled rejection 없게 결과를 감싼다)
  const openOrdersPromise: Promise<{ rows: OpenDineInAttachRow[] } | { error: unknown }> =
    listRecentOpenDineInOrders(session.storeCode).then(
      (rows) => ({ rows }),
      (error: unknown) => ({ error })
    )
  const [
    included,
    extraAllow,
    byId,
    optionsByMenuIdRaw,
    flavorIdsByBanban,
    orderRows,
    soldOutLoad,
    storeSettings,
    optionStepSoldOut,
    banbanFlavorSoldOut,
    promoComposeById,
  ] = await Promise.all([
    tierId > 0 ? loadIncludedMenuIdSet(tierId, requestedIds) : Promise.resolve(new Set<number>()),
    tierId > 0
      ? loadExtraMenuAllowForCart(tierId, requestedIds)
      : Promise.resolve({ restricted: false, allowed: new Set<number>() }),
    byIdPromise,
    loadHallOptionsByMenuIds(requestedIds).catch((e) => {
      console.error('qr_table cart options load:', e)
      return new Map<number, QrGuestMenuOption[]>()
    }),
    loadBanbanFlavorIdsByMenuId(requestedIds),
    supabaseSelectFilter('pos_orders', `id=eq.${session.posOrderId}`, {
      limit: 1,
      select:
        'id,items_json,status,payment_qr,payment_cash,payment_card,payment_other,subtotal,total,store_code,order_no,table_name,guest_count,memo,updated_at',
    }) as Promise<
      Array<{
        id?: number
        items_json?: unknown
        status?: string
        payment_qr?: number
        payment_cash?: number
        payment_card?: number
        payment_other?: number
        subtotal?: number
        total?: number
        store_code?: string
        order_no?: string
        table_name?: string
        guest_count?: number
        memo?: string
        updated_at?: string
      }>
    >,
    loadStoreMenuSoldOutMap(session.storeCode).catch(() => ({
      byMenuId: new Map<number, string>(),
      schemaReady: false,
    })),
    loadQrOrderStoreSettings(session.storeCode),
    loadStoreOptionStepSoldOut(session.storeCode, { channel: 'storefront' }).catch(() => ({
      byKey: new Map<string, string>(),
      scopeByKey: new Map(),
      soldOutKeys: new Set<string>(),
      schemaReady: false,
    })),
    loadStoreBanbanFlavorSoldOut(session.storeCode, { channel: 'storefront' }).catch(() => ({
      byMenuId: new Map<number, string>(),
      scopeByMenuId: new Map(),
      soldOutMenuIds: new Set<string>(),
      schemaReady: false,
    })),
    promoComposePromise,
  ])
  timing?.mark('menus')
  const optionsByMenuId = filterHallOptionsByPartSoldOut(
    optionsByMenuIdRaw,
    optionStepSoldOut.soldOutKeys
  )
  const hiddenMenuIds = new Set(storeSettings.hiddenMenuIds || [])

  const order = orderRows?.[0]
  if (!order?.id) throw new Error('order_missing')
  const status = String(order.status || '').toLowerCase()
  if (status === 'paid' || status === 'cancelled' || status === 'completed') {
    throw new Error('order_closed')
  }

  const newLines: Array<Record<string, unknown>> = []
  let extrasSubtotal = 0
  const addedAt = getBangkokDateTimeString()

  for (const line of params.lines || []) {
    const menuId = Math.floor(Number(line.menuId) || 0)
    const qty = Math.min(99, Math.max(1, Math.floor(Number(line.qty) || 0)))
    if (!menuId || !qty) continue
    const menu = byId.get(menuId)
    if (!menu || hiddenMenuIds.has(menuId)) throw new Error(`menu_not_found:${menuId}`)
    if (
      isMenuSoldOutForStore({
        menuId,
        globalSoldOutDate: menu.sold_out_date,
        storeMap: soldOutLoad.byMenuId,
        useStoreScope: soldOutLoad.schemaReady,
      }) ||
      isMenuUnavailableDueToPartSoldOut(
        optionsByMenuIdRaw.get(menuId) || [],
        optionsByMenuId.get(menuId) || []
      )
    ) {
      throw new Error(`menu_sold_out:${menuId}`)
    }
    const isIncluded = included.has(menuId)
    if (!isIncluded && extraAllow.restricted && !extraAllow.allowed.has(menuId)) {
      throw new Error(`menu_not_in_extras:${menuId}`)
    }
    const menuId1 = Math.floor(Number(line.menuId1) || 0)
    const menuId2 = Math.floor(Number(line.menuId2) || 0)
    const isBanban =
      isBanbanMenu({
        isBanban: menu.is_banban === true,
        name: String(menu.name || ''),
        code: String(menu.code || ''),
      }) ||
      menuId1 > 0 ||
      menuId2 > 0
    let unitPrice = isIncluded ? 0 : asNum(menu.price)
    let lineName = String(menu.name || '')
    let optionId: string | undefined
    let optionCode: string | undefined
    let optionName = ''
    let optionIds: number[] | undefined
    if (isBanban) {
      if (!menuId1 || !menuId2 || menuId1 === menuId2) throw new Error('banban_required')
      const flavor1 = byId.get(menuId1)
      const flavor2 = byId.get(menuId2)
      if (!flavor1 || !flavor2) throw new Error('banban_flavor_missing')
      const allowedFlavors = flavorIdsByBanban.get(menuId)
      if (allowedFlavors && allowedFlavors.length > 0) {
        if (!allowedFlavors.includes(String(menuId1)) || !allowedFlavors.includes(String(menuId2))) {
          throw new Error('banban_flavor_missing')
        }
      }
      for (const flavorId of [menuId1, menuId2]) {
        const flavorRow = byId.get(flavorId)
        if (
          isMenuSoldOutForStore({
            menuId: flavorId,
            globalSoldOutDate: flavorRow?.sold_out_date,
            storeMap: soldOutLoad.byMenuId,
            useStoreScope: soldOutLoad.schemaReady,
          })
        ) {
          throw new Error(`menu_sold_out:${flavorId}`)
        }
        if (banbanFlavorSoldOut.soldOutMenuIds.has(String(flavorId))) {
          throw new Error(`banban_flavor_sold_out:${flavorId}`)
        }
      }
      const n1 = String(flavor1.name || '').trim()
      const n2 = String(flavor2.name || '').trim()
      lineName = `${lineName} (${n1} / ${n2})`
      unitPrice = qrGuestBanbanUnitPrice({
        buffetIncluded: isIncluded,
        banbanMenuPrice: asNum(menu.price),
      })
    } else {
      const resolved = resolveQrGuestLineOption({
        menuId,
        menuName: lineName,
        menuPrice: asNum(menu.price),
        buffetIncluded: isIncluded,
        menuOptions: optionsByMenuId.get(menuId) || [],
        optionIds: line.optionIds,
        requireOption: true,
      })
      if (!resolved.ok) throw new Error(resolved.error)
      lineName = resolved.name
      unitPrice = resolved.price
      optionId = resolved.optionId
      optionCode = resolved.optionCode
      optionName = resolved.optionName
      optionIds = resolved.optionIds.length ? resolved.optionIds : undefined
    }
    if (!isIncluded) extrasSubtotal += unitPrice * qty
    const guestNote = String(line.note || '').slice(0, 200).trim()
    const promoId = String(menu.promo_id ?? '').trim()
    const promoCompose = promoId && promoId !== '0' ? promoComposeById.get(promoId) : undefined
    let promoFields: Record<string, unknown> = {}
    if (promoCompose && promoCompose.lines.length > 0) {
      const resolved = resolveQrSetOrderSnapshot({
        promoId,
        promoCode: promoCompose.code,
        lines: promoCompose.lines,
        picks: parseQrPromoPicks(line.promoPicks),
      })
      if (!resolved.ok) throw new Error(resolved.error)
      if (resolved.promoItems.length > 0) {
        promoFields = {
          promoId: resolved.promoId,
          ...(resolved.promoCode ? { promoCode: resolved.promoCode } : {}),
          promoItems: resolved.promoItems,
        }
      }
    }
    const imageUrl = menuImageUrl(menu)
    newLines.push({
      id: `qr-${session.id}-${menuId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      menuId: String(menuId),
      name: lineName,
      price: unitPrice,
      qty,
      quantity: qty,
      ...(guestNote ? { note: guestNote } : {}),
      ...(imageUrl ? { imageUrl } : {}),
      buffetIncluded: isIncluded,
      buffetTierId: tierId || null,
      source: 'qr_table',
      kitchenPrinter: menu.kitchen_printer ?? null,
      qrPrepaid: false,
      addedAt,
      ...(optionId ? { optionId, optionId1: optionId } : {}),
      ...(optionCode ? { optionCode, optionCode1: optionCode } : {}),
      ...(optionName ? { optionName } : {}),
      ...(optionIds ? { optionIds } : {}),
      ...(menuId1 && menuId2 ? { menuId1: String(menuId1), menuId2: String(menuId2), isBanban: true } : {}),
      ...promoFields,
    })
  }
  if (!newLines.length) throw new Error('empty_cart')

  let billOrderId = session.posOrderId
  let billOrder = order
  try {
    const openOrders = await openOrdersPromise
    if ('error' in openOrders) throw openOrders.error
    const folded = await foldSeparateOpenBillsIntoOldest({
      storeCode: session.storeCode,
      tableName: String(session.tableName || order.table_name || ''),
      sessionId: session.id,
      sessionOrderId: session.posOrderId,
      openOrders: openOrders.rows,
    })
    if (folded?.id) {
      billOrderId = Math.trunc(Number(folded.id))
      billOrder = folded
    }
  } catch (e) {
    console.error('qr fold submit bills:', e)
  }
  timing?.mark('fold')

  // Extras prepay: stash pending amount and do not kitchen-print until paid
  const extrasPrepay = session.extrasPaymentModeResolved === 'prepay' && extrasSubtotal > 0.005
  if (extrasPrepay) {
    await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${session.id}`, {
      pending_extras_amount: Math.round(extrasSubtotal * 100) / 100,
      updated_at: getBangkokDateTimeString(),
    })
  }

  const kitchenDelta = extrasPrepay
    ? []
    : filterKitchenCartLinesForDineInAdd(
        newLines as Parameters<typeof filterKitchenCartLinesForDineInAdd>[0],
        [] as Parameters<typeof filterKitchenCartLinesForDineInAdd>[1]
      )
  // 주방 큐 등록은 pos_orders 쓰기와 동시에 시작한다. POS는 QR 주방 전표를 pos_print_jobs로만 인쇄하므로
  // 주문 UPDATE와의 도착 순서에 의존하지 않는다. 응답 전에 반드시 끝까지 await한다(서버리스에서 유실 방지).
  const kitchenOrder = billOrder
  const kitchenOrderId = billOrderId
  const kitchenEnqueuePromise: Promise<void> = kitchenDelta.length
    ? (async () => {
        try {
          const lineIds = newLines.map((line) => String(line.id || '')).filter(Boolean).join(',')
          const kitchenRound = resolvePosOrderRoundForLineIds(
            [...parseItemsJson((kitchenOrder as { items_json?: unknown }).items_json), ...newLines],
            newLines.map((line) => String(line.id || ''))
          )
          await enqueueKitchenPrintJob({
            storeCode: session.storeCode,
            orderId: kitchenOrderId,
            orderNo: String(kitchenOrder.order_no || '').trim() || null,
            source: 'qr_table_submit',
            dedupeKey: `order:${kitchenOrderId}:kitchen:qr:${lineIds || addedAt}`,
            payload: {
              action: 'update_order',
              orderType: 'dine_in',
              kitchenLines: kitchenDelta,
              orderNo: String(kitchenOrder.order_no || '').trim(),
              tableName: String(session.tableName || kitchenOrder.table_name || '').trim(),
              memo: String(kitchenOrder.memo || '').trim(),
              guestCount: Number(session.guestCount ?? kitchenOrder.guest_count ?? 0) || undefined,
              ...(kitchenRound ? { roundNo: kitchenRound.round, roundAtMs: kitchenRound.atMs } : {}),
            },
          })
        } catch (e) {
          console.error('qr_table_submit kitchen enqueue:', e)
        }
      })()
    : Promise.resolve()

  const cartOrderSelect =
    'id,items_json,status,payment_qr,payment_cash,payment_card,payment_other,subtotal,total,store_code,order_no,table_name,guest_count,memo,updated_at'
  let liveOrder = billOrder
  let nextItems: Array<Record<string, unknown>> = []
  let subtotal = 0
  let pricing = { vatFeeAmt: 0, serviceFeeAmt: 0, finalTotal: 0 }
  let didMutateItems = false
  const maxCartWriteAttempts = 5
  // attempt 0은 fold/초기 select로 이미 가진 billOrder 재사용 — 불필요한 1회 SELECT 제거. 충돌 시에만 재조회.
  try {
    for (let attempt = 0; attempt < maxCartWriteAttempts; attempt++) {
      let row: (typeof orderRows)[number] | null | undefined = resolveQrCartCasBaseRow({
        attempt,
        billOrderId,
        cachedOrder: billOrder,
      })
      if (!row?.id) {
        const latestRows = (await supabaseSelectFilter('pos_orders', `id=eq.${billOrderId}`, {
          limit: 1,
          select: cartOrderSelect,
        })) as typeof orderRows
        row = latestRows?.[0]
      }
      if (!row?.id) throw new Error('order_missing')
      const st = String(row.status || '').toLowerCase()
      if (st === 'paid' || st === 'cancelled' || st === 'completed') throw new Error('order_closed')
      liveOrder = row
      const latest = parseItemsJson(row.items_json)
      if (qrCartItemsAlreadyContainLines(latest, newLines)) {
        nextItems = latest
        const financials = await computeQrTableOrderFinancials(session.storeCode, nextItems)
        subtotal = financials.subtotal
        pricing = financials.pricing
        break
      }
      nextItems = mergeQrCartItemsForCasWrite(latest, newLines)
      const financials = await computeQrTableOrderFinancials(session.storeCode, nextItems)
      subtotal = financials.subtotal
      pricing = financials.pricing
      const now = getBangkokDateTimeString()
      const patch = {
        items_json: JSON.stringify(nextItems),
        subtotal,
        vat: pricing.vatFeeAmt,
        service_amt: pricing.serviceFeeAmt,
        total: pricing.finalTotal,
        updated_at: now,
      }
      const prevUpdatedAt = String(row.updated_at || '').trim()
      if (prevUpdatedAt && attempt < maxCartWriteAttempts - 1) {
        const casRows = await supabaseUpdateByFilterReturning(
          'pos_orders',
          `id=eq.${billOrderId}&updated_at=eq.${encodeURIComponent(prevUpdatedAt)}`,
          patch
        )
        if (!Array.isArray(casRows) || casRows.length === 0) continue
        didMutateItems = true
        break
      }
      await supabaseUpdateByFilter('pos_orders', `id=eq.${billOrderId}`, patch)
      didMutateItems = true
      break
    }
  } finally {
    await kitchenEnqueuePromise
  }
  timing?.mark('write')

  // 메뉴가 실제로 추가된 뒤에만 대기 중 계산 QR 무효화(재시도 제출로 발행 QR을 지우지 않음).
  // 계산 QR 재사용은 금액 일치도 검사하므로 응답 직후로 미뤄도 옛 금액 QR이 재사용되지 않는다.
  if (didMutateItems) {
    const clearPendingBill = async () => {
      try {
        await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${session.id}`, {
          pending_bill_partner_txn_id: null,
          pending_bill_amount: 0,
          updated_at: getBangkokDateTimeString(),
        })
      } catch (e) {
        console.error('qr_table_submit clear pending bill:', e)
      }
    }
    if (params.deferAfterResponse) params.deferAfterResponse(clearPendingBill)
    else await clearPendingBill()
  }

  const orderSummary = buildGuestOrderSummaryFromOrderRow({
    orderId: billOrderId,
    items: nextItems,
    subtotal,
    total: pricing.finalTotal,
    paymentQr: liveOrder.payment_qr,
    paymentCash: liveOrder.payment_cash,
    paymentCard: liveOrder.payment_card,
    paymentOther: liveOrder.payment_other,
    status: liveOrder.status,
  })

  return { orderId: billOrderId, addedCount: newLines.length, order: orderSummary }
}

/** Staff: change guest count. Increase adds buffet entry qty; decrease staff-only (never below 1). */
export async function adjustQrSessionGuestCount(params: {
  sessionId: number
  newGuestCount: number
  staffLabel?: string
}): Promise<QrTableSession> {
  const session = await loadSessionById(params.sessionId)
  if (!session) throw new Error('session_not_found')
  if (session.status === 'closed' || session.status === 'expired') throw new Error('session_closed')
  if (!session.tierId || session.tierPriceSnapshot <= 0) {
    // à la carte: only update guest_count on session/order
    const nextCount = Math.min(99, Math.max(1, Math.floor(Number(params.newGuestCount) || 1)))
    const now = getBangkokDateTimeString()
    await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${session.id}`, {
      guest_count: nextCount,
      updated_at: now,
    })
    if (session.posOrderId) {
      await supabaseUpdateByFilter('pos_orders', `id=eq.${session.posOrderId}`, {
        guest_count: nextCount,
        updated_at: now,
      })
    }
    void params.staffLabel
    const next = await loadSessionById(session.id)
    if (!next) throw new Error('session_not_found')
    return next
  }

  const nextCount = Math.min(99, Math.max(1, Math.floor(Number(params.newGuestCount) || 1)))
  const prevCount = session.guestCount
  if (nextCount === prevCount) return session

  if (!session.posOrderId) throw new Error('order_missing')
  const orderRows = (await supabaseSelectFilter('pos_orders', `id=eq.${session.posOrderId}`, {
    limit: 1,
    select: 'id,items_json,status',
  })) as Array<{ id?: number; items_json?: unknown; status?: string }>
  const order = orderRows?.[0]
  if (!order?.id) throw new Error('order_missing')
  if (['paid', 'cancelled', 'completed'].includes(String(order.status || '').toLowerCase())) {
    throw new Error('order_closed')
  }

  const items = parseItemsJson(order.items_json)
  const entryIdx = items.findIndex((it) => it.isBuffetEntry === true)
  const entryTotal = Math.round(session.tierPriceSnapshot * nextCount * 100) / 100
  if (entryIdx >= 0) {
    items[entryIdx] = {
      ...items[entryIdx],
      qty: nextCount,
      quantity: nextCount,
      price: session.tierPriceSnapshot,
      name: String(items[entryIdx].name || '').replace(/×\s*\d+/, `× ${nextCount}`),
    }
  } else if (nextCount > 0) {
    items.unshift({
      id: `buffet-entry-${session.id}`,
      name: `[Buffet] entry × ${nextCount}`,
      price: session.tierPriceSnapshot,
      qty: nextCount,
      quantity: nextCount,
      note: '',
      isBuffetEntry: true,
      buffetTierId: session.tierId,
      source: 'qr_table',
      kitchenPrinter: 0,
      addedAt: getBangkokDateTimeString(),
    })
  }

  const { subtotal, pricing } = await computeQrTableOrderFinancials(session.storeCode, items)
  const now = getBangkokDateTimeString()
  await supabaseUpdateByFilter('pos_orders', `id=eq.${session.posOrderId}`, {
    items_json: JSON.stringify(items),
    subtotal,
    vat: pricing.vatFeeAmt,
    service_amt: pricing.serviceFeeAmt,
    total: pricing.finalTotal,
    guest_count: nextCount,
    updated_at: now,
  })
  await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${session.id}`, {
    guest_count: nextCount,
    entry_total: entryTotal,
    updated_at: now,
  })
  void params.staffLabel
  const next = await loadSessionById(session.id)
  if (!next) throw new Error('session_not_found')
  return next
}

export async function issueExtrasPayQr(sessionId: number): Promise<{
  partnerTransactionId: string
  qrPayload: string
  qrAmount: number
}> {
  const session = await loadSessionById(sessionId)
  if (!session) throw new Error('session_not_found')
  await assertGuestTableQrPayAllowed(session.storeCode)
  if (session.extrasPaymentModeResolved !== 'prepay') throw new Error('extras_not_prepay')
  if (!session.posOrderId) throw new Error('order_missing')

  const rows = (await supabaseSelectFilter('pos_qr_table_sessions', `id=eq.${sessionId}`, {
    limit: 1,
    select: 'pending_extras_amount,pending_extras_partner_txn_id',
  })) as Array<{
    pending_extras_amount?: number | string | null
    pending_extras_partner_txn_id?: string | null
  }>
  const amount = Math.max(0, asNum(rows?.[0]?.pending_extras_amount))
  if (amount < 1) throw new Error('amount_below_minimum')
  const reuseExtras = resolveQrBillPayPendingReuse({
    pendingPartnerTxnId: rows?.[0]?.pending_extras_partner_txn_id,
    pendingAmount: amount,
    currentBalanceDue: amount,
  })
  const partnerTransactionId =
    reuseExtras.reuse && reuseExtras.partnerTxnId
      ? reuseExtras.partnerTxnId
      : `QTX${session.id}${Date.now()}`.slice(0, 32)

  const tenantId = await resolveTenantIdForStoreCode(session.storeCode)
  const gen = await generateMemberPortalKbankQr({
    amount,
    orderId: session.posOrderId,
    storeCode: session.storeCode,
    tenantId: tenantId || undefined,
    partnerTransactionId,
  })
  if (!gen.ok || !gen.qrPayload) throw new Error(gen.statusMessage || 'qr_failed')

  await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${sessionId}`, {
    pending_extras_partner_txn_id: gen.partnerTransactionId,
    updated_at: getBangkokDateTimeString(),
  })

  return {
    partnerTransactionId: gen.partnerTransactionId,
    qrPayload: gen.qrPayload,
    qrAmount: amount,
  }
}

export async function pollExtrasPayStatus(
  sessionId: number,
  opts?: { timeoutMs?: number }
): Promise<{ paid: boolean }> {
  const session = await loadSessionById(sessionId)
  if (!session) throw new Error('session_not_found')
  if (!session.posOrderId) throw new Error('order_missing')

  const sessRows = (await supabaseSelectFilter('pos_qr_table_sessions', `id=eq.${sessionId}`, {
    limit: 1,
    select: 'pending_extras_partner_txn_id,pending_extras_amount',
  })) as Array<{
    pending_extras_partner_txn_id?: string | null
    pending_extras_amount?: number | string | null
  }>
  const partnerTxn = String(sessRows?.[0]?.pending_extras_partner_txn_id || '').trim()
  const amount = asNum(sessRows?.[0]?.pending_extras_amount)
  if (!partnerTxn || amount < 0.005) return { paid: false }

  const runtime = await resolveKbankRuntimeForStoreCode(session.storeCode)
  try {
    const result = await checkKbankQrStatus(
      {
        orderId: session.posOrderId || undefined,
        partnerTransactionId: partnerTxn,
        originalTransactionId: partnerTxn,
        payload: { origPartnerTxnUid: partnerTxn },
      },
      { runtime, ...(opts?.timeoutMs ? { timeoutMs: opts.timeoutMs } : {}) }
    )
    const response =
      result.response && typeof result.response === 'object'
        ? (result.response as Record<string, unknown>)
        : {}
    if (isKbankInquiryPayloadApproved(response)) {
      await finalizeExtrasPrepay(session, amount)
      return { paid: true }
    }
  } catch {
    /* pending */
  }
  return { paid: false }
}

async function finalizeExtrasPrepay(session: QrTableSession & { secretHash?: string }, amount: number) {
  if (!session.posOrderId) return
  const orderRows = (await supabaseSelectFilter('pos_orders', `id=eq.${session.posOrderId}`, {
    limit: 1,
    select: 'id,items_json,payment_qr,status,order_no,table_name,guest_count,memo',
  })) as Array<{
    id?: number
    items_json?: unknown
    payment_qr?: number
    status?: string
    order_no?: string
    table_name?: string
    guest_count?: number
    memo?: string
  }>
  const order = orderRows?.[0]
  if (!order?.id) return
  if (String(order.status || '').toLowerCase() === 'paid') return

  const items = parseItemsJson(order.items_json)
  const newlyPrepaid = markNewlyPrepaidQrExtraLines(items)
  const nextQr = Math.round((asNum(order.payment_qr) + amount) * 100) / 100
  const now = getBangkokDateTimeString()
  await supabaseUpdateByFilter('pos_orders', `id=eq.${session.posOrderId}`, {
    items_json: JSON.stringify(items),
    payment_qr: nextQr,
    updated_at: now,
  })
  await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${session.id}`, {
    pending_extras_partner_txn_id: null,
    pending_extras_amount: 0,
    updated_at: now,
  })

  const toPrint = newlyPrepaid
  if (toPrint.length) {
    await enqueueKitchenPrintJob({
      storeCode: session.storeCode,
      orderId: session.posOrderId,
      source: 'qr_table_extras_paid',
      dedupeKey: `order:${session.posOrderId}:kitchen:extras:${partnerDedupe(amount)}`,
      payload: {
        action: 'update_order',
        orderType: 'dine_in',
        kitchenLines: toPrint,
        orderNo: String(order.order_no || '').trim(),
        tableName: String(session.tableName || order.table_name || '').trim(),
        memo: String(order.memo || '').trim(),
        guestCount: Number(session.guestCount ?? order.guest_count ?? 0) || undefined,
      },
    })
  }
}

function partnerDedupe(amount: number): string {
  return `${Math.round(amount * 100)}`
}

export async function getGuestOrderSummary(session: QrTableSession): Promise<QrGuestOrderSummary> {
  if (!session.posOrderId) {
    return {
      orderId: null,
      items: [],
      subtotal: 0,
      total: 0,
      paymentQr: 0,
      balanceDue: 0,
      status: 'none',
    }
  }
  const rows = (await supabaseSelectFilter('pos_orders', `id=eq.${session.posOrderId}`, {
    limit: 1,
    select: 'id,items_json,subtotal,total,payment_qr,payment_cash,payment_card,payment_other,status',
  })) as Array<{
    id?: number
    items_json?: unknown
    subtotal?: number
    total?: number
    payment_qr?: number
    payment_cash?: number
    payment_card?: number
    payment_other?: number
    status?: string
  }>
  const order = rows?.[0]
  if (!order?.id) {
    return {
      orderId: null,
      items: [],
      subtotal: 0,
      total: 0,
      paymentQr: 0,
      balanceDue: 0,
      status: 'none',
    }
  }
  return buildGuestOrderSummaryFromOrderRow({
    orderId: order.id,
    items: parseItemsJson(order.items_json),
    subtotal: asNum(order.subtotal),
    total: asNum(order.total),
    paymentQr: order.payment_qr,
    paymentCash: order.payment_cash,
    paymentCard: order.payment_card,
    paymentOther: order.payment_other,
    status: order.status,
  })
}

/** 게스트 테이블 잔액(전액) PromptPay QR — 결제 완료 시 주문 paid → 카운터 영수증 자동인쇄 */
export async function issueBillPayQr(sessionId: number): Promise<{
  partnerTransactionId: string
  qrPayload: string
  qrAmount: number
  balanceDue: number
  orderId: number | null
}> {
  const session = await loadSessionById(sessionId)
  if (!session) throw new Error('session_not_found')
  await assertGuestTableQrPayAllowed(session.storeCode)
  if (session.status !== 'active') throw new Error('session_closed')
  if (!session.entryPaid) throw new Error('entry_not_ready')
  if (!session.posOrderId) throw new Error('order_missing')

  const summary = await getGuestOrderSummary(session)
  if (String(summary.status || '').toLowerCase() === 'paid') throw new Error('order_already_paid')
  const amount = Math.max(0, Math.round(summary.balanceDue * 100) / 100)
  if (amount < 1) throw new Error('nothing_to_pay')

  // 별도메뉴 선결제 대기 중이면 잔액 QR과 충돌 방지
  const sessRows = (await supabaseSelectFilter('pos_qr_table_sessions', `id=eq.${sessionId}`, {
    limit: 1,
    select: 'pending_extras_amount,pending_bill_partner_txn_id,pending_bill_amount',
  })) as Array<{
    pending_extras_amount?: number | string | null
    pending_bill_partner_txn_id?: string | null
    pending_bill_amount?: number | string | null
  }>
  if (asNum(sessRows?.[0]?.pending_extras_amount) >= 1) throw new Error('extras_pay_pending')

  const reuseBill = resolveQrBillPayPendingReuse({
    pendingPartnerTxnId: sessRows?.[0]?.pending_bill_partner_txn_id,
    pendingAmount: sessRows?.[0]?.pending_bill_amount,
    currentBalanceDue: amount,
  })
  /** 느린 망·버튼 재시도: 잔액 동일하면 새 KBank QR/txn 을 만들지 않음(이중 스캔·이중 입금 방지) */
  const partnerTransactionId =
    reuseBill.reuse && reuseBill.partnerTxnId
      ? reuseBill.partnerTxnId
      : `QTB${session.id}${Date.now()}`.slice(0, 32)

  const tenantId = await resolveTenantIdForStoreCode(session.storeCode)
  const gen = await generateMemberPortalKbankQr({
    amount,
    orderId: session.posOrderId,
    storeCode: session.storeCode,
    tenantId: tenantId || undefined,
    partnerTransactionId,
  })
  if (!gen.ok || !gen.qrPayload) throw new Error(gen.statusMessage || 'qr_failed')

  await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${sessionId}`, {
    pending_bill_partner_txn_id: gen.partnerTransactionId,
    pending_bill_amount: amount,
    updated_at: getBangkokDateTimeString(),
  })

  return {
    partnerTransactionId: gen.partnerTransactionId,
    qrPayload: gen.qrPayload,
    qrAmount: amount,
    balanceDue: amount,
    orderId: summary.orderId,
  }
}

export async function pollBillPayStatus(
  sessionId: number,
  opts?: { timeoutMs?: number }
): Promise<{
  paid: boolean
  partialPaid?: boolean
  balanceDue: number
  order?: QrGuestOrderSummary
}> {
  const session = await loadSessionById(sessionId)
  if (!session) throw new Error('session_not_found')
  if (!session.posOrderId) throw new Error('order_missing')

  const summary = await getGuestOrderSummary(session)
  if (String(summary.status || '').toLowerCase() === 'paid') {
    // 웹훅이 status=paid만 찍고 payment_qr/세션을 안 닫은 경우 → 백필·종료
    const sessRowsEarly = (await supabaseSelectFilter('pos_qr_table_sessions', `id=eq.${sessionId}`, {
      limit: 1,
      select: 'pending_bill_amount,status',
    })) as Array<{ pending_bill_amount?: number | string | null; status?: string | null }>
    const pendingAmt = asNum(sessRowsEarly?.[0]?.pending_bill_amount)
    const sessOpen = ['awaiting_entry', 'active'].includes(
      String(sessRowsEarly?.[0]?.status || '').toLowerCase()
    )
    if (sessOpen || pendingAmt >= 0.005 || summary.paymentQr < 0.005) {
      // pending만 반영(summary.total로 부풀리지 않음). 0이면 이미 paid 분기에서 gap 보정.
      await finalizeBillPayByQr(session, pendingAmt)
    }
    const next = await getGuestOrderSummary({ ...session })
    return { paid: true, balanceDue: 0, order: next }
  }
  // 잔액 0인데 status 미결제면 paid로 확정·세션 종료 (테이블 미닫힘 방지).
  // paidAmount=0 → payment_qr 가산 없이, 채널 합이 total을 덮을 때만 markPaid.
  if (summary.balanceDue < 0.005) {
    await finalizeBillPayByQr(session, 0)
    const next = await getGuestOrderSummary({ ...session })
    return { paid: true, balanceDue: 0, order: next }
  }

  const sessRows = (await supabaseSelectFilter('pos_qr_table_sessions', `id=eq.${sessionId}`, {
    limit: 1,
    select: 'pending_bill_partner_txn_id,pending_bill_amount',
  })) as Array<{
    pending_bill_partner_txn_id?: string | null
    pending_bill_amount?: number | string | null
  }>
  const partnerTxn = String(sessRows?.[0]?.pending_bill_partner_txn_id || '').trim()
  const amount = asNum(sessRows?.[0]?.pending_bill_amount)
  if (!partnerTxn || amount < 0.005) {
    return { paid: false, balanceDue: summary.balanceDue, order: summary }
  }

  const runtime = await resolveKbankRuntimeForStoreCode(session.storeCode)
  try {
    const result = await checkKbankQrStatus(
      {
        orderId: session.posOrderId || undefined,
        partnerTransactionId: partnerTxn,
        originalTransactionId: partnerTxn,
        payload: { origPartnerTxnUid: partnerTxn },
      },
      { runtime, ...(opts?.timeoutMs ? { timeoutMs: opts.timeoutMs } : {}) }
    )
    const response =
      result.response && typeof result.response === 'object'
        ? (result.response as Record<string, unknown>)
        : {}
    if (isKbankInquiryPayloadApproved(response)) {
      await recordQrBillPayKbankAttempts({
        orderId: session.posOrderId,
        partnerTxn,
        amount,
        response,
        statusCode: String(response.statusCode || ''),
        statusMessage: String(response.statusMessage || response.txnStatus || 'approved'),
      })
      const fin = await finalizeBillPayByQr(session, amount, response)
      const next = await getGuestOrderSummary({ ...session })
      if (fin.fullyPaid) {
        return { paid: true, balanceDue: 0, order: next }
      }
      return {
        paid: false,
        partialPaid: fin.payAmt >= 0.005,
        balanceDue: next.balanceDue,
        order: next,
      }
    }
  } catch {
    /* pending */
  }
  return { paid: false, balanceDue: summary.balanceDue, order: summary }
}

function resolveQrBillPayVoidTxnFields(
  response: Record<string, unknown>,
  partnerTxn: string
): { approval_code: string; trace_no: string } {
  const paymentTxn = extractKbankPaymentTxnNo(response).trim()
  if (isKbankPaymentTxnNo(paymentTxn)) {
    return { approval_code: paymentTxn.slice(0, 20), trace_no: paymentTxn.slice(0, 40) }
  }
  const sessionTxn = extractKbankQrSessionTxnNo(response).trim() || partnerTxn.trim()
  if (isKbankQrSessionTxnNo(sessionTxn) || sessionTxn) {
    return {
      approval_code: sessionTxn.slice(0, 20),
      trace_no: sessionTxn.slice(0, 40),
    }
  }
  return { approval_code: partnerTxn.slice(0, 20), trace_no: partnerTxn.slice(0, 40) }
}

/** Void·매출정정용 — Generate attempt 승인 + STATUS attempt 기록 */
async function recordQrBillPayKbankAttempts(params: {
  orderId: number
  partnerTxn: string
  amount: number
  response: Record<string, unknown>
  statusCode?: string
  statusMessage?: string
}) {
  const { orderId, partnerTxn, amount, response, statusCode, statusMessage } = params
  if (!(orderId > 0) || !partnerTxn) return
  const txnFields = resolveQrBillPayVoidTxnFields(response, partnerTxn)
  const nowIso = new Date().toISOString()
  try {
    await supabaseUpdateByFilter(
      'pos_payment_attempts',
      `local_tx_id=eq.${encodeURIComponent(partnerTxn.slice(0, 40))}`,
      {
        order_id: orderId,
        status: 'approved',
        response_code: statusCode || null,
        response_text: statusMessage || 'approved',
        approved_amount: amount,
        ...txnFields,
      }
    )
  } catch (e) {
    console.error('recordQrBillPayKbankAttempts update generate:', e)
  }
  try {
    await supabaseInsert('pos_payment_attempts', {
      order_id: orderId,
      local_tx_id: `QTBCHK${Date.now()}`.slice(0, 40),
      provider: 'kbank_qr_api',
      mode: 'openapi',
      tx_code: 'STATUS',
      bank_id: 'KBANK',
      request_amount: amount,
      approved_amount: amount,
      response_code: statusCode || null,
      response_text: statusMessage || 'approved',
      status: 'approved',
      ...txnFields,
      created_at: nowIso,
    })
  } catch (e) {
    console.error('recordQrBillPayKbankAttempts insert status:', e)
  }
}

async function finalizeBillPayByQr(
  session: QrTableSession & { secretHash?: string },
  amount: number,
  bankResponse?: Record<string, unknown>
): Promise<{ fullyPaid: boolean; payAmt: number }> {
  if (!session.posOrderId) return { fullyPaid: false, payAmt: 0 }
  const orderRows = (await supabaseSelectFilter('pos_orders', `id=eq.${session.posOrderId}`, {
    limit: 1,
    select: 'id,payment_qr,payment_cash,payment_card,payment_other,payment_delivery_app,total,status,paid_at',
  })) as Array<{
    id?: number
    payment_qr?: number
    payment_cash?: number
    payment_card?: number
    payment_other?: number
    payment_delivery_app?: number
    total?: number
    status?: string
    paid_at?: string | null
  }>
  const order = orderRows?.[0]
  if (!order?.id) return { fullyPaid: false, payAmt: 0 }

  const nowIso = new Date().toISOString()
  const priorQr = asNum(order.payment_qr)
  const priorPaySum =
    asNum(order.payment_cash) +
    asNum(order.payment_card) +
    priorQr +
    asNum(order.payment_other) +
    asNum(order.payment_delivery_app)
  const orderTotal = asNum(order.total)
  const remainBefore = Math.max(0, Math.round((orderTotal - priorPaySum) * 100) / 100)

  if (String(order.status || '').toLowerCase() === 'paid') {
    // 웹훅 status-only: 채널 합이 total 미만이면 payment_qr에 잔액 백필 (입장료 QR은 유지)
    // payment_qr CAS — poll+웹훅 동시 백필로 금액이 두 번 더해지지 않게
    if (remainBefore >= 0.005) {
      const nextBackfill = Math.round((priorQr + remainBefore) * 100) / 100
      await supabaseUpdateByFilterReturning(
        'pos_orders',
        `id=eq.${order.id}&payment_qr=eq.${formatQrBillPayAmountEq(priorQr)}`,
        {
          payment_qr: nextBackfill,
          paid_at: order.paid_at || nowIso,
          updated_at: nowIso,
        }
      )
    }
    await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${session.id}`, {
      pending_bill_partner_txn_id: null,
      pending_bill_amount: 0,
      updated_at: nowIso,
    })
    await closeQrTableSessionsForPosOrder({ orderId: order.id, reason: 'paid' })
    return { fullyPaid: true, payAmt: remainBefore }
  }

  const settlement = resolveQrBillPaySettlement({
    orderTotal,
    paymentCash: order.payment_cash,
    paymentCard: order.payment_card,
    paymentQr: order.payment_qr,
    paymentOther: order.payment_other,
    paymentDeliveryApp: order.payment_delivery_app,
    paidAmount: amount,
  })
  const payAmt = settlement.payAmt
  const nextQr = settlement.nextPaymentQr

  const sessRows = (await supabaseSelectFilter('pos_qr_table_sessions', `id=eq.${session.id}`, {
    limit: 1,
    select: 'pending_bill_partner_txn_id',
  })) as Array<{ pending_bill_partner_txn_id?: string | null }>
  const partnerTxn = String(sessRows?.[0]?.pending_bill_partner_txn_id || '').trim()
  const linkposPatch: Record<string, string> = {}
  if (bankResponse && partnerTxn) {
    const txnFields = resolveQrBillPayVoidTxnFields(bankResponse, partnerTxn)
    if (txnFields.approval_code) linkposPatch.linkpos_approval_code = txnFields.approval_code
    if (txnFields.trace_no) linkposPatch.linkpos_trace_no = txnFields.trace_no
  }

  /** payment_qr + status CAS — 웹훅·poll 동시 확정 시 한 번만 반영 */
  const casFilter = `id=eq.${session.posOrderId}&status=not.in.(paid,completed)&payment_qr=eq.${formatQrBillPayAmountEq(priorQr)}`

  if (!settlement.markPaid) {
    // 부분 입금: 영수증 자동인쇄(unpaid→paid) 금지. 세션·주문은 열어 두고 잔액 재결제.
    const partialRows = await supabaseUpdateByFilterReturning('pos_orders', casFilter, {
      payment_qr: nextQr,
      updated_at: nowIso,
      ...linkposPatch,
    })
    if (!Array.isArray(partialRows) || partialRows.length === 0) {
      // 다른 확정이 먼저 씀 — 재조회로 이미 반영됐으면 성공으로 취급(금액 재가산 금지)
      const again = (await supabaseSelectFilter('pos_orders', `id=eq.${session.posOrderId}`, {
        limit: 1,
        select: 'payment_qr,payment_cash,payment_card,payment_other,payment_delivery_app,total,status',
      })) as Array<{
        payment_qr?: number
        payment_cash?: number
        payment_card?: number
        payment_other?: number
        payment_delivery_app?: number
        total?: number
        status?: string
      }>
      const row = again?.[0]
      const settled = resolveQrBillPaySettlement({
        orderTotal: asNum(row?.total),
        paymentCash: row?.payment_cash,
        paymentCard: row?.payment_card,
        paymentQr: row?.payment_qr,
        paymentOther: row?.payment_other,
        paymentDeliveryApp: row?.payment_delivery_app,
        paidAmount: 0,
      })
      return {
        fullyPaid: settled.markPaid || String(row?.status || '').toLowerCase() === 'paid',
        payAmt: 0,
      }
    }
    await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${session.id}`, {
      pending_bill_partner_txn_id: null,
      pending_bill_amount: 0,
      updated_at: nowIso,
    })
    return { fullyPaid: false, payAmt }
  }

  // unpaid → paid: POS Realtime이 카운터 결제 영수증 자동인쇄
  const paidRows = await supabaseUpdateByFilterReturning('pos_orders', casFilter, {
    payment_qr: nextQr,
    status: 'paid',
    paid_at: nowIso,
    updated_at: nowIso,
    ...linkposPatch,
  })
  if (!Array.isArray(paidRows) || paidRows.length === 0) {
    // 이미 다른 경로에서 paid — payment_qr 재가산·Realtime 재트리거 금지
    await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${session.id}`, {
      pending_bill_partner_txn_id: null,
      pending_bill_amount: 0,
      updated_at: nowIso,
    })
    await closeQrTableSessionsForPosOrder({ orderId: session.posOrderId, reason: 'paid' })
    return { fullyPaid: true, payAmt: 0 }
  }
  await supabaseUpdateByFilter('pos_qr_table_sessions', `id=eq.${session.id}`, {
    pending_bill_partner_txn_id: null,
    pending_bill_amount: 0,
    status: 'closed',
    closed_at: nowIso,
    updated_at: nowIso,
  })

  try {
    await ensurePosOrderLoyaltyApplied(session.posOrderId)
  } catch {
    /* loyalty optional — do not undo paid */
  }
  return { fullyPaid: true, payAmt }
}

/**
 * KBank 웹훅 등 — orderId만으로 QR 테이블 계산서 결제 확정(payment_qr 기록 + 세션 종료).
 * member_portal finalize 와 달리 created_by=qr_table: 전용.
 */
export async function finalizeQrTableBillPayFromOrderId(params: {
  orderId: number
  paymentQrAmount?: number
  partnerTransactionId?: string
  bankResponse?: Record<string, unknown>
}): Promise<{ ok: boolean; reason?: string }> {
  const orderId = Math.trunc(Number(params.orderId || 0))
  if (!orderId) return { ok: false, reason: 'bad_order_id' }

  const orderRows = (await supabaseSelectFilter('pos_orders', `id=eq.${orderId}`, {
    limit: 1,
    select:
      'id,created_by,payment_qr,payment_cash,payment_card,payment_other,total,status,paid_at',
  })) as Array<{
    id?: number
    created_by?: string | null
    payment_qr?: number
    payment_cash?: number
    payment_card?: number
    payment_other?: number
    total?: number
    status?: string
    paid_at?: string | null
  }>
  const order = orderRows?.[0]
  if (!order?.id) return { ok: false, reason: 'order_not_found' }
  if (!isQrTableCreatedBy(order.created_by)) return { ok: false, reason: 'not_qr_table' }

  let session: (QrTableSession & { secretHash: string }) | null = null
  const sidFromCreatedBy = parseQrTableSessionIdFromCreatedBy(order.created_by)
  if (sidFromCreatedBy) {
    session = await loadSessionById(sidFromCreatedBy)
  }
  if (!session) {
    const sessRows = (await supabaseSelectFilter('pos_qr_table_sessions', `pos_order_id=eq.${orderId}`, {
      limit: 1,
      order: 'id.desc',
      select: 'id',
    })) as Array<{ id?: number }>
    const sid = Math.trunc(Number(sessRows?.[0]?.id || 0))
    if (sid > 0) session = await loadSessionById(sid)
  }

  let amount = Math.max(0, asNum(params.paymentQrAmount))
  let partnerTxn = String(params.partnerTransactionId || '').trim()
  let pendingAmt = 0
  if (session) {
    const pendingRows = (await supabaseSelectFilter('pos_qr_table_sessions', `id=eq.${session.id}`, {
      limit: 1,
      select: 'pending_bill_partner_txn_id,pending_bill_amount',
    })) as Array<{
      pending_bill_partner_txn_id?: string | null
      pending_bill_amount?: number | string | null
    }>
    pendingAmt = asNum(pendingRows?.[0]?.pending_bill_amount)
    if (!partnerTxn) {
      partnerTxn = String(pendingRows?.[0]?.pending_bill_partner_txn_id || '').trim()
    }
  }
  // 은행 입금액·발행 QR만 인정. 주문 잔액(gap)으로 부풀리면 미결제 메뉴까지 paid 처리됨.
  if (amount >= 0.005 && pendingAmt >= 0.005) {
    amount = Math.min(amount, pendingAmt)
  } else if (amount < 0.005 && pendingAmt >= 0.005) {
    amount = pendingAmt
  } else if (amount < 0.005) {
    const paySum =
      asNum(order.payment_cash) +
      asNum(order.payment_card) +
      asNum(order.payment_qr) +
      asNum(order.payment_other)
    amount = Math.max(0, Math.round((asNum(order.total) - paySum) * 100) / 100)
  }

  if (session && partnerTxn && params.bankResponse) {
    try {
      await recordQrBillPayKbankAttempts({
        orderId,
        partnerTxn,
        amount,
        response: params.bankResponse,
        statusCode: String(
          (params.bankResponse.statusCode as string | undefined) ||
            (params.bankResponse.status as string | undefined) ||
            ''
        ),
        statusMessage: String(
          (params.bankResponse.statusMessage as string | undefined) ||
            (params.bankResponse.txnStatus as string | undefined) ||
            'approved'
        ),
      })
    } catch (e) {
      console.error('finalizeQrTableBillPayFromOrderId attempts:', e)
    }
  }

  if (session) {
    if (!session.posOrderId) {
      session = { ...session, posOrderId: orderId }
    }
    await finalizeBillPayByQr(session, amount, params.bankResponse)
    return { ok: true }
  }

  // 세션 행이 없어도 주문 payment_qr·paid 보정 + (있다면) 세션 종료
  const nowIso = new Date().toISOString()
  const status = String(order.status || '').toLowerCase()
  const settle = resolveQrBillPaySettlement({
    orderTotal: asNum(order.total),
    paymentCash: order.payment_cash,
    paymentCard: order.payment_card,
    paymentQr: order.payment_qr,
    paymentOther: order.payment_other,
    paidAmount: amount,
  })
  if (status === 'paid' || status === 'completed') {
    const priorSum =
      asNum(order.payment_cash) +
      asNum(order.payment_card) +
      asNum(order.payment_qr) +
      asNum(order.payment_other)
    const remainBefore = Math.max(0, Math.round((asNum(order.total) - priorSum) * 100) / 100)
    if (remainBefore >= 0.005) {
      await supabaseUpdateByFilter('pos_orders', `id=eq.${orderId}`, {
        payment_qr: Math.round((asNum(order.payment_qr) + remainBefore) * 100) / 100,
        paid_at: order.paid_at || nowIso,
        updated_at: nowIso,
      })
    }
  } else if (settle.markPaid) {
    await supabaseUpdateByFilter('pos_orders', `id=eq.${orderId}`, {
      payment_qr: settle.nextPaymentQr,
      status: 'paid',
      paid_at: nowIso,
      updated_at: nowIso,
    })
  } else if (settle.payAmt >= 0.005) {
    await supabaseUpdateByFilter('pos_orders', `id=eq.${orderId}`, {
      payment_qr: settle.nextPaymentQr,
      updated_at: nowIso,
    })
    // 부분 입금이면 세션을 paid 이유로 닫지 않음
    return { ok: true }
  }
  await closeQrTableSessionsForPosOrder({ orderId, reason: 'paid' })
  try {
    await ensurePosOrderLoyaltyApplied(orderId)
  } catch {
    /* optional */
  }
  return { ok: true }
}

/** 게스트 회원 로그인 → 테이블 주문에 member_id 연결 (포인트 적립용, 로그인은 선택) */
export async function linkMemberToQrTableOrder(
  sessionId: number,
  member: { id: number; memberNo?: string; name?: string }
): Promise<{
  orderId: number
  memberId: number
  memberNo: string
  memberName: string
  alreadyLinked: boolean
}> {
  const session = await loadSessionById(sessionId)
  if (!session) throw new Error('session_not_found')
  if (session.status !== 'active' && session.status !== 'awaiting_entry') {
    throw new Error('session_closed')
  }
  if (!session.posOrderId) throw new Error('order_missing')

  const memberId = Math.trunc(Number(member.id) || 0)
  if (!(memberId > 0)) throw new Error('member_required')

  const storeTenant = (await resolveTenantIdForStoreCode(session.storeCode)) || ''
  const memberTenant = (await loadMemberTenantId(memberId)) || ''
  if (storeTenant && memberTenant && storeTenant !== memberTenant) {
    throw new Error('member_tenant_mismatch')
  }

  const orderRows = (await supabaseSelectFilter('pos_orders', `id=eq.${session.posOrderId}`, {
    limit: 1,
    select: 'id,member_id,member_no,status,store_code',
  })) as Array<{
    id?: number
    member_id?: number | null
    member_no?: string | null
    status?: string
    store_code?: string | null
  }>
  const order = orderRows?.[0]
  if (!order?.id) throw new Error('order_missing')

  const existingId = Math.max(0, Math.trunc(Number(order.member_id) || 0))
  const memberNo = String(member.memberNo || '').trim()
  const memberName = String(member.name || '').trim()

  if (existingId > 0 && existingId !== memberId) {
    throw new Error('member_conflict')
  }

  if (existingId === memberId) {
    const status = String(order.status || '').toLowerCase()
    if (status === 'paid' || status === 'completed') {
      try {
        await ensurePosOrderLoyaltyApplied(order.id)
      } catch {
        /* ignore */
      }
    }
    return {
      orderId: order.id,
      memberId,
      memberNo: String(order.member_no || memberNo).trim(),
      memberName,
      alreadyLinked: true,
    }
  }

  const nowBkk = getBangkokDateTimeString()
  await supabaseUpdateByFilter('pos_orders', `id=eq.${order.id}`, {
    member_id: memberId,
    member_no: memberNo || null,
    updated_at: nowBkk,
  })

  const status = String(order.status || '').toLowerCase()
  if (status === 'paid' || status === 'completed') {
    try {
      await ensurePosOrderLoyaltyApplied(order.id)
    } catch {
      /* ignore */
    }
  }

  return {
    orderId: order.id,
    memberId,
    memberNo,
    memberName,
    alreadyLinked: false,
  }
}

