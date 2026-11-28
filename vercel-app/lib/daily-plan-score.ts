/**
 * 직급별 일정표 월 점수·등급·성과수당 배율 (순수 함수, DB 없음)
 * 의심(suspicious) 감점은 다음 단계에서 채움 — 이번엔 항상 0.
 */
import { isDailyPlanProgressDone } from "@/lib/daily-plan-generate"
import {
  DAILY_PLAN_LATE_GRACE_MINUTES,
  computePlanTimeline,
  hmToMin,
  lateMinutes,
  type TimelineItemInput,
} from "@/lib/daily-plan-timeline"
import {
  EVAL_LETTER_GRADES,
  type EvalLetterGrade,
  employeeMeetsMinEvalLetterGrade,
} from "@/lib/payroll-haz-eval-grade"

export const DAILY_PLAN_SCORE_GRADES = EVAL_LETTER_GRADES
export type DailyPlanScoreGrade = EvalLetterGrade

export type DailyPlanScoreItemInput = {
  source: string
  status: string
  timeSlot?: string
  storeName?: string
  estMinutes?: number
  id?: number
}

export type DailyPlanScorePlanInput = {
  planDate: string
  planStatus: string
  shiftIn?: string
  travelMinutes?: number
  items: DailyPlanScoreItemInput[]
}

export type DailyPlanScoreBreakdown = {
  completionPts: number
  latePenalty: number
  notDonePenalty: number
  suspiciousPenalty: number
}

export type DailyPlanPersonScore = {
  eligible: number
  done: number
  skipped: number
  /** 점수 감점에 쓰는 미실시( skipped + 과거/마감 미완료 ). 오늘 열린 진행중은 제외 */
  notDone: number
  late: number
  suspicious: number
  doneRate: number
  score: number
  grade: DailyPlanScoreGrade
  breakdown: DailyPlanScoreBreakdown
}

export type DutyAllowMultipliers = Record<DailyPlanScoreGrade, number>

export const DEFAULT_DUTY_ALLOW_MULTIPLIERS: DutyAllowMultipliers = {
  S: 100,
  A: 80,
  B: 50,
  C: 0,
  F: 0,
}

export function clampScore(n: number): number {
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(100, Math.round(n)))
}

export function gradeFromScore(score: number): DailyPlanScoreGrade {
  const s = clampScore(score)
  if (s >= 90) return "S"
  if (s >= 80) return "A"
  if (s >= 70) return "B"
  if (s >= 60) return "C"
  return "F"
}

/** 전액 기준 × 등급 배율(%). 일정 없는 직원은 호출하지 않음. */
export function dutyAllowAmount(
  base: number,
  grade: DailyPlanScoreGrade,
  multipliers: DutyAllowMultipliers = DEFAULT_DUTY_ALLOW_MULTIPLIERS
): number {
  const b = Math.max(0, Math.floor(Number(base) || 0))
  const pct = Math.max(0, Math.min(100, Number(multipliers[grade] ?? 0) || 0))
  return Math.floor((b * pct) / 100)
}

function isWorkItem(it: DailyPlanScoreItemInput): boolean {
  return it.source !== "visit" && it.status !== "cancelled"
}

/** 과거일·마감 계획의 미완료, 또는 skipped → 미실시 집계 대상 */
export function countsAsNotDone(opts: {
  planDate: string
  planStatus: string
  todayYmd: string
  status: string
}): boolean {
  if (opts.status === "skipped") return true
  if (isDailyPlanProgressDone(opts.status)) return false
  if (opts.status === "cancelled") return false
  const closedOrPast = opts.planDate < opts.todayYmd || opts.planStatus === "closed"
  if (!closedOrPast) return false
  return opts.status === "todo" || opts.status === "doing" || opts.status === "delegated"
}

export function countLateForPlan(opts: {
  planDate: string
  todayYmd: string
  nowHm: string
  shiftIn?: string
  travelMinutes?: number
  items: DailyPlanScoreItemInput[]
}): number {
  const { planDate, todayYmd, nowHm, items } = opts
  const work = items.filter(isWorkItem)
  if (planDate > todayYmd) return 0
  if (planDate < todayYmd) {
    return work.filter((i) => i.status === "todo" || i.status === "doing").length
  }
  const active = items.filter((i) => i.status !== "cancelled")
  const timelineItems: TimelineItemInput[] = active.map((i, idx) => ({
    id: Number(i.id) > 0 ? Number(i.id) : idx + 1,
    source: i.source,
    storeName: String(i.storeName || ""),
    timeSlot: String(i.timeSlot || ""),
    estMinutes: Number(i.estMinutes) || 0,
  }))
  const { slots } = computePlanTimeline(timelineItems, {
    shiftIn: opts.shiftIn || "",
    travelMinutes: opts.travelMinutes,
  })
  const nowMin = hmToMin(nowHm) ?? 0
  let late = 0
  for (let idx = 0; idx < timelineItems.length; idx++) {
    const ti = timelineItems[idx]
    const status = active[idx]?.status || "todo"
    if (lateMinutes(slots.get(ti.id), status, nowMin, DAILY_PLAN_LATE_GRACE_MINUTES) > 0) late += 1
  }
  return late
}

/**
 * 한 사람·기간 점수. plans가 비면 eligible=0 (급여 연동 시 제외).
 */
export function computeDailyPlanPersonScore(opts: {
  plans: DailyPlanScorePlanInput[]
  todayYmd: string
  nowHm?: string
  /** 테스트·백필용. 기본 0 */
  suspiciousCount?: number
}): DailyPlanPersonScore {
  const todayYmd = opts.todayYmd
  const nowHm = opts.nowHm || "12:00"
  let eligible = 0
  let done = 0
  let skipped = 0
  let notDone = 0
  let late = 0

  for (const plan of opts.plans) {
    const work = plan.items.filter(isWorkItem)
    eligible += work.length
    done += work.filter((i) => isDailyPlanProgressDone(i.status)).length
    skipped += work.filter((i) => i.status === "skipped").length
    for (const i of work) {
      if (
        countsAsNotDone({
          planDate: plan.planDate,
          planStatus: plan.planStatus,
          todayYmd,
          status: i.status,
        })
      ) {
        notDone += 1
      }
    }
    late += countLateForPlan({
      planDate: plan.planDate,
      todayYmd,
      nowHm,
      shiftIn: plan.shiftIn,
      travelMinutes: plan.travelMinutes,
      items: plan.items,
    })
  }

  const suspicious = Math.max(0, Math.floor(Number(opts.suspiciousCount) || 0))
  const doneRate = eligible > 0 ? Math.round((done / eligible) * 100) : 0
  /** 완료 기여 최대 70 + 품질 보너스 최대 30(지연·미실시·의심 페널티로 차감) → 만점 100 */
  const completionPts = eligible > 0 ? (done / eligible) * 70 : 0
  const latePenalty = Math.min(15, late)
  const notDonePenalty = eligible > 0 ? (notDone / eligible) * 20 : 0
  const suspiciousPenalty = Math.min(15, suspicious * 3)
  const qualityPts = eligible > 0 ? Math.max(0, 30 - latePenalty - notDonePenalty - suspiciousPenalty) : 0
  const raw = eligible > 0 ? completionPts + qualityPts : 0
  const score = clampScore(raw)
  const grade = gradeFromScore(score)

  return {
    eligible,
    done,
    skipped,
    notDone,
    late,
    suspicious,
    doneRate,
    score,
    grade,
    breakdown: {
      completionPts: Math.round(completionPts * 10) / 10,
      latePenalty,
      notDonePenalty: Math.round(notDonePenalty * 10) / 10,
      suspiciousPenalty,
    },
  }
}

/** 연동 ON일 때 근면수당 게이트: 일정 점수가 있고 최소 등급 미달이면 false */
export function dutyScorePassesDiligenceGate(
  hasPlans: boolean,
  grade: DailyPlanScoreGrade | null,
  minGrade: DailyPlanScoreGrade,
  gateEnabled: boolean
): boolean {
  if (!gateEnabled) return true
  if (!hasPlans || !grade) return true
  return employeeMeetsMinEvalLetterGrade(grade, minGrade)
}
