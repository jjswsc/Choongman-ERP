/**
 * POS 메뉴·옵션 catalog barrel + 본문 — pos-menu-delivery · pos-menu-cost 분리
 */
import { apiFetch } from '../api/fetch'
import { apiFetchWithOffline } from '../api/fetch-offline'
import {
  fetchPosCatalogCached,
  notifyPosCatalogUpdated,
  posMenusCatalogCacheKey,
  posCategoriesCatalogCacheKey,
} from '../offline/pos-catalog-offline'
import { getFromErpCache, setErpCache } from '../offline/cache'
import type { PosCategoryTabOrder } from '../pos-category-tab-order'
import { sanitizePosCategoryTabOrder } from '../pos-category-tab-order'
import type { PosMenuUpsertApiBody } from '../pos-menu-upsert-server'
import type { PosMenuSoldOutScope } from '../pos-menu-sold-out'
import { jsonAsArray } from '../safe-api-json'
import { parsePosMutationResponse } from './helpers'

export * from './pos-menu-delivery'
export * from './pos-menu-cost'

export interface PosMenu {
  id: string
  code: string
  name: string
  category: string
  categoryMain?: string
  price: number
  priceDelivery?: number | null
  imageUrl: string
  vatIncluded: boolean
  isActive: boolean
  sortOrder: number
  soldOutDate?: string | null
  /** 매장 품절 범위 — store 면 หน้าร้าน만 품절(배달 주문은 판매) */
  soldOutScope?: PosMenuSoldOutScope | null
  /**
   * Banban(반반) 피커에서만 숨기는 맛 품절.
   * 단품 치킨 soldOutDate 와 분리 — 값이 있어도 단품 그리드는 그대로 판매 가능.
   */
  banbanFlavorSoldOutDate?: string | null
  banbanFlavorSoldOutScope?: PosMenuSoldOutScope | null
  /** 옵션 단계별 선택 그룹. 예: ["size","bone"] → 1단계 사이즈, 2단계 뼈/순살 */
  optionSelectionGroups?: string[]
  /** 그룹별 선택 규칙(1단계): required/optional + 최대 1개 선택 */
  optionSelectionConfig?: PosOptionSelectionGroupConfig[]
  /** 주방: null=설정·카테고리 따름, 0=주방 미인쇄, 1~3=해당 주방 */
  kitchenPrinter?: number | null
  /** 조리 시간(분), 예상 완성 시간/KDS 등 활용 */
  cookingTimeMin?: number | null
  /** 반반 메뉴: POS에서 다른 치킨(S 순살) 2개를 골라 한 상으로 주문, 원가는 각 0.5씩 */
  isBanban?: boolean
  /** QR 뷔페 티어 포함 메뉴 후보 (실제 포함은 티어 연결로 확정) */
  buffetIncludable?: boolean
  /** 반반 메뉴별 허용 맛 메뉴 id 목록 (명시적 whitelist) */
  banbanFlavorMenuIds?: string[]
  /** 프로모션 마스터와 연동된 미러 메뉴 */
  promoId?: string | null
  /** 채널별 메뉴 설명 (미입력 시 default 사용) */
  descriptionDefault?: string
  descriptionDelivery?: string | null
  descriptionTable?: string | null
  /** 메뉴 노출 대상 매장 목록(비어 있으면 호환모드에서 전체 노출 가능) */
  storeCodes?: string[]
  /** 홀(매장 주문) 메뉴 노출 여부 */
  sellHall?: boolean
  /** 배달 주문 메뉴 노출 여부 */
  sellDelivery?: boolean
  /** 포장 주문 메뉴 노출 여부 */
  sellPackaging?: boolean
  /** 회원앱 픽업 주문 메뉴 노출 여부 (기본은 포장과 동일) */
  sellMember?: boolean
}

export interface PosOptionSelectionGroupConfig {
  key: string
  label?: string
  /** 단계 노출 채널: all(홀+배달+포장) | hall(홀+포장) | delivery(배달 전용) */
  audience?: 'all' | 'hall' | 'delivery'
  required?: boolean
  minSelect?: number
  maxSelect?: number
  /** 옵션 그룹 마스터 표시명 (pos_option_groups.name). 내부 키와 다를 때 QR 손님 시트에 사용 */
  groupName?: string
  /** 언어별 그룹명. name_th/name_en/name_ko 또는 name_i18n·translations */
  groupNameI18n?: Partial<Record<string, string>>
}

export interface PosMenuOption {
  id: string
  menuId: string
  /** 메뉴별 고유 옵션 코드 (예: C001-1) */
  optionCode?: string
  name: string
  priceModifier: number
  priceModifierDelivery?: number | null
  priceModifierPackaging?: number | null
  sortOrder: number
  optionType?: 'substitution' | 'additive'
  itemCode?: string | null
  /** 추가형: 연결 소스 메뉴 DB id. 있으면 item_code(레거시)보다 우선 */
  additiveSourceMenuId?: number | null
  quantity?: number
  /** 복합 옵션의 단계별 값. 예: {"size":"M","part":"순살"} */
  optionStepValues?: Record<string, string> | null
  /** 홀에서 판매 */
  sellHall?: boolean
  /** 배달에서 판매 */
  sellDelivery?: boolean
  /** 포장에서 판매 */
  sellPackaging?: boolean
  /** 회원앱 픽업에서 판매 */
  sellMember?: boolean
  /** 채널별 옵션 설명 (미입력 시 default 사용) */
  descriptionDefault?: string
  descriptionDelivery?: string | null
  descriptionTable?: string | null
  /** 옵션 선택 화면 썸네일 (POS/QR). Grab modifier 에는 미전송 */
  imageUrl?: string
  /** QR 손님 언어별 옵션명. 해당 언어가 있으면 name 대신 표시 */
  nameI18n?: Partial<Record<string, string>>
}

export interface PosOptionGroupItem {
  id: string
  groupId: string
  /** 그룹 항목 코드(선택) */
  itemCode?: string
  itemName: string
  sortOrder: number
  basePriceHall: number
  basePriceDelivery?: number | null
  sellHall: boolean
  sellDelivery: boolean
}

export interface PosMenuOptionGroupLink {
  id?: string
  menuId: string
  groupId: string
  sortOrder: number
  sellHall: boolean
  sellDelivery: boolean
  priceHallOverride?: number | null
  priceDeliveryOverride?: number | null
  required?: boolean
  minSelect?: number
  maxSelect?: number
}

export interface PosOptionGroup {
  id: string
  /** 그룹 내부 고유 코드(1차 호환: key 기반 파생) */
  code?: string
  key: string
  name: string
  isActive: boolean
  sortOrder: number
  items: PosOptionGroupItem[]
  link?: PosMenuOptionGroupLink | null
  /** menuId 없이 전체 조회 시: 이 그룹을 링크한 서로 다른 메뉴 수 */
  linkedMenuCount?: number
}

export type PosPackagingChecklistOrderType = 'takeout' | 'delivery' | 'both'

export interface PosMenuPackagingCheckItem {
  id: string
  menuId: string
  optionId?: string | null
  orderType: PosPackagingChecklistOrderType
  itemName: string
  isRequired: boolean
  sortOrder: number
  isActive: boolean
}

export interface PosOrderPackagingChecklistGroup {
  orderItemId: string
  itemName: string
  menuId: string
  menuName?: string
  optionId?: string | null
  optionName?: string | null
  checks: {
    id: string
    itemName: string
    isRequired: boolean
    sortOrder: number
    optionId?: string | null
  }[]
}

export async function getPosMenus(params?: {
  fresh?: boolean
  storeCode?: string | null
  /** 회원앱 픽업 — 매장 스코프 0건이어도 전체 메뉴로 폴백하지 않음 */
  strictStoreScope?: boolean
}) {
  const storeCode = String(params?.storeCode || '').trim()
  const q = new URLSearchParams()
  if (storeCode) q.set('storeCode', storeCode)
  if (params?.strictStoreScope) q.set('strictStoreScope', '1')
  const url = '/api/getPosMenus' + (q.toString() ? `?${q.toString()}` : '')
  const cacheKey = posMenusCatalogCacheKey(storeCode || null)
  if (params?.fresh) {
    const res = await apiFetchWithOffline(url)
    const data = await res.json().catch(() => [])
    return Array.isArray(data) ? (data as PosMenu[]) : []
  }
  return fetchPosCatalogCached<PosMenu[]>(cacheKey, url, [])
}

export async function getPosMenuPackagingChecklist(params: { menuId: string }) {
  const q = new URLSearchParams()
  q.set('menuId', params.menuId)
  const res = await apiFetchWithOffline(`/api/getPosMenuPackagingChecklist?${q.toString()}`)
  return res.json() as Promise<{
    success: boolean
    schemaReady?: boolean
    message?: string
    items: PosMenuPackagingCheckItem[]
  }>
}

export async function savePosMenuPackagingChecklist(params: {
  menuId: string
  items: {
    id?: string
    optionId?: string | null
    orderType: PosPackagingChecklistOrderType
    itemName: string
    isRequired: boolean
    sortOrder: number
    isActive: boolean
  }[]
}) {
  const res = await apiFetchWithOffline('/api/savePosMenuPackagingChecklist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  return res.json() as Promise<{ success: boolean; message?: string; saved?: number }>
}

export async function getPosPackagingChecklistByOrder(params: { orderId: number }) {
  const q = new URLSearchParams()
  q.set('orderId', String(params.orderId))
  const res = await apiFetchWithOffline(`/api/getPosPackagingChecklistByOrder?${q.toString()}`)
  return res.json() as Promise<{
    success: boolean
    schemaReady?: boolean
    message?: string
    orderType?: 'takeout' | 'delivery' | null
    hasChecklist: boolean
    groups: PosOrderPackagingChecklistGroup[]
    unresolvedMappings: { orderItemId: string; itemName: string }[]
  }>
}

export async function getNextPosMenuCode(mainCategory: string) {
  const q = new URLSearchParams({ mainCategory })
  const res = await apiFetchWithOffline(`/api/getNextPosMenuCode?${q}`)
  return res.json() as Promise<{ code: string | null; message?: string }>
}

export type PosMenuCategoryList = {
  categories: string[]
  mainCategories: string[]
  tabOrder?: PosCategoryTabOrder
}

export async function persistPosMenuCategoryTabOrderCache(tabOrder: PosCategoryTabOrder) {
  const key = posCategoriesCatalogCacheKey()
  const prev = await getFromErpCache<PosMenuCategoryList>(key).catch(() => null)
  const next: PosMenuCategoryList = {
    categories: prev?.categories || [],
    mainCategories: prev?.mainCategories || [],
    ...(prev || {}),
    tabOrder: sanitizePosCategoryTabOrder(tabOrder),
  }
  await setErpCache(key, next)
  notifyPosCatalogUpdated(key, next)
}

export async function getPosMenuCategories(params?: { fresh?: boolean }) {
  const fallback: PosMenuCategoryList = {
    categories: [],
    mainCategories: [],
    tabOrder: sanitizePosCategoryTabOrder(null),
  }
  const key = posCategoriesCatalogCacheKey()
  if (params?.fresh) {
    const res = await apiFetchWithOffline('/api/getPosMenuCategories', { cache: 'no-store' })
    const data = (await res.json().catch(() => fallback)) as PosMenuCategoryList
    const next: PosMenuCategoryList = {
      categories: Array.isArray(data?.categories) ? data.categories : [],
      mainCategories: Array.isArray(data?.mainCategories) ? data.mainCategories : [],
      tabOrder: sanitizePosCategoryTabOrder(data?.tabOrder),
    }
    await setErpCache(key, next).catch(() => {})
    notifyPosCatalogUpdated(key, next)
    return next
  }
  return fetchPosCatalogCached<PosMenuCategoryList>(key, '/api/getPosMenuCategories', fallback)
}

export async function savePosMenuSortOrders(params: {
  storeCode?: string | null
  updates: { id: string | number; sortOrder: number }[]
}) {
  const res = await apiFetchWithOffline('/api/savePosMenuSortOrders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      storeCode: params.storeCode || undefined,
      updates: params.updates.map((row) => ({
        id: Number(row.id),
        sortOrder: row.sortOrder,
      })),
    }),
  })
  return res.json() as Promise<{ success: boolean; updated?: number; message?: string }>
}


export async function getPosMenuOptions(params?: {
  menuId?: string
  fresh?: boolean
  forCodeMap?: boolean
  /** 매장 부위 품절 반영 (sellHall 등). 없으면 서버가 auth.store 사용 */
  storeCode?: string | null
}) {
  const q = new URLSearchParams()
  if (params?.menuId) q.set('menuId', params.menuId)
  if (params?.forCodeMap) q.set('forCodeMap', '1')
  const storeCode = String(params?.storeCode || '').trim()
  if (storeCode) q.set('storeCode', storeCode)
  if (params?.fresh) q.set('_t', String(Date.now()))
  const qs = q.toString()
  const url = '/api/getPosMenuOptions' + (qs ? `?${qs}` : '')
  const cacheKey = `erp:posCatalog:options:${params?.menuId?.trim() || 'all'}:${params?.forCodeMap ? 'codemap' : 'default'}:${storeCode || 'nostore'}`
  return fetchPosCatalogCached<PosMenuOption[]>(
    cacheKey,
    url,
    [],
    params?.fresh ? { forceNetwork: true } : undefined
  )
}

export type PosOptionStepSoldOutItem = {
  stepKey: string
  stepValue: string
  soldOut: boolean
  soldOutDate: string | null
  soldOutScope: PosMenuSoldOutScope | null
}

export async function getPosOptionStepSoldOut(params: { storeCode: string }) {
  const q = new URLSearchParams()
  q.set('storeCode', String(params.storeCode || '').trim())
  const res = await apiFetchWithOffline(`/api/pos/option-step-sold-out?${q}`)
  return res.json() as Promise<{
    success: boolean
    message?: string
    code?: string
    schemaReady?: boolean
    storeCode?: string
    items?: PosOptionStepSoldOutItem[]
  }>
}

export async function updatePosOptionStepSoldOut(params: {
  storeCode: string
  stepKey?: string
  stepValue: string
  soldOut: boolean
  soldOutScope?: PosMenuSoldOutScope
}) {
  const res = await apiFetchWithOffline('/api/pos/option-step-sold-out', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      storeCode: params.storeCode,
      stepKey: params.stepKey || 'part',
      stepValue: params.stepValue,
      soldOut: params.soldOut,
      scope: params.soldOutScope || 'store',
    }),
  })
  const data = (await res.json()) as {
    success: boolean
    message?: string
    code?: string
    soldOutDate?: string | null
    soldOutScope?: PosMenuSoldOutScope | null
    stepKey?: string
    stepValue?: string
    grabSyncRequested?: boolean
    grabSync?: { attempted: number; sent: number; failed: number } | null
  }
  if (data?.success) {
    void getPosMenuOptions({ fresh: true, storeCode: params.storeCode })
  }
  return data
}

export type PosBanbanFlavorSoldOutItem = {
  flavorMenuId: string
  soldOut: boolean
  soldOutDate: string | null
  soldOutScope: PosMenuSoldOutScope | null
}

export type PosGrabMenuSoldOutItem = {
  menuId: string
  soldOut: boolean
  enabled: boolean
  available: boolean
}

export async function getPosGrabMenuSoldOut(params: { storeCode: string }) {
  const q = new URLSearchParams()
  q.set('storeCode', String(params.storeCode || '').trim())
  const res = await apiFetch(`/api/pos/grab-menu-sold-out?${q}`)
  return res.json() as Promise<{
    success: boolean
    message?: string
    storeCode?: string
    grabConnected?: boolean
    items?: PosGrabMenuSoldOutItem[]
  }>
}

export async function updatePosGrabMenuSoldOut(params: {
  storeCode: string
  menuId?: string
  menuIds?: string[]
  soldOut: boolean
}) {
  const menuIds = [...new Set([...(params.menuIds || []), params.menuId].map((id) => String(id || '').trim()).filter(Boolean))]
  const res = await apiFetch('/api/pos/grab-menu-sold-out', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      storeCode: params.storeCode,
      menuId: menuIds[0],
      menuIds,
      soldOut: params.soldOut,
    }),
  })
  return res.json() as Promise<{
    success: boolean
    message?: string
    code?: string
    soldOut?: boolean
    menuIds?: string[]
    grabSyncRequested?: boolean
    grabSync?: { skipped?: boolean; updated?: number; failed?: number; errors?: string[] } | null
  }>
}

export async function getPosBanbanFlavorSoldOut(params: { storeCode: string }) {
  const q = new URLSearchParams()
  q.set('storeCode', String(params.storeCode || '').trim())
  const res = await apiFetchWithOffline(`/api/pos/banban-flavor-sold-out?${q}`)
  return res.json() as Promise<{
    success: boolean
    message?: string
    code?: string
    schemaReady?: boolean
    storeCode?: string
    items?: PosBanbanFlavorSoldOutItem[]
  }>
}

export async function updatePosBanbanFlavorSoldOut(params: {
  storeCode: string
  flavorMenuId: string
  soldOut: boolean
  soldOutScope?: PosMenuSoldOutScope
}) {
  const res = await apiFetchWithOffline('/api/pos/banban-flavor-sold-out', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      storeCode: params.storeCode,
      flavorMenuId: params.flavorMenuId,
      soldOut: params.soldOut,
      scope: params.soldOutScope || 'store',
    }),
  })
  const data = (await res.json()) as {
    success: boolean
    message?: string
    code?: string
    soldOutDate?: string | null
    soldOutScope?: PosMenuSoldOutScope | null
    flavorMenuId?: string
    grabSyncRequested?: boolean
    grabSync?: { attempted: number; sent: number; failed: number } | null
  }
  if (data?.success) {
    void getPosMenus({ fresh: true, storeCode: params.storeCode })
  }
  return data
}

export async function getPosOptionGroups(params?: { menuId?: string }) {
  const q = new URLSearchParams()
  if (params?.menuId) q.set("menuId", params.menuId)
  const qs = q.toString()
  const res = await apiFetchWithOffline(
    "/api/getPosOptionGroups" + (qs ? `?${qs}` : "")
  )
  const data = await res.json().catch(() => [])
  return Array.isArray(data) ? (data as PosOptionGroup[]) : []
}

export async function deletePosOptionGroupItem(params: { id: string }) {
  const res = await apiFetchWithOffline("/api/deletePosOptionGroupItem", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  })
  return res.json() as Promise<{ success: boolean; message?: string }>
}

export async function savePosOptionGroup(params: {
  id?: string
  key: string
  name: string
  isActive?: boolean
  sortOrder?: number
  items: Array<{
    id?: string
    itemName: string
    sortOrder: number
    basePriceHall?: number
    basePriceDelivery?: number | null
    sellHall?: boolean
    sellDelivery?: boolean
  }>
}) {
  const res = await apiFetchWithOffline("/api/savePosOptionGroup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  })
  return res.json() as Promise<{ success: boolean; id?: string; message?: string }>
}

export async function deletePosOptionGroup(params: { id: string }) {
  const res = await apiFetchWithOffline("/api/deletePosOptionGroup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  })
  return res.json() as Promise<{ success: boolean; message?: string }>
}

export async function savePosMenuOptionGroupLinks(params: {
  menuId: number
  links: Array<{
    id?: string
    groupId: string
    sortOrder: number
    sellHall?: boolean
    sellDelivery?: boolean
    priceHallOverride?: number | null
    priceDeliveryOverride?: number | null
    required?: boolean
    minSelect?: number
    maxSelect?: number
  }>
}) {
  const res = await apiFetchWithOffline("/api/savePosMenuOptionGroupLinks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  })
  return res.json() as Promise<{ success: boolean; message?: string }>
}

export async function migratePosMenuOptionsToGroupLinks(params?: {
  menuId?: number
  dryRun?: boolean
}) {
  const res = await apiFetchWithOffline("/api/migratePosMenuOptionsToGroupLinks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params || {}),
  })
  return res.json() as Promise<{
    success: boolean
    dryRun?: boolean
    menuCount?: number
    groupsCreated?: number
    itemsCreated?: number
    linksSaved?: number
    message?: string
  }>
}

export async function savePosMenuOption(
  params: {
    id?: string
    menuId: number
    optionCode?: string
    name: string
    priceModifier?: number
    priceModifierDelivery?: number | null
    priceModifierPackaging?: number | null
    sortOrder?: number
    optionType?: 'substitution' | 'additive'
    itemCode?: string | null
    additiveSourceMenuId?: number | null
    quantity?: number
    optionStepValues?: Record<string, string> | null
    sellHall?: boolean
    sellDelivery?: boolean
    sellPackaging?: boolean
    sellMember?: boolean
    descriptionDefault?: string
    descriptionDelivery?: string | null
    descriptionTable?: string | null
    imageUrl?: string
  },
  opts?: { requireOnline?: boolean }
) : Promise<{ success: boolean; message?: string; optionCode?: string; remappedOptionCode?: boolean }> {
  const init: RequestInit = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  }
  const res = opts?.requireOnline
    ? await apiFetch('/api/savePosMenuOption', init)
    : await apiFetchWithOffline('/api/savePosMenuOption', init)
  if (opts?.requireOnline) {
    const parsed = await parsePosMutationResponse(res)
    return { ...parsed, optionCode: undefined, remappedOptionCode: false }
  }
  return res.json() as Promise<{ success: boolean; message?: string; optionCode?: string; remappedOptionCode?: boolean }>
}

export async function savePosMenuOptionsBulk(
  params: {
    options: Array<{
      id?: string
      menuId: number
      optionCode?: string
      name: string
      priceModifier?: number
      priceModifierDelivery?: number | null
      priceModifierPackaging?: number | null
      sortOrder?: number
      optionType?: "substitution" | "additive"
      itemCode?: string | null
      additiveSourceMenuId?: number | null
      quantity?: number
      optionStepValues?: Record<string, string> | null
      sellHall?: boolean
      sellDelivery?: boolean
      sellPackaging?: boolean
      imageUrl?: string
    }>
    storeCode?: string
  },
  opts?: { requireOnline?: boolean }
) : Promise<{
  success: boolean
  message?: string
  remappedCount?: number
  results?: { id?: string; success: boolean; message?: string; optionCode?: string; remapped?: boolean }[]
}> {
  const init: RequestInit = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  }
  const res = opts?.requireOnline
    ? await apiFetch("/api/savePosMenuOptionsBulk", init)
    : await apiFetchWithOffline("/api/savePosMenuOptionsBulk", init)
  if (opts?.requireOnline) {
    const parsed = await parsePosMutationResponse(res)
    return { ...parsed, remappedCount: 0, results: [] }
  }
  return res.json() as Promise<{
    success: boolean
    message?: string
    remappedCount?: number
    results?: { id?: string; success: boolean; message?: string; optionCode?: string; remapped?: boolean }[]
  }>
}
