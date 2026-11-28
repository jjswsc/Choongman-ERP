/**
 * 일정표 점수 → 급여 연동 규칙 (system_settings)
 * 기본 enabled=false — 점수 화면만 쓰고 급여에는 반영하지 않음.
 */
import { supabaseSelectFilter } from '@/lib/supabase-server'
import {
  DEFAULT_DUTY_ALLOW_MULTIPLIERS,
  type DutyAllowMultipliers,
  type DailyPlanScoreGrade,
} from '@/lib/daily-plan-score'
import { parseEvalLetterGrade, type EvalLetterGrade } from '@/lib/payroll-haz-eval-grade'

export const PAYROLL_DUTY_SCORE_KEYS = {
  enabled: 'payroll_duty_score_enabled',
  allowBase: 'payroll_duty_allow_base',
  multS: 'payroll_duty_allow_mult_s',
  multA: 'payroll_duty_allow_mult_a',
  multB: 'payroll_duty_allow_mult_b',
  multC: 'payroll_duty_allow_mult_c',
  multF: 'payroll_duty_allow_mult_f',
  diligenceGate: 'payroll_duty_diligence_gate',
  diligenceMinGrade: 'payroll_duty_diligence_min_grade',
} as const

export type PayrollDutyScoreRules = {
  enabled: boolean
  allowBase: number
  multipliers: DutyAllowMultipliers
  diligenceGate: boolean
  diligenceMinGrade: EvalLetterGrade
}

export const DEFAULT_PAYROLL_DUTY_SCORE_RULES: PayrollDutyScoreRules = {
  enabled: false,
  allowBase: 500,
  multipliers: { ...DEFAULT_DUTY_ALLOW_MULTIPLIERS },
  diligenceGate: true,
  diligenceMinGrade: 'B',
}

function readBool(v: unknown, defaultVal: boolean): boolean {
  if (v === false || v === 0 || v === '0') return false
  if (v === true || v === 1 || v === '1') return true
  if (typeof v === 'string' && v.toLowerCase() === 'false') return false
  if (typeof v === 'string' && v.toLowerCase() === 'true') return true
  return defaultVal
}

function readInt(v: unknown, fallback: number): number {
  const n = Math.floor(Number(v))
  return Number.isFinite(n) ? n : fallback
}

function readPct(v: unknown, fallback: number): number {
  const n = Math.floor(Number(v))
  if (!Number.isFinite(n)) return fallback
  return Math.max(0, Math.min(100, n))
}

/** system_settings에서 일정 성과 연동 규칙 로드 (실패 시 기본값 · enabled=false) */
export async function loadPayrollDutyScoreRules(): Promise<PayrollDutyScoreRules> {
  try {
    const keys = Object.values(PAYROLL_DUTY_SCORE_KEYS)
    const orFilter = `or=(${keys.map((k) => `key.eq.${k}`).join(',')})`
    const rows = (await supabaseSelectFilter('system_settings', orFilter, {
      limit: 20,
    })) as { key?: string; value_json?: unknown }[] | null

    const out: PayrollDutyScoreRules = {
      enabled: DEFAULT_PAYROLL_DUTY_SCORE_RULES.enabled,
      allowBase: DEFAULT_PAYROLL_DUTY_SCORE_RULES.allowBase,
      multipliers: { ...DEFAULT_PAYROLL_DUTY_SCORE_RULES.multipliers },
      diligenceGate: DEFAULT_PAYROLL_DUTY_SCORE_RULES.diligenceGate,
      diligenceMinGrade: DEFAULT_PAYROLL_DUTY_SCORE_RULES.diligenceMinGrade,
    }

    for (const r of rows || []) {
      const k = String(r.key || '')
      const v = r.value_json
      if (k === PAYROLL_DUTY_SCORE_KEYS.enabled) out.enabled = readBool(v, false)
      if (k === PAYROLL_DUTY_SCORE_KEYS.allowBase) out.allowBase = Math.max(0, readInt(v, 500))
      if (k === PAYROLL_DUTY_SCORE_KEYS.multS) out.multipliers.S = readPct(v, 100)
      if (k === PAYROLL_DUTY_SCORE_KEYS.multA) out.multipliers.A = readPct(v, 80)
      if (k === PAYROLL_DUTY_SCORE_KEYS.multB) out.multipliers.B = readPct(v, 50)
      if (k === PAYROLL_DUTY_SCORE_KEYS.multC) out.multipliers.C = readPct(v, 0)
      if (k === PAYROLL_DUTY_SCORE_KEYS.multF) out.multipliers.F = readPct(v, 0)
      if (k === PAYROLL_DUTY_SCORE_KEYS.diligenceGate) out.diligenceGate = readBool(v, true)
      if (k === PAYROLL_DUTY_SCORE_KEYS.diligenceMinGrade) {
        const p = parseEvalLetterGrade(v)
        if (p) out.diligenceMinGrade = p
      }
    }
    return out
  } catch {
    return {
      ...DEFAULT_PAYROLL_DUTY_SCORE_RULES,
      multipliers: { ...DEFAULT_PAYROLL_DUTY_SCORE_RULES.multipliers },
    }
  }
}

export function dutyScoreRulesToSettingsRows(
  rules: PayrollDutyScoreRules,
  updatedAt: string
): { key: string; value_json: unknown; updated_at: string }[] {
  const m = rules.multipliers
  return [
    { key: PAYROLL_DUTY_SCORE_KEYS.enabled, value_json: !!rules.enabled, updated_at: updatedAt },
    { key: PAYROLL_DUTY_SCORE_KEYS.allowBase, value_json: Math.max(0, Math.floor(rules.allowBase)), updated_at: updatedAt },
    { key: PAYROLL_DUTY_SCORE_KEYS.multS, value_json: m.S, updated_at: updatedAt },
    { key: PAYROLL_DUTY_SCORE_KEYS.multA, value_json: m.A, updated_at: updatedAt },
    { key: PAYROLL_DUTY_SCORE_KEYS.multB, value_json: m.B, updated_at: updatedAt },
    { key: PAYROLL_DUTY_SCORE_KEYS.multC, value_json: m.C, updated_at: updatedAt },
    { key: PAYROLL_DUTY_SCORE_KEYS.multF, value_json: m.F, updated_at: updatedAt },
    { key: PAYROLL_DUTY_SCORE_KEYS.diligenceGate, value_json: !!rules.diligenceGate, updated_at: updatedAt },
    {
      key: PAYROLL_DUTY_SCORE_KEYS.diligenceMinGrade,
      value_json: rules.diligenceMinGrade,
      updated_at: updatedAt,
    },
  ]
}

export type { DailyPlanScoreGrade }
