/**
 * payroll_records.status 는 DB에 한국어 코드로 저장된다 (대기 / 확정 / 지급대기).
 * 화면·엑셀에는 관리자 UI 언어의 문구만 보여 준다.
 */

const CONFIRMED = new Set(["확정", "confirmed", "Confirmed"])
const PAY_PENDING = new Set(["지급대기"])
const DRAFT = new Set(["대기", "pending", "Pending", "draft", "Draft"])

export function payrollRecordStatusKey(status: string | null | undefined): string | null {
  const s = String(status ?? "").trim()
  if (!s) return "pay_status_pending"
  if (CONFIRMED.has(s)) return "pay_status_confirmed"
  if (PAY_PENDING.has(s)) return "pay_status_pending"
  if (DRAFT.has(s)) return "pay_status_draft"
  if (/[\uac00-\ud7af]/.test(s)) return "pay_status_draft"
  return null
}

export function payrollRecordStatusLabel(
  status: string | null | undefined,
  t: (k: string) => string
): string {
  const key = payrollRecordStatusKey(status)
  if (key) return t(key)
  return String(status ?? "").trim()
}

/** 급여 변경 이력의 sal_type (Monthly / Hourly / 월급 등) */
export function payrollSalTypeLabel(salType: string | null | undefined, t: (k: string) => string): string {
  const s = String(salType ?? "").trim()
  if (!s) return "-"
  if (s === "Monthly" || s === "월급" || s === "월급제") return t("emp_sal_monthly")
  if (s === "Hourly" || s === "시급" || s === "시급제") return t("emp_sal_hourly")
  if (s === "Part-time" || s === "파트타임" || s === "파트") return t("emp_sal_parttime")
  if (/[\uac00-\ud7af]/.test(s)) return t("emp_label_sal_type")
  return s
}
