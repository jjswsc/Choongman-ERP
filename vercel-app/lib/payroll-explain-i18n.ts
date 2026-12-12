/**
 * getPayrollCalc API는 calcExplain의 reason/detail을 한국어로 보냄.
 * 급여 계산 UI 언어에 맞게 표시하기 위한 매핑.
 */

import { tryTranslatePayrollLeaveDetail } from "@/lib/leave-type-i18n"

export function i18nVar(template: string, vars: Record<string, string | number>): string {
  let s = template
  for (const [k, v] of Object.entries(vars)) {
    s = s.split(`{{${k}}}`).join(String(v))
  }
  for (const [k, v] of Object.entries(vars)) {
    s = s.split(`{${k}}`).join(String(v))
  }
  return s
}

const REASON_KEY: Record<string, string> = {
  "시급제 기본급": "pay_explain_reason_salary_hourly",
  "월급제 기본급": "pay_explain_reason_salary_monthly",
  직책수당: "pay_pos_allow",
  "주방 위험수당": "pay_explain_reason_haz_kitchen",
  "위험수당 미지급": "pay_explain_reason_haz_not_paid",
  "위험수당 합계": "pay_explain_reason_haz_sum",
  근면수당: "pay_explain_reason_diligence",
  "근면수당 미지급": "pay_explain_reason_diligence_miss",
  "생일 보너스": "pay_birth",
  "공휴일 근무수당": "pay_explain_reason_holiday_work",
  "공휴일 수당 합계": "pay_explain_reason_holiday_sum",
  "연장근무(1.5배)": "pay_explain_reason_ot_15",
  "연장근무 미인정": "pay_explain_reason_ot_not_counted",
  "OT 합계": "pay_explain_reason_ot_sum",
  "지각 공제": "pay_explain_reason_late_ded",
  "조퇴 공제": "pay_explain_reason_early_ded",
  "반차 공제": "pay_explain_reason_half_day",
  "지각/조퇴 공제 합계": "pay_explain_reason_late_early_sum",
  무급휴가: "pay_explain_reason_unpaid_leave",
  "결석 공제": "pay_explain_reason_absence",
  "기타 공제 합계": "pay_explain_reason_other_sum",
  "SSO(사회보험) 공제": "pay_explain_reason_sso",
  "원천징수세(3%)": "pay_explain_reason_wht3",
  "원천징수세(PND1)": "pay_explain_reason_wht_pnd1",
  "일정 성과수당": "pay_duty_performance_allow",
  "일정 성과수당 제외": "pay_explain_reason_duty_excluded",
  "일정 성과 연동 꺼짐": "pay_explain_duty_off",
  "매출 보너스 제외": "pay_explain_reason_sales_excluded",
  "직책수당 제외": "pay_explain_reason_pos_excluded",
  "위험수당 제외": "pay_explain_reason_haz_excluded",
  "근면수당 제외": "pay_explain_reason_diligence_excluded",
  "생일 보너스 제외": "pay_explain_reason_birth_excluded",
  "매출 보너스 비활성": "pay_explain_reason_sales_off",
  "적용 구간 없음": "pay_explain_reason_sales_no_tier",
  "매출 구간 누적": "pay_explain_reason_sales_tier",
  "지정자 배수": "pay_explain_reason_sales_designee_mult",
  배수: "pay_explain_reason_sales_mult",
  "결근 패널티": "pay_explain_reason_sales_absence",
  "최종 매출 보너스": "pay_explain_reason_sales_final",
}

export function isPayrollExplainSumRow(reason: string): boolean {
  return reason.includes("합계")
}

export function translatePayrollExplainReason(reason: string, t: (k: string) => string): string {
  const key = REASON_KEY[reason]
  return key ? t(key) : reason
}

const DETAIL_FIXED: Record<string, string> = {
  "인사 정보의 월 고정 수당": "pay_explain_d_hr_pos_fixed",
  "근무 1일분": "pay_explain_d_haz_day_work",
  "근속 1년 이상": "pay_explain_d_birth_tenure",
  "시급제 8시간분": "pay_explain_d_holiday_hourly8",
  "월급제 일당 1회분": "pay_explain_d_holiday_monthly_daily",
  "무급 결석 1일": "pay_explain_d_absence_unpaid_day",
  "해당 월 휴가 미사용(유급·무급 승인 건 포함), 지각·조퇴·결석 없음": "pay_explain_d_diligence_perfect",
  "승인 휴가 사용(유급·무급 포함)": "pay_explain_d_diligence_miss_any_leave",
  "해당 월 승인 휴가·지각·조퇴·결석·무급휴가 없음": "pay_explain_d_diligence_perfect",
  "승인된 휴가 있음": "pay_explain_d_diligence_miss_leave",
  "무급휴가 또는 결석": "pay_explain_d_diligence_miss_absence",
  "지각·조퇴 또는 반차 공제 대상": "pay_explain_d_diligence_miss_late",
  "조건 미충족": "pay_explain_d_diligence_miss_other",
  "인사 설정: SSO 공제 제외 (미가입 등)": "pay_explain_d_sso_exempt_hr",
  "SSO 적용(PND1): 과세표준 미달 — 월 원천세 0": "pay_explain_d_wht_pnd1_zero",
  "공지 미확인 패널티(수당·보너스 제외)": "pay_explain_d_notice_penalty_allow",
  "공지 미확인 패널티(일정 성과수당 제외)": "pay_explain_duty_notice_block",
  "해당 기간 일정표 없음 — 성과수당·근면 게이트 제외": "pay_explain_duty_no_plan",
  "매장 설정에서 사용 안 함": "pay_explain_d_sales_disabled",
}

export function translatePayrollExplainDetail(detail: string, t: (k: string) => string): string {
  const d = detail.trim()
  if (!d) return ""

  const fixedKey = DETAIL_FIXED[d]
  if (fixedKey) return t(fixedKey)

  let m: RegExpMatchArray | null

  m = d.match(/^근무 ([\d.]+)시간 × 시급 (\d+)$/)
  if (m) return i18nVar(t("pay_explain_d_hourly_base"), { hours: m[1], rate: m[2] })

  m = d.match(/^퇴사 (.+) 반영 일할 \(달력 예정근무 (\d+)\/(\d+)일, 등록 월급 (\d+)\)$/)
  if (m) return i18nVar(t("pay_explain_d_resign_prorate"), { date: m[1], num: m[2], den: m[3], sal: m[4] })

  m = d.match(/^퇴사 (.+) — 해당 월 달력 예정근무 0일 \(등록 월급 (\d+)\)$/)
  if (m) return i18nVar(t("pay_explain_d_resign_zero_workdays"), { date: m[1], sal: m[2] })

  m = d.match(/^퇴사 (.+) 해당월 만근에 해당 \(달력 예정 (\d+)일, 등록 월급 (\d+)\)$/)
  if (m) return i18nVar(t("pay_explain_d_resign_full_month"), { date: m[1], days: m[2], sal: m[3] })

  m = d.match(/^평가등급 (.+) 이상 필요 \(현재: (.+)\)$/)
  if (m) {
    const currentRaw = m[2].trim()
    const current =
      currentRaw === "미등록" ? t("pay_explain_d_grade_not_registered") : currentRaw
    return i18nVar(t("pay_explain_d_haz_eval_required"), { min: m[1].trim(), current })
  }

  m = d.match(/^인사 등록 월급 (\d+)$/)
  if (m) return i18nVar(t("pay_explain_d_monthly_registered_sal"), { sal: m[1] })

  m = d.match(/^(\d+)일 × (\d+)$/)
  if (m) return i18nVar(t("pay_explain_d_days_times"), { days: m[1], amt: m[2] })

  m = d.match(/^(\d+)일$/)
  if (m) return i18nVar(t("pay_explain_d_n_days"), { n: m[1] })

  m = d.match(/^([\d.]+)시간 반영$/)
  if (m) return i18nVar(t("pay_explain_d_hours_applied"), { h: m[1] })

  m = d.match(/^(\d+)분 \(최소 (\d+)분 미만\)$/)
  if (m) return i18nVar(t("pay_explain_d_ot_under_min"), { raw: m[1], min: m[2] })

  m = d.match(/^([\d.]+)시간$/)
  if (m) return i18nVar(t("pay_explain_d_n_hours"), { h: m[1] })

  m = d.match(/^(\d+)분$/)
  if (m) return i18nVar(t("pay_explain_d_n_minutes"), { n: m[1] })

  m = d.match(/^10분 이상 지각 (\d+)회$/)
  if (m) return i18nVar(t("pay_explain_d_late3_detail"), { n: m[1] })

  m = d.match(/^지각 (\d+)분, 조퇴 (\d+)분$/)
  if (m) return i18nVar(t("pay_explain_d_late_early_pair"), { late: m[1], early: m[2] })

  m = d.match(/^무급휴가 (\d+)일 \+ 결석 (\d+)일$/)
  if (m) return i18nVar(t("pay_explain_d_other_sum"), { ul: m[1], ab: m[2] })

  m = d.match(/^기본급 기준 (.+) × 5% \(연도 상한 적용\)$/)
  if (m) return i18nVar(t("pay_explain_d_sso_formula"), { base: m[1] })

  m = d.match(/^산정기준 (.+) × 5% \(연도 상한 적용\)$/)
  if (m) return i18nVar(t("pay_explain_d_sso_formula_legacy"), { gross: m[1] })

  m = d.match(/^SSO 제외 대상: 과세기준 (.+) × 3%$/)
  if (m) return i18nVar(t("pay_explain_d_wht3_formula"), { base: m[1] })

  m = d.match(
    /^SSO 적용\(PND1\): 총지급 (.+) − SSO (.+), 연간 과세표준 (.+) → 월 (.+)$/
  )
  if (m) {
    return i18nVar(t("pay_explain_d_wht_pnd1_formula"), {
      gross: m[1],
      sso: m[2],
      annualTaxable: m[3],
      tax: m[4],
    })
  }

  m = d.match(/^(\d+)분 \(([\d.]+)시간\) 반영$/)
  if (m) return i18nVar(t("pay_explain_d_ot_min_hours_applied"), { min: m[1], h: m[2] })

  m = d.match(/^(\d+)분 \(([\d.]+)시간\)$/)
  if (m) return i18nVar(t("pay_explain_d_min_and_hours"), { min: m[1], h: m[2] })

  m = d.match(/^총지급 (.+) → 산정기준 (.+) × 5% \(1,650·상한·50สต\. 반올림\)$/)
  if (m) return i18nVar(t("pay_explain_d_sso_gross_basis"), { gross: m[1], basis: m[2] })

  m = d.match(
    /^급여 규칙에서 연동을 켠 뒤에만 지급됩니다\. 참고 금액 (.+) · 등급 (.+) · 점수 (\d+)$/
  )
  if (m) {
    return i18nVar(t("pay_explain_duty_off_detail"), {
      amount: m[1].trim(),
      grade: m[2].trim(),
      score: m[3],
    })
  }

  m = d.match(/^일정 등급 미달로 근면수당 제외 \(일정 등급 (.+) < 최소 (.+)\)$/)
  if (m) {
    return `${t("pay_explain_duty_diligence_blocked")} (${i18nVar(t("pay_explain_duty_diligence_blocked_detail"), {
      grade: m[1].trim(),
      min: m[2].trim(),
    })})`
  }

  m = d.match(/^점수 (\d+) · 등급 ([^·]+) · 기준 ([\d.]+)×([\d.]+)%$/)
  if (m) {
    return i18nVar(t("pay_explain_duty_paid_detail"), {
      score: m[1],
      grade: m[2].trim(),
      base: m[3],
      pct: m[4],
    })
  }

  m = d.match(/^점수 (\d+) · 등급 ([^·]+) · 배율 0%$/)
  if (m) return i18nVar(t("pay_explain_duty_zero_detail"), { score: m[1], grade: m[2].trim() })

  m = d.match(/^기간 매출 (\d+) — 임계 미달$/)
  if (m) return i18nVar(t("pay_explain_d_sales_below_tier"), { sales: m[1] })

  m = d.match(/^매출 ≥ (\d+) → \+(\d+)$/)
  if (m) return i18nVar(t("pay_explain_d_sales_tier_line"), { threshold: m[1], amount: m[2] })

  m = d.match(/^× ([\d.]+)$/)
  if (m) return i18nVar(t("pay_explain_d_sales_mult"), { mult: m[1] })

  m = d.match(/^(\d+)일 × ([\d.]+)% = −([\d.]+)%$/)
  if (m) return i18nVar(t("pay_explain_d_sales_absence"), { days: m[1], pct: m[2], penalty: m[3] })

  m = d.match(/^기본 (\d+) × ([\d.]+) − 패널티$/)
  if (m) return i18nVar(t("pay_explain_d_sales_final"), { base: m[1], mult: m[2] })

  const leaveLine = tryTranslatePayrollLeaveDetail(d, t)
  if (leaveLine != null) return leaveLine

  return detail
}
