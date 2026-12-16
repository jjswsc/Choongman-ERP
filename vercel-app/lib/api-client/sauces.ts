/**
 * 배합(합성품) 원가 API (api-client.ts에서 분리 — move only)
 */
import { apiFetch } from '../api/fetch'
import { apiFetchWithOffline } from '../api/fetch-offline'
import { setErpCache } from '../offline/cache'
import { notifyPosCatalogUpdated, posMenusCatalogCacheKey } from '../offline/pos-catalog-offline'
import type { PosMenuUpsertApiBody } from '../pos-menu-upsert-server'
import type { PosMenuSoldOutScope } from '../pos-menu-sold-out'
import { parsePosMutationResponse } from './helpers'
import type { PosOptionSelectionGroupConfig } from './pos-menus'

export interface SauceRow {
  id?: number
  code: string
  name: string
  unit: string
  totalQuantity: number
  totalCost: number
  overheadPercent: number
  totalWithOverhead: number
  costPerUnit: number
  ingredients: { id?: number; itemCode: string; itemName: string; quantity: number; lossRate: number; costPerUnit: number; costTotal: number; unit: string }[]
  purchaseSource: 'hq' | 'store'
  /** 판매용: 계산기에서 배합 선택·품목 등록 프리필·연결 품목 필수. 매장용: 연결 없음·매장용 전용 추가 경로 */
  usageKind?: 'for_sale' | 'store_use'
  /** usageKind=for_sale 일 때 품목관리 items.code (필수). 매장용은 보통 비움 */
  linkedItemCode?: string
}

let warnedSaucesAnonEmpty = false

/** 읽기 전용: apiFetch 사용(인증·응답 형식 일관). 배열이 아닌 200 응답은 조용히 빈 목록으로 두지 않고 오류 처리 */
export async function getSauces() {
  const res = await apiFetch('/api/sauces')
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    throw new Error((data as { message?: string })?.message || `배합 목록 조회 실패 (${res.status})`)
  }
  if (!Array.isArray(data)) {
    const msg =
      data && typeof data === 'object' && 'message' in data
        ? String((data as { message?: unknown }).message)
        : `배합 API 응답이 배열이 아닙니다 (${typeof data})`
    throw new Error(msg)
  }
  if (
    data.length === 0 &&
    res.headers.get('X-CM-Supabase-Key-Mode') === 'anon' &&
    !warnedSaucesAnonEmpty
  ) {
    warnedSaucesAnonEmpty = true
    console.warn(
      '[getSauces] 배합 0건이고 서버가 anon 키 모드입니다. DB에 데이터가 있어도 RLS 때문에 안 보일 수 있습니다. Vercel/로컬에 SUPABASE_SERVICE_ROLE_KEY를 설정하거나 vercel-app/sql/sauces_rls_anon_read_optional.sql 을 참고하세요.'
    )
  }
  return data as SauceRow[]
}

export async function saveSauce(params: {
  id?: number
  code: string
  name: string
  unit?: string
  overheadPercent?: number
  totalQuantity?: number
  ingredients: { itemCode: string; quantity: number; lossRate?: number }[]
  usageKind?: 'for_sale' | 'store_use'
  linkedItemCode?: string
}) {
  const res = await apiFetchWithOffline('/api/sauces', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  const data = await res.json().catch(() => ({})) as { success?: boolean; id?: number; message?: string }
  if (!res.ok) {
    throw new Error(data?.message || `저장 실패 (${res.status})`)
  }
  return data
}

export async function deleteSauce(params: { id: number }) {
  const res = await apiFetchWithOffline('/api/sauces/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  const data = await res.json().catch(() => ({})) as { success?: boolean; message?: string }
  if (!res.ok) {
    throw new Error(data?.message || `삭제 실패 (${res.status})`)
  }
  return data
}

export async function recalculateSauces() {
  const res = await apiFetchWithOffline('/api/sauces/recalculate', { method: 'POST' })
  const data = await res.json().catch(() => ({})) as {
    success?: boolean
    count?: number
    affectedMenuCount?: number
    message?: string
  }
  if (!res.ok) {
    throw new Error(data?.message || `재계산 실패 (${res.status})`)
  }
  return data
}

export async function getNotificationSettings() {
  const res = await apiFetchWithOffline('/api/notificationSettings')
  return res.json() as Promise<{ pushNoticeEnabled: boolean; pushOrderApprovalEnabled: boolean }>
}

export async function updateNotificationSettings(params: {
  pushNoticeEnabled?: boolean
  pushOrderApprovalEnabled?: boolean
}) {
  const res = await apiFetchWithOffline('/api/notificationSettings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  return res.json() as Promise<{ success: boolean }>
}

/** 급여 — 위험수당·평가등급 규칙 (system_settings) */
export async function getPayrollHazGradeRules() {
  const res = await apiFetchWithOffline('/api/payrollHazGradeRules')
  const data = (await res.json().catch(() => ({}))) as {
    requireEvalGrade?: boolean
    minEvalGrade?: string
    gradeOptions?: string[]
    canEdit?: boolean
    message?: string
  }
  if (!res.ok) {
    throw new Error(data?.message || `급여 규칙 조회 실패 (${res.status})`)
  }
  return {
    requireEvalGrade: data.requireEvalGrade !== false,
    minEvalGrade: String(data.minEvalGrade || 'B').toUpperCase(),
    gradeOptions: Array.isArray(data.gradeOptions) ? data.gradeOptions : ['S', 'A', 'B', 'C', 'F'],
    canEdit: !!data.canEdit,
  }
}

export async function savePayrollHazGradeRules(params: { requireEvalGrade: boolean; minEvalGrade: string }) {
  const res = await apiFetchWithOffline('/api/payrollHazGradeRules', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  return res.json() as Promise<{
    success: boolean
    message?: string
    requireEvalGrade?: boolean
    minEvalGrade?: string
  }>
}

/** 급여 — 일정표 성과수당·근면 게이트 규칙 (기본 연동 OFF) */
export async function getPayrollDutyScoreRules() {
  const res = await apiFetchWithOffline('/api/payrollDutyScoreRules')
  const data = (await res.json().catch(() => ({}))) as {
    enabled?: boolean
    allowBase?: number
    multipliers?: { S?: number; A?: number; B?: number; C?: number; F?: number }
    diligenceGate?: boolean
    diligenceMinGrade?: string
    gradeOptions?: string[]
    canEdit?: boolean
    message?: string
  }
  if (!res.ok) {
    throw new Error(data?.message || `일정 성과 규칙 조회 실패 (${res.status})`)
  }
  return {
    enabled: data.enabled === true,
    allowBase: Math.max(0, Math.floor(Number(data.allowBase) || 500)),
    multipliers: {
      S: Number(data.multipliers?.S ?? 100),
      A: Number(data.multipliers?.A ?? 80),
      B: Number(data.multipliers?.B ?? 50),
      C: Number(data.multipliers?.C ?? 0),
      F: Number(data.multipliers?.F ?? 0),
    },
    diligenceGate: data.diligenceGate !== false,
    diligenceMinGrade: String(data.diligenceMinGrade || 'B').toUpperCase(),
    gradeOptions: Array.isArray(data.gradeOptions) ? data.gradeOptions : ['S', 'A', 'B', 'C', 'F'],
    canEdit: !!data.canEdit,
  }
}

export async function savePayrollDutyScoreRules(params: {
  enabled: boolean
  allowBase: number
  multipliers: { S: number; A: number; B: number; C: number; F: number }
  diligenceGate: boolean
  diligenceMinGrade: string
}) {
  const res = await apiFetchWithOffline('/api/payrollDutyScoreRules', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  return res.json() as Promise<{ success: boolean; message?: string }>
}

export async function getPayrollCycle(month?: string) {
  const q = month ? `?month=${encodeURIComponent(month)}` : ''
  const res = await apiFetchWithOffline(`/api/payrollCycle${q}`)
  const data = (await res.json().catch(() => ({}))) as {
    settings?: { versions?: Array<{
      effectiveMonth?: string
      periodEndDay?: number
      payDay?: number
      payMonthOffset?: number
    }> }
    canEdit?: boolean
    defaultMonth?: string
    period?: { start?: string; end?: string; payYmd?: string; isTransitionShort?: boolean; isLegacy?: boolean }
    preview?: Array<{ month?: string; start?: string; end?: string; payYmd?: string; isTransitionShort?: boolean }>
    message?: string
  }
  if (!res.ok) {
    throw new Error(data?.message || `급여 주기 조회 실패 (${res.status})`)
  }
  return {
    settings: data.settings || { versions: [] },
    canEdit: !!data.canEdit,
    defaultMonth: String(data.defaultMonth || ''),
    period: data.period || null,
    preview: Array.isArray(data.preview) ? data.preview : [],
  }
}

export async function savePayrollCycle(params: {
  effectiveMonth: string
  periodEndDay: number
  payDay: number
  payMonthOffset: number
}) {
  const res = await apiFetchWithOffline('/api/payrollCycle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  return res.json() as Promise<{
    success: boolean
    message?: string
    warning?: string
    settings?: unknown
    defaultMonth?: string
    period?: { start?: string; end?: string; payYmd?: string }
    preview?: Array<{ month?: string; start?: string; end?: string; payYmd?: string }>
  }>
}

export async function getCostSettings() {
  const res = await apiFetchWithOffline('/api/costSettings')
  const data = await res.json().catch(() => ({})) as {
    defaultOverheadPercent?: number
    globalOverheadPercent?: number
    defaultMisePercent?: number
    costRatioGoodMax?: number
    costRatioCautionMax?: number
    categoryTargets?: Record<string, number>
    message?: string
  }
  if (!res.ok) {
    throw new Error(data?.message || `OH 설정 조회 실패 (${res.status})`)
  }
  return {
    defaultOverheadPercent: data?.defaultOverheadPercent ?? 5,
    globalOverheadPercent: data?.globalOverheadPercent ?? 5,
    defaultMisePercent: data?.defaultMisePercent ?? 0,
    costRatioGoodMax: data?.costRatioGoodMax ?? 35,
    costRatioCautionMax: data?.costRatioCautionMax ?? 42,
    categoryTargets: data?.categoryTargets ?? {},
  }
}

export async function updateCostSettings(params: {
  globalOverheadPercent?: number
  defaultOverheadPercent?: number
  defaultMisePercent?: number
  costRatioGoodMax?: number
  costRatioCautionMax?: number
  categoryTargets?: Record<string, number>
}) {
  const res = await apiFetchWithOffline('/api/costSettings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  const data = await res.json().catch(() => ({})) as { success?: boolean; message?: string }
  if (!res.ok) {
    throw new Error(data?.message || `OH 설정 저장 실패 (${res.status})`)
  }
  return data
}

export async function deletePosMenuIngredient(
  params: { id: string },
  opts?: { requireOnline?: boolean }
) {
  const init: RequestInit = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  }
  const res = opts?.requireOnline
    ? await apiFetch('/api/deletePosMenuIngredient', init)
    : await apiFetchWithOffline('/api/deletePosMenuIngredient', init)
  if (opts?.requireOnline) {
    return parsePosMutationResponse(res)
  }
  return res.json() as Promise<{ success: boolean; message?: string }>
}

export async function deletePosMenuOption(params: {
  id?: string
  menuId?: string
  name?: string
  optionStepValues?: Record<string, string>
}) {
  const res = await apiFetchWithOffline('/api/deletePosMenuOption', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  return res.json() as Promise<{ success: boolean; message?: string }>
}

export async function savePosMenu(
  params: {
    id?: string
    /** 신규 등록 시 필수. 수정(id 있음) 시 생략 가능(부분 갱신) */
    code?: string
    name?: string
    category?: string
    categoryMain?: string
    price?: number
    priceDelivery?: number | null
    imageUrl?: string
    vatIncluded?: boolean
    isActive?: boolean
    sortOrder?: number
    optionSelectionGroups?: string[]
    optionSelectionConfig?: PosOptionSelectionGroupConfig[]
    kitchenPrinter?: number | null
    cookingTimeMin?: number | null
    deliveryAppFeePercent?: number | null
    isBanban?: boolean
    buffetIncludable?: boolean
    banbanFlavorMenuIds?: string[]
    descriptionDefault?: string
    descriptionDelivery?: string | null
    descriptionTable?: string | null
    storeCodes?: string[]
    sellHall?: boolean
    sellDelivery?: boolean
    sellPackaging?: boolean
    sellMember?: boolean
    /**
     * true 이면 image 컬럼만 갱신한다(프로모 연동 메뉴의 사진 단독 변경 등).
     * 서버는 다른 필드 비교를 건너뛴다.
     */
    imageOnly?: boolean
    /** true 이면 설명(description_*)만 갱신한다(프로모 연동 세트의 Grab 설명 등). */
    descriptionOnly?: boolean
  },
  opts?: { requireOnline?: boolean }
) {
  const init: RequestInit = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  }
  const res = opts?.requireOnline
    ? await apiFetch('/api/savePosMenu', init)
    : await apiFetchWithOffline('/api/savePosMenu', init)
  if (opts?.requireOnline) {
    return parsePosMutationResponse(res)
  }
  return res.json() as Promise<{ success: boolean; message?: string }>
}

export async function syncPosMenuImageCrossChannels(params: {
  storeCode: string
  menuId?: string | number
  menuCode?: string
  imageUrl: string
  source?: 'menu-screen' | 'delivery-ops' | 'unknown'
}) {
  const res = await apiFetchWithOffline('/api/syncPosMenuImageCrossChannels', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  return res.json() as Promise<{
    success: boolean
    message?: string
    normalizedMenuCode?: string
    touchedMenuCount?: number
    touchedDeliveryImageCount?: number
  }>
}

export type ImportPosMenusResult = {
  success: boolean
  message?: string
  inserted?: number
  updated?: number
  skipped?: number
  errors?: string[]
  errorDetails?: { line: number; code?: string; message: string }[]
  errorsTruncated?: boolean
}

/**
 * 한 번에 전부 보내면 서버 시간 제한(504)으로 뒤쪽 행이 저장되지 않는다.
 * 이미 있는 행은 서버가 건너뛰므로, 없는 메뉴만 이 크기만큼 저장한다.
 */
const POS_MENU_IMPORT_CHUNK_SIZE = 15
const POS_MENU_IMPORT_TIMEOUT_MS = 35000

function importPosMenusStatus(err: unknown): number | null {
  const status = (err as { status?: number })?.status
  return typeof status === 'number' ? status : null
}

function isImportTimeoutError(err: unknown): boolean {
  const name = (err as { name?: string })?.name
  if (name === 'AbortError') return true
  const status = importPosMenusStatus(err)
  if (status === 502 || status === 503 || status === 504) return true
  const msg = err instanceof Error ? err.message : String(err)
  return /\b50[234]\b|timeout|FUNCTION_INVOCATION_TIMEOUT|aborted/i.test(msg)
}

function mergeImportPosMenusResults(parts: ImportPosMenusResult[]): ImportPosMenusResult {
  let inserted = 0
  let updated = 0
  let skipped = 0
  const errors: string[] = []
  const errorDetails: NonNullable<ImportPosMenusResult['errorDetails']> = []
  for (const part of parts) {
    inserted += part.inserted ?? 0
    updated += part.updated ?? 0
    skipped += part.skipped ?? 0
    if (part.errors?.length) errors.push(...part.errors)
    if (part.errorDetails?.length) errorDetails.push(...part.errorDetails)
  }
  const errorsTruncated = errors.length > 50 || parts.some((part) => part.errorsTruncated)
  return {
    success: (errors.length === 0 && !parts.some((part) => part.success === false)) || inserted + updated > 0,
    inserted,
    updated,
    skipped,
    errors: errors.slice(0, 50),
    errorDetails: errorDetails.slice(0, 50),
    errorsTruncated,
    message: `신규 ${inserted}건, 갱신 ${updated}건, 건너뜀/실패 ${skipped}건`,
  }
}

async function importPosMenusRequest(
  menus: PosMenuUpsertApiBody[],
  storeCodes: string[],
  lineOffset: number
): Promise<ImportPosMenusResult> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), POS_MENU_IMPORT_TIMEOUT_MS)
  try {
    const res = await apiFetch('/api/importPosMenus', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ menus, storeCodes, lineOffset }),
      signal: controller.signal,
    })
    const data = (await res.json().catch(() => ({}))) as ImportPosMenusResult
    if (!res.ok) {
      const err = new Error(data.message || `요청 실패 (${res.status})`) as Error & { status?: number }
      err.status = res.status
      throw err
    }
    return data
  } finally {
    clearTimeout(timer)
  }
}

/** 504면 같은 행을 반으로 나눠 다시 보낸다. 코드 기준 갱신이라 앞부분 재저장은 안전하다. */
async function importPosMenusChunkResilient(
  menus: PosMenuUpsertApiBody[],
  storeCodes: string[],
  lineOffset: number
): Promise<ImportPosMenusResult> {
  try {
    return await importPosMenusRequest(menus, storeCodes, lineOffset)
  } catch (err) {
    if (!isImportTimeoutError(err) || menus.length <= 1) throw err
    const mid = Math.ceil(menus.length / 2)
    const head = await importPosMenusChunkResilient(menus.slice(0, mid), storeCodes, lineOffset)
    const tail = await importPosMenusChunkResilient(menus.slice(mid), storeCodes, lineOffset + mid)
    return mergeImportPosMenusResults([head, tail])
  }
}

/** POS 메뉴 일괄 업로드 (코드 기준 갱신·신규). 관리자 전용 — 온라인만. */
export async function importPosMenus(
  menus: PosMenuUpsertApiBody[],
  opts?: { storeCodes?: string[]; onProgress?: (progress: { done: number; total: number }) => void }
): Promise<ImportPosMenusResult> {
  const storeCodes = Array.isArray(opts?.storeCodes)
    ? opts!.storeCodes.map((x) => String(x || '').trim()).filter(Boolean)
    : []
  const total = menus.length
  const report = (done: number) => opts?.onProgress?.({ done: Math.min(done, total), total })
  if (menus.length <= POS_MENU_IMPORT_CHUNK_SIZE) {
    report(0)
    const result = await importPosMenusChunkResilient(menus, storeCodes, 0)
    report(total)
    return result
  }
  const parts: ImportPosMenusResult[] = []
  try {
    for (let i = 0; i < menus.length; i += POS_MENU_IMPORT_CHUNK_SIZE) {
      report(i)
      const slice = menus.slice(i, i + POS_MENU_IMPORT_CHUNK_SIZE)
      parts.push(await importPosMenusChunkResilient(slice, storeCodes, i))
      report(i + slice.length)
    }
  } catch (err) {
    if (parts.length === 0) throw err
    const merged = mergeImportPosMenusResults(parts)
    const message = err instanceof Error ? err.message : String(err)
    return {
      ...merged,
      success: false,
      errors: [...(merged.errors || []), message].slice(0, 50),
      errorsTruncated: true,
    }
  }
  return mergeImportPosMenusResults(parts)
}

/** getPosMenus IDB 캐시를 서버 목록으로 덮어쓴 뒤 이벤트 알림 (일괄 저장 직후 목록 즉시 반영) */
export async function refreshPosMenusCatalogCache(params?: { storeCode?: string | null }): Promise<void> {
  try {
    const storeCode = String(params?.storeCode || '').trim()
    const q = new URLSearchParams()
    if (storeCode) q.set('storeCode', storeCode)
    const url = '/api/getPosMenus' + (q.toString() ? `?${q.toString()}` : '')
    const cacheKey = posMenusCatalogCacheKey(storeCode || null)
    const res = await apiFetch(url)
    if (!res.ok) return
    const list = (await res.json()) as unknown
    if (!Array.isArray(list)) return
    await setErpCache(cacheKey, list)
    notifyPosCatalogUpdated(cacheKey, list, { storeCode: storeCode || null })
  } catch {
    /* ignore */
  }
}

/** uploadPosMenuImage: 비 JSON 응답(413 HTML 등) 시 message로 구분 */
export const POS_MENU_UPLOAD_TOO_LARGE = '__POS_MENU_UPLOAD_TOO_LARGE__'

export async function uploadPosMenuImage(params: { file: File; menuId?: string | number }) {
  const file = params.file
  const menuIdRaw = params.menuId
  const pres = await apiFetchWithOffline('/api/uploadPosMenuImage/presign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: file.name,
      contentType: file.type || 'application/octet-stream',
      fileSize: file.size,
      ...(menuIdRaw != null && String(menuIdRaw).trim() !== ''
        ? { menuId: String(menuIdRaw).trim() }
        : {}),
    }),
  })
  const rawPres = await pres.text()
  let pjson: { success?: boolean; message?: string; signedUrl?: string; publicUrl?: string }
  try {
    pjson = JSON.parse(rawPres) as typeof pjson
  } catch {
    const tooLarge =
      pres.status === 413 ||
      /413|payload too large|entity too large|request entity too large/i.test(rawPres)
    return {
      success: false,
      message: tooLarge ? POS_MENU_UPLOAD_TOO_LARGE : undefined,
      url: undefined,
    }
  }
  if (!pres.ok || !pjson.success || !pjson.signedUrl || !pjson.publicUrl) {
    return {
      success: false,
      message: pjson.message,
      url: undefined,
    }
  }
  const { putFileToSupabaseSignedUploadUrl } = await import('@/lib/storage-client-upload')
  const putRes = await putFileToSupabaseSignedUploadUrl(pjson.signedUrl, file, {
    upsert: false,
    /** 메뉴 썸네일은 경로가 바뀌므로 긴 TTL — Cached Egress·재다운로드 감소 */
    cacheControl: '31536000',
  })
  if (!putRes.ok) {
    const t = await putRes.text().catch(() => '')
    return {
      success: false,
      message: t || `Storage 업로드 실패 (${putRes.status})`,
      url: undefined,
    }
  }
  return {
    success: true,
    message: '업로드되었습니다.',
    url: pjson.publicUrl,
  }
}

function formatStoragePutError(status: number, body: string): string {
  const raw = String(body || '').trim()
  if (raw) {
    try {
      const j = JSON.parse(raw) as { message?: string; error?: string; statusCode?: string | number }
      const detail = String(j.message || j.error || '').trim()
      if (detail) return `Storage upload failed (${status}): ${detail}`
    } catch {
      /* keep raw below */
    }
    // 영문 UI에서 한글 마스킹되지 않도록 ASCII 위주 메시지
    if (!/[가-힣]/.test(raw)) return `Storage upload failed (${status}): ${raw.slice(0, 200)}`
  }
  return `Storage upload failed (${status})`
}

/** 고객화면 평상시 배경 이미지·동영상 (pos-menu-images 버킷, customer-display/ 경로) */
export async function uploadCustomerDisplayMedia(params: {
  storeCode: string
  file: File
  /** UI에서 선택한 미디어 종류 — type/확장자가 비었을 때 기본 MIME 힌트 */
  preferredKind?: 'image' | 'video'
}) {
  const storeCode = String(params.storeCode || '').trim()
  const {
    prepareCustomerDisplayMediaUpload,
    isCustomerDisplayImageContentType,
    CUSTOMER_DISPLAY_MEDIA_ERR,
  } = await import('@/lib/customer-display-media-upload')
  const prepared = await prepareCustomerDisplayMediaUpload(params.file, params.preferredKind)
  if (!prepared.ok) {
    return {
      success: false,
      message: prepared.message,
      code: prepared.code,
      url: undefined,
    }
  }
  const { file, contentType } = prepared
  const isImage = isCustomerDisplayImageContentType(contentType)

  const uploadViaServer = async (): Promise<{
    success: boolean
    message?: string
    url?: string
  }> => {
    if (!isImage) {
      return {
        success: false,
        message: CUSTOMER_DISPLAY_MEDIA_ERR.VIDEO_SERVER_UNSUPPORTED,
      }
    }
    const fd = new FormData()
    fd.set('storeCode', storeCode)
    fd.set('file', file, file.name)
    if (params.preferredKind) fd.set('preferredKind', params.preferredKind)
    const res = await apiFetchWithOffline('/api/uploadCustomerDisplayMedia', {
      method: 'POST',
      body: fd,
    })
    const raw = await res.text()
    let json: { success?: boolean; message?: string; url?: string; code?: string }
    try {
      json = JSON.parse(raw) as typeof json
    } catch {
      return {
        success: false,
        message:
          res.status === 413
            ? POS_MENU_UPLOAD_TOO_LARGE
            : `Storage upload failed (${res.status})`,
      }
    }
    if (!res.ok || !json.success || !json.url) {
      return {
        success: false,
        message: json.message || `Storage upload failed (${res.status})`,
      }
    }
    return { success: true, message: 'Uploaded.', url: json.url }
  }

  const uploadViaSignedPut = async (): Promise<{
    success: boolean
    message?: string
    url?: string
  }> => {
    const pres = await apiFetchWithOffline('/api/uploadCustomerDisplayMedia/presign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        storeCode,
        fileName: file.name,
        contentType,
        fileSize: file.size,
      }),
    })
    const rawPres = await pres.text()
    let pjson: { success?: boolean; message?: string; signedUrl?: string; publicUrl?: string }
    try {
      pjson = JSON.parse(rawPres) as typeof pjson
    } catch {
      const tooLarge =
        pres.status === 413 ||
        /413|payload too large|entity too large|request entity too large/i.test(rawPres)
      return {
        success: false,
        message: tooLarge ? POS_MENU_UPLOAD_TOO_LARGE : `Presign failed (${pres.status})`,
      }
    }
    if (!pres.ok || !pjson.success || !pjson.signedUrl || !pjson.publicUrl) {
      return {
        success: false,
        message: pjson.message || `Presign failed (${pres.status})`,
      }
    }
    try {
      const { putFileToSupabaseSignedUploadUrl } = await import('@/lib/storage-client-upload')
      const putRes = await putFileToSupabaseSignedUploadUrl(pjson.signedUrl, file, { upsert: false })
      if (!putRes.ok) {
        const t = await putRes.text().catch(() => '')
        return {
          success: false,
          message: formatStoragePutError(putRes.status, t),
        }
      }
      return { success: true, message: 'Uploaded.', url: pjson.publicUrl }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return { success: false, message: `Storage upload failed: ${msg}` }
    }
  }

  // 이미지는 서버 경유 우선(브라우저→Supabase CORS/하이브리드 이슈 회피). 동영상은 signed PUT만.
  if (isImage) {
    const viaServer = await uploadViaServer()
    if (viaServer.success) return viaServer
    const viaPut = await uploadViaSignedPut()
    if (viaPut.success) return viaPut
    return {
      success: false,
      message: [viaServer.message, viaPut.message].filter(Boolean).join(' | ') || CUSTOMER_DISPLAY_MEDIA_ERR.UPLOAD_FAILED,
      url: undefined,
    }
  }

  return uploadViaSignedPut()
}

export async function deletePosMenu(params: { id: string }) {
  const res = await apiFetchWithOffline('/api/deletePosMenu', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  return res.json() as Promise<{ success: boolean; message?: string }>
}

export async function updatePosMenuSoldOut(params: {
  id?: string
  ids?: string[]
  soldOut: boolean
  storeCode?: string | null
  /** all = 전 채널, store = หน้าร้าน만 (배달 계속 판매) */
  soldOutScope?: PosMenuSoldOutScope
  /** POS 화면: 로그인 매장만 허용 */
  posScope?: boolean
}) {
  const ids = [...new Set([...(params.ids || []), params.id].map((id) => String(id || '').trim()).filter(Boolean))]
  const res = await apiFetchWithOffline('/api/updatePosMenuSoldOut', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: ids[0],
      ids,
      soldOut: params.soldOut,
      storeCode: params.storeCode || undefined,
      scope: params.soldOutScope || undefined,
      posScope: params.posScope === true,
    }),
  })
  const data = (await res.json()) as {
    success: boolean
    message?: string
    soldOutDate?: string | null
    soldOutScope?: PosMenuSoldOutScope | null
    storeCode?: string
    scope?: 'store' | 'global'
    code?: string
    ids?: string[]
    grabSyncRequested?: boolean
    grabSync?: { skipped?: boolean; updated?: number; failed?: number; errors?: string[] } | null
  }
  if (data?.success) {
    void refreshPosMenusCatalogCache({ storeCode: params.storeCode })
  }
  return data
}
