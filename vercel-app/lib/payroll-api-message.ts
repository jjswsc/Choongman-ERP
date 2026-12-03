/**
 * 급여 API가 돌려주는 한국어 msg를 관리자 UI 언어로 바꾼다.
 * 서버 문구·상태 코드는 그대로 두고, 화면에 보일 때만 번역한다.
 */
import { i18nVar } from "@/lib/payroll-explain-i18n"

const EXACT: Record<string, string> = {
  "월(yyyy-MM)을 선택해주세요.": "pay_month_required",
  "조회할 월(yyyy-MM)을 선택해주세요.": "pay_month_select",
  "귀속월(yyyy-MM)을 선택해 주세요.": "pay_month_required",
  "저장할 데이터가 없습니다.": "pay_no_data_to_save",
  "급여 내역 조회 중 오류가 발생했습니다.": "pay_records_error",
  "급여 계산 중 오류가 발생했습니다.": "pay_api_calc_error",
  "허용되지 않은 매장 접근입니다.": "pay_api_store_forbidden",
  "매장 접근 권한이 없습니다.": "pay_api_store_no_access",
  "오피스(본사) 급여 저장 권한이 없습니다.": "pay_api_office_save_denied",
  "공개할 직원을 선택해 주세요.": "pay_api_pick_targets",
  "오피스(본사) 급여 공개 권한이 없습니다.": "pay_api_office_publish_denied",
  "미공개할 급여 기록을 찾지 못했습니다.": "pay_api_unpublish_missing",
  "공개할 급여 기록을 찾지 못했습니다. 먼저 DB에 저장해 주세요.": "pay_api_publish_missing",
  "published_at 컬럼이 없습니다. sql/payroll_records_published_at.sql 을 먼저 실행해 주세요.":
    "pay_api_published_at_missing",
}

export function translatePayrollApiMessage(msg: string | undefined, t: (k: string) => string): string {
  if (!msg) return ""
  const m = msg.trim()
  if (!m) return ""
  const exact = EXACT[m]
  if (exact) return t(exact)
  if (m.startsWith("저장 실패:")) return t("pay_save_fail") + m.slice("저장 실패:".length)
  if (m.startsWith("공개 실패:")) return t("pay_api_publish_fail") + m.slice("공개 실패:".length)
  const overlap = m.match(/^(.+)의 근무기간이 (\d{4}-\d{2}) 급여와 겹칩니다\. 주기를 확인한 뒤 다시 저장하세요\.$/)
  if (overlap) return i18nVar(t("pay_api_period_overlap"), { name: overlap[1], month: overlap[2] })
  return m
}
