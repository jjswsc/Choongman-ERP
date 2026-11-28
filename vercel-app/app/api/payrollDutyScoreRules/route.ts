import { NextRequest, NextResponse } from 'next/server'
import { supabaseUpsert } from '@/lib/supabase-server'
import { requireAuth } from '@/lib/verify-auth'
import { forbidUnlessAdminPayroll } from '@/lib/payroll-admin-gate'
import { isAccountingRole, isOfficeRole } from '@/lib/permissions'
import { EVAL_LETTER_GRADES, parseEvalLetterGrade } from '@/lib/payroll-haz-eval-grade'
import {
  DEFAULT_PAYROLL_DUTY_SCORE_RULES,
  dutyScoreRulesToSettingsRows,
  loadPayrollDutyScoreRules,
  type PayrollDutyScoreRules,
} from '@/lib/payroll-duty-score-settings'
import { DEFAULT_DUTY_ALLOW_MULTIPLIERS } from '@/lib/daily-plan-score'

function canEditPayrollRules(role: string): boolean {
  return isOfficeRole(role) || isAccountingRole(role)
}

function readBool(v: unknown, defaultVal: boolean): boolean {
  if (v === false || v === 0 || v === '0' || v === 'false') return false
  if (v === true || v === 1 || v === '1' || v === 'true') return true
  return defaultVal
}

function readPct(v: unknown, fallback: number): number {
  const n = Math.floor(Number(v))
  if (!Number.isFinite(n)) return fallback
  return Math.max(0, Math.min(100, n))
}

/** GET: 일정표 성과수당·근면 게이트 규칙 */
export async function GET(req: NextRequest) {
  const headers = new Headers()
  headers.set('Access-Control-Allow-Origin', '*')

  const authResult = await requireAuth(req, 'manager')
  if (authResult.errorResponse) return authResult.errorResponse
  const payrollGate = forbidUnlessAdminPayroll(authResult.auth.role, headers)
  if (payrollGate) return payrollGate

  try {
    const rules = await loadPayrollDutyScoreRules()
    return NextResponse.json(
      {
        ...rules,
        gradeOptions: [...EVAL_LETTER_GRADES],
        canEdit: canEditPayrollRules(authResult.auth.role || ''),
      },
      { headers }
    )
  } catch (e) {
    console.error('payrollDutyScoreRules GET:', e)
    return NextResponse.json(
      {
        ...DEFAULT_PAYROLL_DUTY_SCORE_RULES,
        multipliers: { ...DEFAULT_DUTY_ALLOW_MULTIPLIERS },
        gradeOptions: [...EVAL_LETTER_GRADES],
        canEdit: false,
      },
      { headers }
    )
  }
}

/** POST: 규칙 저장 (본사·회계). enabled 기본 false 유지 권장. */
export async function POST(req: NextRequest) {
  const headers = new Headers()
  headers.set('Access-Control-Allow-Origin', '*')

  const authResult = await requireAuth(req, 'manager')
  if (authResult.errorResponse) return authResult.errorResponse
  const payrollGate = forbidUnlessAdminPayroll(authResult.auth.role, headers)
  if (payrollGate) return payrollGate
  if (!canEditPayrollRules(authResult.auth.role || '')) {
    return NextResponse.json({ success: false, message: '본사 또는 회계 권한이 필요합니다.' }, { status: 403, headers })
  }

  try {
    const body = (await req.json()) as Partial<PayrollDutyScoreRules> & {
      multipliers?: Partial<PayrollDutyScoreRules['multipliers']>
    }
    const minParsed = parseEvalLetterGrade(body.diligenceMinGrade)
    const rules: PayrollDutyScoreRules = {
      enabled: readBool(body.enabled, false),
      allowBase: Math.max(0, Math.floor(Number(body.allowBase) || 0)),
      multipliers: {
        S: readPct(body.multipliers?.S, DEFAULT_DUTY_ALLOW_MULTIPLIERS.S),
        A: readPct(body.multipliers?.A, DEFAULT_DUTY_ALLOW_MULTIPLIERS.A),
        B: readPct(body.multipliers?.B, DEFAULT_DUTY_ALLOW_MULTIPLIERS.B),
        C: readPct(body.multipliers?.C, DEFAULT_DUTY_ALLOW_MULTIPLIERS.C),
        F: readPct(body.multipliers?.F, DEFAULT_DUTY_ALLOW_MULTIPLIERS.F),
      },
      diligenceGate: readBool(body.diligenceGate, true),
      diligenceMinGrade: minParsed ?? DEFAULT_PAYROLL_DUTY_SCORE_RULES.diligenceMinGrade,
    }

    const now = new Date().toISOString()
    await supabaseUpsert('system_settings', dutyScoreRulesToSettingsRows(rules, now), 'key')
    return NextResponse.json({ success: true, ...rules }, { headers })
  } catch (e) {
    console.error('payrollDutyScoreRules POST:', e)
    return NextResponse.json({ success: false, message: String(e) }, { status: 500, headers })
  }
}
