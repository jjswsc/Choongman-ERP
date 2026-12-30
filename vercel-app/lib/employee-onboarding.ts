/**
 * 신규 직원 교육·확인 — 기한·상태·합격 조건 (클라이언트·서버 공용)
 */
import { matchesEvalKitchenJob, matchesEvalServiceJob } from '@/lib/employee-job-rules'
import { addDaysYmd, getBangkokDateStr } from '@/lib/pos-business-day'

export const ONBOARDING_SETTINGS_KEY = 'employee_onboarding_settings'
export const DEFAULT_TRAIN_DUE_DAYS = 14
export const DEFAULT_VERIFY_DUE_DAYS = 30
export const ONBOARDING_NEW_HIRE_MONTHS = 3

export type OnboardingTrack = 'kitchen' | 'service'
export type OnboardingPhase = 'train' | 'verify'
export type OnboardingCheckResult = 'todo' | 'done' | 'na' | 'fail'
export type OnboardingCaseStatus =
  | 'not_started'
  | 'in_training'
  | 'pending_verify'
  | 'retraining'
  | 'passed'

export type OnboardingDueSettings = {
  trainDueDays: number
  verifyDueDays: number
}

export type OnboardingItemLike = {
  id: number
  track: OnboardingTrack
  phase: OnboardingPhase
  required: boolean
  useFlag: boolean
}

export type OnboardingCheckLike = {
  itemId: number
  result: OnboardingCheckResult
}

export function normalizeOnboardingTrack(raw: unknown): OnboardingTrack | null {
  const s = String(raw || '')
    .trim()
    .toLowerCase()
  if (s === 'kitchen' || s === 'service') return s
  return null
}

export function onboardingTrackFromJob(job: string): OnboardingTrack | null {
  if (matchesEvalKitchenJob(job)) return 'kitchen'
  if (matchesEvalServiceJob(job)) return 'service'
  return null
}

export function normalizeOnboardingPhase(raw: unknown): OnboardingPhase | null {
  const s = String(raw || '')
    .trim()
    .toLowerCase()
  if (s === 'train' || s === 'verify') return s
  return null
}

export function normalizeOnboardingCheckResult(raw: unknown): OnboardingCheckResult {
  const s = String(raw || '')
    .trim()
    .toLowerCase()
  if (s === 'done' || s === 'na' || s === 'fail' || s === 'todo') return s
  return 'todo'
}

export function clampDueDays(raw: unknown, fallback: number): number {
  const n = Math.floor(Number(raw))
  if (!Number.isFinite(n)) return fallback
  return Math.min(180, Math.max(1, n))
}

export function normalizeOnboardingDueSettings(raw: unknown): OnboardingDueSettings {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    trainDueDays: clampDueDays(o.trainDueDays ?? o.train_due_days, DEFAULT_TRAIN_DUE_DAYS),
    verifyDueDays: clampDueDays(o.verifyDueDays ?? o.verify_due_days, DEFAULT_VERIFY_DUE_DAYS),
  }
}

export function bangkokTodayYmd(base: Date = new Date()): string {
  return getBangkokDateStr(base)
}

/** 입사일 기준 3개월 미만(방콕 날짜). 입사일 없음·미래 입사는 false */
export function isJoinedWithinOnboardingWindow(join: string, todayYmd: string): boolean {
  const joinDate = String(join || '')
    .trim()
    .slice(0, 10)
  if (!joinDate || !/^\d{4}-\d{2}-\d{2}$/.test(joinDate)) return false
  if (joinDate > todayYmd) return false

  const [ty, tm, td] = todayYmd.split('-').map((x) => Number(x))
  let thresholdY = ty
  let thresholdM = tm - ONBOARDING_NEW_HIRE_MONTHS
  while (thresholdM <= 0) {
    thresholdM += 12
    thresholdY -= 1
  }
  const lastDay = new Date(thresholdY, thresholdM, 0).getDate()
  const thresholdD = Math.min(td, lastDay)
  const threshold = `${thresholdY}-${String(thresholdM).padStart(2, '0')}-${String(thresholdD).padStart(2, '0')}`
  return joinDate > threshold
}

export function onboardingDueDates(
  joinYmd: string,
  settings: OnboardingDueSettings
): { trainDue: string; verifyDue: string } {
  const join = String(joinYmd || '')
    .trim()
    .slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(join)) return { trainDue: '', verifyDue: '' }
  return {
    trainDue: addDaysYmd(join, settings.trainDueDays),
    verifyDue: addDaysYmd(join, settings.verifyDueDays),
  }
}

function activeItems(items: OnboardingItemLike[], track: OnboardingTrack, phase: OnboardingPhase) {
  return items.filter((it) => it.useFlag && it.track === track && it.phase === phase)
}

function resultOf(checks: OnboardingCheckLike[], itemId: number): OnboardingCheckResult {
  const hit = checks.find((c) => c.itemId === itemId)
  return hit ? normalizeOnboardingCheckResult(hit.result) : 'todo'
}

function trainItemComplete(result: OnboardingCheckResult): boolean {
  return result === 'done' || result === 'na'
}

export function trainProgress(
  items: OnboardingItemLike[],
  checks: OnboardingCheckLike[],
  track: OnboardingTrack
): { done: number; total: number; pct: number } {
  const required = activeItems(items, track, 'train').filter((it) => it.required)
  const pool = required.length > 0 ? required : activeItems(items, track, 'train')
  const total = pool.length
  const done = pool.filter((it) => trainItemComplete(resultOf(checks, it.id))).length
  const pct = total === 0 ? 0 : Math.round((done / total) * 100)
  return { done, total, pct }
}

export function requiredTrainComplete(
  items: OnboardingItemLike[],
  checks: OnboardingCheckLike[],
  track: OnboardingTrack
): boolean {
  const required = activeItems(items, track, 'train').filter((it) => it.required)
  if (required.length === 0) {
    const any = activeItems(items, track, 'train')
    return any.length > 0 && any.every((it) => trainItemComplete(resultOf(checks, it.id)))
  }
  return required.every((it) => trainItemComplete(resultOf(checks, it.id)))
}

export function requiredVerifyPassed(
  items: OnboardingItemLike[],
  checks: OnboardingCheckLike[],
  track: OnboardingTrack
): boolean {
  const required = activeItems(items, track, 'verify').filter((it) => it.required)
  const pool = required.length > 0 ? required : activeItems(items, track, 'verify')
  if (pool.length === 0) return false
  return pool.every((it) => resultOf(checks, it.id) === 'done')
}

export function hasVerifyFail(
  items: OnboardingItemLike[],
  checks: OnboardingCheckLike[],
  track: OnboardingTrack
): boolean {
  return activeItems(items, track, 'verify').some((it) => resultOf(checks, it.id) === 'fail')
}

export function deriveOnboardingStatus(opts: {
  storedStatus?: string | null
  items: OnboardingItemLike[]
  checks: OnboardingCheckLike[]
  track: OnboardingTrack
  hasCase: boolean
}): OnboardingCaseStatus {
  if (String(opts.storedStatus || '') === 'passed') return 'passed'
  if (!opts.hasCase && opts.checks.length === 0) return 'not_started'
  if (hasVerifyFail(opts.items, opts.checks, opts.track)) return 'retraining'
  if (requiredTrainComplete(opts.items, opts.checks, opts.track)) return 'pending_verify'
  if (!opts.hasCase) return 'not_started'
  return 'in_training'
}

export function onboardingOverdueFlags(opts: {
  status: OnboardingCaseStatus
  joinYmd: string
  todayYmd: string
  settings: OnboardingDueSettings
}): { trainOverdue: boolean; verifyOverdue: boolean } {
  if (opts.status === 'passed') return { trainOverdue: false, verifyOverdue: false }
  const { trainDue, verifyDue } = onboardingDueDates(opts.joinYmd, opts.settings)
  const trainOpen = opts.status === 'not_started' || opts.status === 'in_training' || opts.status === 'retraining'
  return {
    trainOverdue: Boolean(trainDue && trainOpen && opts.todayYmd > trainDue),
    verifyOverdue: Boolean(verifyDue && opts.status === 'pending_verify' && opts.todayYmd > verifyDue),
  }
}

export function isOnboardingHqAttention(opts: {
  status: OnboardingCaseStatus
  trainOverdue: boolean
  verifyOverdue: boolean
}): boolean {
  if (opts.status === 'passed') return false
  if (opts.status === 'not_started' || opts.status === 'pending_verify' || opts.status === 'retraining') {
    return true
  }
  return opts.trainOverdue || opts.verifyOverdue
}

export function shouldListOnboardingEmployee(opts: {
  employmentActive: boolean
  job: string
  joinYmd: string
  todayYmd: string
  caseStatus?: string | null
}): boolean {
  if (!opts.employmentActive) return false
  if (!onboardingTrackFromJob(opts.job)) return false
  if (String(opts.caseStatus || '') === 'passed') {
    return isJoinedWithinOnboardingWindow(opts.joinYmd, opts.todayYmd)
  }
  if (opts.caseStatus && opts.caseStatus !== 'passed') return true
  return isJoinedWithinOnboardingWindow(opts.joinYmd, opts.todayYmd)
}

export function isMissingOnboardingSchemaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err)
  return /employee_onboarding_|PGRST205|42P01|does not exist|schema cache/i.test(msg)
}
