import { describe, expect, it } from "vitest"
import { getUiString } from "./i18n"
import {
  I18N_PAYROLL_UI_EN,
  I18N_PAYROLL_UI_KH,
  I18N_PAYROLL_UI_KO,
  I18N_PAYROLL_UI_LA,
  I18N_PAYROLL_UI_MM,
  I18N_PAYROLL_UI_MS,
  I18N_PAYROLL_UI_TH,
  I18N_PAYROLL_UI_VI,
  PAYROLL_UI_SHARED_KEYS,
} from "./i18n-payroll-ui"
import { translatePayrollApiMessage } from "./payroll-api-message"
import { formatPayrollMonthLabel } from "./payroll-month-label"
import { translatePayrollExplainDetail, translatePayrollExplainReason } from "./payroll-explain-i18n"
import { payrollRecordStatusLabel, payrollSalTypeLabel } from "./payroll-status-label"

const HANGUL = /[\uac00-\ud7af]/
const LANGS = ["ko", "en", "th", "mm", "la", "kh", "vi", "ms"] as const
const PACKS = [
  I18N_PAYROLL_UI_KO,
  I18N_PAYROLL_UI_EN,
  I18N_PAYROLL_UI_TH,
  I18N_PAYROLL_UI_MM,
  I18N_PAYROLL_UI_LA,
  I18N_PAYROLL_UI_KH,
  I18N_PAYROLL_UI_VI,
  I18N_PAYROLL_UI_MS,
]

function tOf(lang: string) {
  return (key: string) => getUiString(lang, key)
}

describe("payroll admin i18n", () => {
  it("shares the same keys in every admin language pack", () => {
    for (const pack of PACKS) {
      for (const key of PAYROLL_UI_SHARED_KEYS) {
        expect(pack[key], key).toBeTruthy()
      }
    }
  })

  it("does not leave Hangul in non-Korean payroll UI packs", () => {
    for (const pack of PACKS) {
      if (pack === I18N_PAYROLL_UI_KO) continue
      for (const [key, value] of Object.entries(pack)) {
        expect(value, key).not.toMatch(HANGUL)
      }
    }
  })

  it("resolves new payroll keys for every admin language", () => {
    for (const lang of LANGS) {
      for (const key of PAYROLL_UI_SHARED_KEYS) {
        const value = getUiString(lang, key)
        expect(value, `${lang}:${key}`).not.toBe(key)
        if (lang !== "ko") expect(value, `${lang}:${key}`).not.toMatch(HANGUL)
      }
    }
  })

  it("translates payroll record status badges", () => {
    const th = tOf("th")
    expect(payrollRecordStatusLabel("대기", th)).toBe("รอดำเนินการ")
    expect(payrollRecordStatusLabel("확정", th)).toBe("ยืนยัน")
    expect(payrollRecordStatusLabel("지급대기", th)).toBe("รอจ่าย")
    expect(payrollRecordStatusLabel("", th)).toBe("รอจ่าย")
    expect(payrollRecordStatusLabel("대기", th)).not.toMatch(HANGUL)

    const en = tOf("en")
    expect(payrollRecordStatusLabel("대기", en)).toBe("Pending")
    expect(payrollRecordStatusLabel("확정", en)).toBe("Confirmed")

    const ko = tOf("ko")
    expect(payrollRecordStatusLabel("대기", ko)).toBe("대기")
    expect(payrollRecordStatusLabel("확정", ko)).toBe("확정")
    expect(payrollRecordStatusLabel("지급대기", ko)).toBe("지급대기")
  })

  it("translates payroll explain lines that used to stay in Korean", () => {
    const th = tOf("th")
    const samples = [
      "매출 보너스 제외",
      "직책수당 제외",
      "위험수당 제외",
      "근면수당 제외",
      "생일 보너스 제외",
      "일정 성과수당 제외",
      "매출 보너스 비활성",
      "적용 구간 없음",
      "매출 구간 누적",
      "지정자 배수",
      "배수",
      "결근 패널티",
      "최종 매출 보너스",
    ]
    for (const reason of samples) {
      const label = translatePayrollExplainReason(reason, th)
      expect(label, reason).not.toBe(reason)
      expect(label, reason).not.toMatch(HANGUL)
    }

    const details = [
      "공지 미확인 패널티(수당·보너스 제외)",
      "공지 미확인 패널티(일정 성과수당 제외)",
      "해당 기간 일정표 없음 — 성과수당·근면 게이트 제외",
      "매장 설정에서 사용 안 함",
      "30분 (0.50시간) 반영",
      "120분 (2.00시간)",
      "총지급 16,500 → 산정기준 15,000 × 5% (1,650·상한·50สต. 반올림)",
      "급여 규칙에서 연동을 켠 뒤에만 지급됩니다. 참고 금액 500 · 등급 B · 점수 80",
      "일정 등급 미달로 근면수당 제외 (일정 등급 C < 최소 B)",
      "점수 80 · 등급 A · 기준 1000×50%",
      "점수 10 · 등급 F · 배율 0%",
      "기간 매출 10000 — 임계 미달",
      "매출 ≥ 50000 → +500",
      "× 2",
      "2일 × 10% = −20%",
      "기본 1000 × 2 − 패널티",
      "SSO 적용(PND1): 과세표준 미달 — 월 원천세 0",
    ]
    for (const detail of details) {
      const label = translatePayrollExplainDetail(detail, th)
      if (detail !== "× 2") expect(label, detail).not.toBe(detail)
      expect(label, detail).not.toMatch(HANGUL)
    }
  })

  it("translates payroll API errors and the announce month label", () => {
    const th = tOf("th")
    expect(translatePayrollApiMessage("오피스(본사) 급여 공개 권한이 없습니다.", th)).not.toMatch(HANGUL)
    expect(translatePayrollApiMessage("공개 실패: timeout", th)).toContain("timeout")
    expect(translatePayrollApiMessage("공개 실패: timeout", th)).not.toMatch(HANGUL)
    expect(
      translatePayrollApiMessage("Ann의 근무기간이 2026-07 급여와 겹칩니다. 주기를 확인한 뒤 다시 저장하세요.", th)
    ).toContain("2026-07")

    const julyTh = formatPayrollMonthLabel("2026-07", "th")
    expect(julyTh).toContain("2026")
    expect(julyTh).not.toMatch(HANGUL)
    expect(julyTh).not.toContain("2569")
    expect(formatPayrollMonthLabel("2026-07", "ko")).toMatch(/2026/)
  })

  it("translates salary type codes on the payroll history tab", () => {
    const th = tOf("th")
    expect(payrollSalTypeLabel("Monthly", th)).not.toBe("Monthly")
    expect(payrollSalTypeLabel("월급", th)).not.toMatch(HANGUL)
    expect(payrollSalTypeLabel("Hourly", th)).not.toMatch(HANGUL)
  })
})
