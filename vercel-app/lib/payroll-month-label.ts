/** 급여 월(YYYY-MM)을 관리자 UI 언어의 그레고리력 월 이름으로 표시한다. */

const PAYROLL_MONTH_LOCALE: Record<string, string> = {
  ko: "ko-KR",
  en: "en-US",
  th: "th-TH",
  mm: "my-MM",
  la: "lo-LA",
  kh: "km-KH",
  vi: "vi-VN",
  ms: "ms-MY",
}

export function formatPayrollMonthLabel(month: string, lang: string): string {
  const m = String(month || "").trim().slice(0, 7)
  if (!/^\d{4}-\d{2}$/.test(m)) return String(month || "")
  const [y, mo] = m.split("-").map((n) => Number(n))
  const utc = new Date(Date.UTC(y, mo - 1, 1))
  return new Intl.DateTimeFormat(PAYROLL_MONTH_LOCALE[lang] || "en-US", {
    year: "numeric",
    month: "long",
    timeZone: "UTC",
    calendar: "gregory",
  }).format(utc)
}
