import 'server-only'

import {
  supabaseDeleteByFilter,
  supabaseInsert,
  supabaseSelectFilter,
  supabaseSelectPageCap,
  supabaseUpdateByFilter,
  supabaseUpsert,
  supabaseUpsertMerge,
} from '@/lib/supabase-server'
import { supabaseSelectFilterStrippingUnknownColumns } from '@/lib/supabase-pgrst204-retry'
import {
  appendSaasTenantFilter,
  type SaasTenantScope,
} from '@/lib/saas-tenant-scope'
import { userCanAccessEmployeeStore } from '@/lib/admin-employee-store-access'
import { employeeScopeAllowedStoresFromJwt } from '@/lib/franchisee-multi-store'
import {
  hasOfficeStaffScope,
  isAccountingRole,
  isFranchiseeRole,
  isManagerRole,
  isOfficeRole,
  isOfficeStore,
  isSupervisorRole,
} from '@/lib/permissions'
import type { JwtPayload } from '@/lib/jwt-auth'
import {
  bangkokTodayYmd,
  deriveOnboardingStatus,
  isMissingOnboardingSchemaError,
  isOnboardingHqAttention,
  normalizeOnboardingCheckResult,
  normalizeOnboardingDueSettings,
  normalizeOnboardingPhase,
  normalizeOnboardingTrack,
  ONBOARDING_SETTINGS_KEY,
  onboardingDueDates,
  onboardingOverdueFlags,
  onboardingTrackFromJob,
  requiredTrainComplete,
  requiredVerifyPassed,
  shouldListOnboardingEmployee,
  trainProgress,
  type OnboardingCaseStatus,
  type OnboardingCheckResult,
  type OnboardingDueSettings,
  type OnboardingItemLike,
  type OnboardingPhase,
  type OnboardingTrack,
} from '@/lib/employee-onboarding'

export type OnboardingItemDto = {
  id: number
  itemCode: string
  track: OnboardingTrack
  phase: OnboardingPhase
  mainCat: string
  name: string
  description: string
  required: boolean
  useFlag: boolean
  sortOrder: number
}

export type OnboardingCheckDto = {
  itemId: number
  result: OnboardingCheckResult
  checkedBy: string
  checkedAt: string
  memo: string
}

export type OnboardingListRowDto = {
  employeeId: number
  store: string
  name: string
  nick: string
  job: string
  join: string
  track: OnboardingTrack
  status: OnboardingCaseStatus
  trainDone: number
  trainTotal: number
  trainPct: number
  trainDue: string
  verifyDue: string
  trainOverdue: boolean
  verifyOverdue: boolean
  hqAttention: boolean
  coachName: string
  memo: string
  verifiedAt: string
  verifiedBy: string
}

export type OnboardingCaseDetailDto = OnboardingListRowDto & {
  items: OnboardingItemDto[]
  checks: OnboardingCheckDto[]
  canWrite: boolean
}

function toDateStr(val: unknown): string {
  if (!val) return ''
  if (typeof val === 'string') return val.slice(0, 10)
  const d = new Date(val as string)
  return isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10)
}

function employmentActive(val: unknown, resignDate: unknown): boolean {
  const today = bangkokTodayYmd()
  const resign = toDateStr(resignDate)
  const raw = String(val || '')
    .trim()
    .toLowerCase()
  if (raw === 'resigned' || raw === 'leave' || raw === 'suspended') return false
  if (resign && resign <= today) return false
  return true
}

export function canViewOnboarding(auth: JwtPayload): boolean {
  const role = String(auth.role || '')
  return (
    isOfficeRole(role) ||
    isAccountingRole(role) ||
    isSupervisorRole(role) ||
    isManagerRole(role) ||
    isFranchiseeRole(role) ||
    hasOfficeStaffScope(role, auth.store)
  )
}

export function canWriteOnboardingChecks(auth: JwtPayload): boolean {
  const role = String(auth.role || '')
  if (isSupervisorRole(role) && !isOfficeStore(String(auth.store || '')) && !isOfficeRole(role)) {
    return false
  }
  if (
    isAccountingRole(role) &&
    !isOfficeRole(role) &&
    !isManagerRole(role) &&
    !isFranchiseeRole(role)
  ) {
    return false
  }
  return (
    isManagerRole(role) ||
    isFranchiseeRole(role) ||
    isOfficeRole(role) ||
    isOfficeStore(String(auth.store || ''))
  )
}

export function canManageOnboardingItems(auth: JwtPayload): boolean {
  return hasOfficeStaffScope(auth.role, auth.store) && !isAccountingRole(auth.role)
}

function mapItem(r: Record<string, unknown>): OnboardingItemDto | null {
  const track = normalizeOnboardingTrack(r.track)
  const phase = normalizeOnboardingPhase(r.phase)
  const id = Number(r.id)
  if (!track || !phase || !Number.isFinite(id) || id <= 0) return null
  return {
    id,
    itemCode: String(r.item_code || ''),
    track,
    phase,
    mainCat: String(r.main_cat || ''),
    name: String(r.name || ''),
    description: String(r.description || ''),
    required: r.required !== false,
    useFlag: r.use_flag !== false,
    sortOrder: Number(r.sort_order) || 0,
  }
}

function itemLikes(items: OnboardingItemDto[]): OnboardingItemLike[] {
  return items.map((it) => ({
    id: it.id,
    track: it.track,
    phase: it.phase,
    required: it.required,
    useFlag: it.useFlag,
  }))
}

export async function loadOnboardingDueSettings(): Promise<OnboardingDueSettings> {
  try {
    const rows = (await supabaseSelectFilter(
      'system_settings',
      `key=eq.${encodeURIComponent(ONBOARDING_SETTINGS_KEY)}`,
      { limit: 1 }
    )) as { value_json?: unknown }[] | null
    return normalizeOnboardingDueSettings(rows?.[0]?.value_json)
  } catch {
    return normalizeOnboardingDueSettings(null)
  }
}

export async function saveOnboardingDueSettings(input: unknown): Promise<OnboardingDueSettings> {
  const settings = normalizeOnboardingDueSettings(input)
  await supabaseUpsert(
    'system_settings',
    [
      {
        key: ONBOARDING_SETTINGS_KEY,
        value_json: settings,
        updated_at: new Date().toISOString(),
      },
    ],
    'key'
  )
  return settings
}

export async function loadOnboardingItems(opts?: {
  activeOnly?: boolean
  track?: OnboardingTrack | null
}): Promise<OnboardingItemDto[]> {
  const rows = (await supabaseSelectFilter('employee_onboarding_items', 'id=gt.0', {
    order: 'sort_order.asc,id.asc',
    limit: 2000,
  })) as Record<string, unknown>[]
  return (rows || [])
    .map(mapItem)
    .filter((it): it is OnboardingItemDto => !!it)
    .filter((it) => (opts?.activeOnly ? it.useFlag : true))
    .filter((it) => (opts?.track ? it.track === opts.track : true))
}

async function loadCases(): Promise<Record<string, unknown>[]> {
  return ((await supabaseSelectFilter('employee_onboarding_cases', 'id=gt.0', {
    order: 'id.asc',
    limit: 5000,
  })) || []) as Record<string, unknown>[]
}

async function loadChecksForCases(caseIds: number[]): Promise<Record<string, unknown>[]> {
  if (caseIds.length === 0) return []
  const ids = caseIds.filter((n) => n > 0)
  if (ids.length === 0) return []
  return ((await supabaseSelectFilter(
    'employee_onboarding_checks',
    `case_id=in.(${ids.join(',')})`,
    { limit: 20000 }
  )) || []) as Record<string, unknown>[]
}

function checksByCase(rows: Record<string, unknown>[]): Map<number, OnboardingCheckDto[]> {
  const map = new Map<number, OnboardingCheckDto[]>()
  for (const r of rows) {
    const caseId = Number(r.case_id)
    const itemId = Number(r.item_id)
    if (!caseId || !itemId) continue
    const list = map.get(caseId) || []
    list.push({
      itemId,
      result: normalizeOnboardingCheckResult(r.result),
      checkedBy: String(r.checked_by || ''),
      checkedAt: r.checked_at ? String(r.checked_at) : '',
      memo: String(r.memo || ''),
    })
    map.set(caseId, list)
  }
  return map
}

export async function listOnboardingRows(opts: {
  auth: JwtPayload
  tenantScope: SaasTenantScope
  storeFilter?: string
  trackFilter?: string
  statusFilter?: string
  hqOnly?: boolean
}): Promise<{ rows: OnboardingListRowDto[]; settings: OnboardingDueSettings; schemaReady: boolean }> {
  let items: OnboardingItemDto[] = []
  let cases: Record<string, unknown>[] = []
  try {
    items = await loadOnboardingItems({ activeOnly: true })
    cases = await loadCases()
  } catch (e) {
    if (isMissingOnboardingSchemaError(e)) {
      return { rows: [], settings: normalizeOnboardingDueSettings(null), schemaReady: false }
    }
    throw e
  }

  const settings = await loadOnboardingDueSettings()
  const today = bangkokTodayYmd()
  const empRows = (await supabaseSelectFilterStrippingUnknownColumns(
    'employees',
    appendSaasTenantFilter('id=gt.0', opts.tenantScope, 'employees'),
    {
      order: 'id.asc',
      select: 'id,store,name,nick,job,join_date,resign_date,employment_status,deleted_at',
      limit: supabaseSelectPageCap(),
    },
    'hrOnboardingList'
  )) as Record<string, unknown>[]

  const allowedStores = employeeScopeAllowedStoresFromJwt(opts.auth)
  const role = String(opts.auth.role || '')
  const userStore = String(opts.auth.store || '')
  const caseByEmp = new Map<number, Record<string, unknown>>()
  for (const c of cases) {
    const eid = Number(c.employee_id)
    if (eid > 0) caseByEmp.set(eid, c)
  }
  const caseIds = cases.map((c) => Number(c.id)).filter((n) => n > 0)
  const checkMap = checksByCase(await loadChecksForCases(caseIds))
  const likes = itemLikes(items)
  const storeFilter = String(opts.storeFilter || '').trim()
  const trackFilter = normalizeOnboardingTrack(opts.trackFilter)
  const statusFilter = String(opts.statusFilter || '')
    .trim()
    .toLowerCase()

  const rows: OnboardingListRowDto[] = []
  for (const e of empRows || []) {
    const deletedAt = e.deleted_at != null ? String(e.deleted_at).trim() : ''
    if (deletedAt) continue
    const empStore = String(e.store || '').trim()
    if (!userCanAccessEmployeeStore(role, userStore, empStore, { allowedStores })) continue
    if (storeFilter && storeFilter !== 'All' && empStore !== storeFilter) continue
    const job = String(e.job || '').trim()
    const track = onboardingTrackFromJob(job)
    if (!track) continue
    if (trackFilter && track !== trackFilter) continue
    const employeeId = Number(e.id)
    const join = toDateStr(e.join_date)
    const cse = caseByEmp.get(employeeId)
    const stored = cse ? String(cse.status || '') : ''
    if (
      !shouldListOnboardingEmployee({
        employmentActive: employmentActive(e.employment_status, e.resign_date),
        job,
        joinYmd: join,
        todayYmd: today,
        caseStatus: stored || null,
      })
    ) {
      continue
    }
    const caseId = cse ? Number(cse.id) : 0
    const checks = caseId ? checkMap.get(caseId) || [] : []
    const status = deriveOnboardingStatus({
      storedStatus: stored,
      items: likes,
      checks: checks.map((c) => ({ itemId: c.itemId, result: c.result })),
      track,
      hasCase: !!cse,
    })
    if (statusFilter && statusFilter !== 'all' && status !== statusFilter) continue
    const progress = trainProgress(
      likes,
      checks.map((c) => ({ itemId: c.itemId, result: c.result })),
      track
    )
    const dues = onboardingDueDates(join, settings)
    const overdue = onboardingOverdueFlags({ status, joinYmd: join, todayYmd: today, settings })
    const hqAttention = isOnboardingHqAttention({
      status,
      trainOverdue: overdue.trainOverdue,
      verifyOverdue: overdue.verifyOverdue,
    })
    if (opts.hqOnly && !hqAttention) continue
    rows.push({
      employeeId,
      store: empStore,
      name: String(e.name || ''),
      nick: String(e.nick || ''),
      job,
      join,
      track,
      status,
      trainDone: progress.done,
      trainTotal: progress.total,
      trainPct: progress.pct,
      trainDue: dues.trainDue,
      verifyDue: dues.verifyDue,
      trainOverdue: overdue.trainOverdue,
      verifyOverdue: overdue.verifyOverdue,
      hqAttention,
      coachName: cse ? String(cse.coach_name || '') : '',
      memo: cse ? String(cse.memo || '') : '',
      verifiedAt: cse?.verified_at ? String(cse.verified_at) : '',
      verifiedBy: cse ? String(cse.verified_by || '') : '',
    })
  }

  rows.sort((a, b) => {
    if (a.hqAttention !== b.hqAttention) return a.hqAttention ? -1 : 1
    if (a.join !== b.join) return a.join < b.join ? 1 : -1
    return a.name.localeCompare(b.name)
  })
  return { rows, settings, schemaReady: true }
}

async function loadEmployeeForOnboarding(
  employeeId: number,
  auth: JwtPayload,
  tenantScope: SaasTenantScope
): Promise<Record<string, unknown> | null> {
  const rows = (await supabaseSelectFilterStrippingUnknownColumns(
    'employees',
    appendSaasTenantFilter(`id=eq.${employeeId}`, tenantScope, 'employees'),
    {
      limit: 1,
      select: 'id,store,name,nick,job,join_date,resign_date,employment_status,deleted_at',
    },
    'hrOnboardingEmployee'
  )) as Record<string, unknown>[]
  const e = rows?.[0]
  if (!e) return null
  if (e.deleted_at) return null
  const empStore = String(e.store || '').trim()
  if (
    !userCanAccessEmployeeStore(String(auth.role || ''), String(auth.store || ''), empStore, {
      allowedStores: employeeScopeAllowedStoresFromJwt(auth),
    })
  ) {
    return null
  }
  return e
}

export async function getOnboardingCaseDetail(opts: {
  auth: JwtPayload
  tenantScope: SaasTenantScope
  employeeId: number
}): Promise<OnboardingCaseDetailDto | null> {
  const emp = await loadEmployeeForOnboarding(opts.employeeId, opts.auth, opts.tenantScope)
  if (!emp) return null
  const track = onboardingTrackFromJob(String(emp.job || ''))
  if (!track) return null
  const listed = await listOnboardingRows({
    auth: opts.auth,
    tenantScope: opts.tenantScope,
  })
  const row = listed.rows.find((r) => r.employeeId === opts.employeeId)
  if (!row) return null
  const items = (await loadOnboardingItems({ activeOnly: true, track })).sort(
    (a, b) => a.sortOrder - b.sortOrder || a.id - b.id
  )
  const cases = (await supabaseSelectFilter(
    'employee_onboarding_cases',
    `employee_id=eq.${opts.employeeId}`,
    { limit: 1 }
  )) as Record<string, unknown>[]
  const caseId = Number(cases?.[0]?.id || 0)
  const checks = caseId ? checksByCase(await loadChecksForCases([caseId])).get(caseId) || [] : []
  return {
    ...row,
    items,
    checks,
    canWrite: canWriteOnboardingChecks(opts.auth),
  }
}

async function ensureCase(opts: {
  employeeId: number
  store: string
  name: string
  track: OnboardingTrack
}): Promise<Record<string, unknown>> {
  const existing = (await supabaseSelectFilter(
    'employee_onboarding_cases',
    `employee_id=eq.${opts.employeeId}`,
    { limit: 1 }
  )) as Record<string, unknown>[]
  if (existing?.[0]) return existing[0]
  const now = new Date().toISOString()
  const inserted = (await supabaseInsert('employee_onboarding_cases', {
    employee_id: opts.employeeId,
    store: opts.store,
    employee_name: opts.name,
    track: opts.track,
    status: 'in_training',
    started_at: now,
    created_at: now,
    updated_at: now,
  })) as Record<string, unknown>[]
  if (inserted?.[0]) return inserted[0]
  const again = (await supabaseSelectFilter(
    'employee_onboarding_cases',
    `employee_id=eq.${opts.employeeId}`,
    { limit: 1 }
  )) as Record<string, unknown>[]
  if (!again?.[0]) throw new Error('온보딩 진행 건을 만들지 못했습니다.')
  return again[0]
}

async function refreshCaseStatus(opts: {
  caseRow: Record<string, unknown>
  track: OnboardingTrack
  actor: string
}): Promise<OnboardingCaseStatus> {
  const caseId = Number(opts.caseRow.id)
  const items = itemLikes(await loadOnboardingItems({ activeOnly: true, track: opts.track }))
  const checks = (checksByCase(await loadChecksForCases([caseId])).get(caseId) || []).map((c) => ({
    itemId: c.itemId,
    result: c.result,
  }))
  const stored = String(opts.caseRow.status || '')
  if (stored === 'passed') return 'passed'
  let status = deriveOnboardingStatus({
    storedStatus: stored,
    items,
    checks,
    track: opts.track,
    hasCase: true,
  })
  const now = new Date().toISOString()
  const patch: Record<string, unknown> = { status, updated_at: now, track: opts.track }
  if (status === 'pending_verify' && !opts.caseRow.train_completed_at) {
    patch.train_completed_at = now
  }
  if (requiredVerifyPassed(items, checks, opts.track) && requiredTrainComplete(items, checks, opts.track)) {
    status = 'passed'
    patch.status = 'passed'
    patch.verified_at = now
    patch.verified_by = opts.actor
  }
  await supabaseUpdateByFilter('employee_onboarding_cases', `id=eq.${caseId}`, patch)
  return status
}

export async function saveOnboardingCheck(opts: {
  auth: JwtPayload
  tenantScope: SaasTenantScope
  employeeId: number
  itemId: number
  result: OnboardingCheckResult
  memo?: string
  coachName?: string
}): Promise<OnboardingCaseDetailDto> {
  const emp = await loadEmployeeForOnboarding(opts.employeeId, opts.auth, opts.tenantScope)
  if (!emp) throw new Error('직원을 찾을 수 없거나 권한이 없습니다.')
  const track = onboardingTrackFromJob(String(emp.job || ''))
  if (!track) throw new Error('주방·서비스 직원만 신규 교육을 진행할 수 있습니다.')
  const items = await loadOnboardingItems({ activeOnly: false, track })
  const item = items.find((it) => it.id === opts.itemId)
  if (!item || !item.useFlag) throw new Error('교육 항목을 찾을 수 없습니다.')
  let result = normalizeOnboardingCheckResult(opts.result)
  if (item.phase === 'train' && result === 'fail') result = 'todo'
  if (item.phase === 'verify' && result === 'na') result = 'todo'

  const caseRow = await ensureCase({
    employeeId: opts.employeeId,
    store: String(emp.store || ''),
    name: String(emp.name || ''),
    track,
  })
  if (String(caseRow.status || '') === 'passed') {
    throw new Error('이미 합격 처리된 직원입니다.')
  }
  if (item.phase === 'verify') {
    const likes = itemLikes(items.filter((it) => it.useFlag))
    const caseId = Number(caseRow.id)
    const checks = (checksByCase(await loadChecksForCases([caseId])).get(caseId) || []).map((c) => ({
      itemId: c.itemId,
      result: c.result,
    }))
    if (!requiredTrainComplete(likes, checks, track) && result !== 'todo') {
      throw new Error('필수 교육을 먼저 완료해 주세요.')
    }
  }

  const now = new Date().toISOString()
  await supabaseUpsertMerge('employee_onboarding_checks', 'case_id,item_id', {
    case_id: Number(caseRow.id),
    item_id: opts.itemId,
    result,
    checked_by: String(opts.auth.name || ''),
    checked_at: now,
    memo: String(opts.memo || '').slice(0, 500),
  })
  const coach = String(opts.coachName || '').trim()
  if (coach) {
    await supabaseUpdateByFilter('employee_onboarding_cases', `id=eq.${Number(caseRow.id)}`, {
      coach_name: coach.slice(0, 80),
      updated_at: now,
    })
    caseRow.coach_name = coach
  }
  await refreshCaseStatus({
    caseRow,
    track,
    actor: String(opts.auth.name || ''),
  })
  const detail = await getOnboardingCaseDetail({
    auth: opts.auth,
    tenantScope: opts.tenantScope,
    employeeId: opts.employeeId,
  })
  if (!detail) throw new Error('저장 후 진행 상태를 불러오지 못했습니다.')
  return detail
}

export async function saveOnboardingCaseMeta(opts: {
  auth: JwtPayload
  tenantScope: SaasTenantScope
  employeeId: number
  coachName?: string
  memo?: string
}): Promise<OnboardingCaseDetailDto> {
  const emp = await loadEmployeeForOnboarding(opts.employeeId, opts.auth, opts.tenantScope)
  if (!emp) throw new Error('직원을 찾을 수 없거나 권한이 없습니다.')
  const track = onboardingTrackFromJob(String(emp.job || ''))
  if (!track) throw new Error('주방·서비스 직원만 신규 교육을 진행할 수 있습니다.')
  const caseRow = await ensureCase({
    employeeId: opts.employeeId,
    store: String(emp.store || ''),
    name: String(emp.name || ''),
    track,
  })
  await supabaseUpdateByFilter('employee_onboarding_cases', `id=eq.${Number(caseRow.id)}`, {
    coach_name: String(opts.coachName ?? caseRow.coach_name ?? '').slice(0, 80),
    memo: String(opts.memo ?? caseRow.memo ?? '').slice(0, 1000),
    updated_at: new Date().toISOString(),
  })
  const detail = await getOnboardingCaseDetail({
    auth: opts.auth,
    tenantScope: opts.tenantScope,
    employeeId: opts.employeeId,
  })
  if (!detail) throw new Error('저장 후 진행 상태를 불러오지 못했습니다.')
  return detail
}

export async function addOnboardingItem(input: {
  track: OnboardingTrack
  phase: OnboardingPhase
  mainCat: string
  name: string
  description: string
  required: boolean
}): Promise<OnboardingItemDto> {
  const existing = await loadOnboardingItems({ track: input.track })
  const maxSort = existing.reduce((m, it) => Math.max(m, it.sortOrder), 0)
  const code = `${input.track}_${input.phase}_${Date.now()}`
  const inserted = (await supabaseInsert('employee_onboarding_items', {
    item_code: code,
    track: input.track,
    phase: input.phase,
    main_cat: input.mainCat.slice(0, 80),
    name: input.name.slice(0, 120),
    description: input.description.slice(0, 500),
    required: input.required,
    use_flag: true,
    sort_order: maxSort + 10,
  })) as Record<string, unknown>[]
  const mapped = inserted?.[0] ? mapItem(inserted[0]) : null
  if (!mapped) throw new Error('항목을 추가하지 못했습니다.')
  return mapped
}

export async function saveOnboardingItems(
  updates: {
    id: number
    mainCat: string
    name: string
    description: string
    required: boolean
    useFlag: boolean
    sortOrder: number
  }[]
): Promise<void> {
  const now = new Date().toISOString()
  for (const u of updates) {
    if (!u.id) continue
    await supabaseUpdateByFilter('employee_onboarding_items', `id=eq.${u.id}`, {
      main_cat: String(u.mainCat || '').slice(0, 80),
      name: String(u.name || '').slice(0, 120),
      description: String(u.description || '').slice(0, 500),
      required: !!u.required,
      use_flag: !!u.useFlag,
      sort_order: Number(u.sortOrder) || 0,
      updated_at: now,
    })
  }
}

export async function deleteOnboardingItem(id: number): Promise<void> {
  await supabaseDeleteByFilter('employee_onboarding_checks', `item_id=eq.${id}`)
  await supabaseDeleteByFilter('employee_onboarding_items', `id=eq.${id}`)
}
