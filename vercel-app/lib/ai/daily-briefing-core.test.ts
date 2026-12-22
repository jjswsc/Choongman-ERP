import { describe, expect, it } from "vitest"
import {
  detectBriefingAnomalies,
  formatBriefingText,
  salesChangePct,
  sameWeekdayBaseline,
  type BriefingStoreRow,
} from "@/lib/ai/daily-briefing-core"
import { answerMentionsFact } from "@/lib/ai/ai-fact"

function addDays(ymd: string, d: number): string {
  const t = new Date(`${ymd}T00:00:00Z`)
  t.setUTCDate(t.getUTCDate() + d)
  return t.toISOString().slice(0, 10)
}

const row = (p: Partial<BriefingStoreRow>): BriefingStoreRow => ({
  store: "Silom",
  sales: 10000,
  orders: 50,
  baselineSales: 10000,
  changePct: 0,
  scheduled: 5,
  clockedIn: 5,
  absent: 0,
  late: 0,
  openComplaints: 0,
  closeMissing: false,
  closeDiff: 0,
  ...p,
})

describe("baseline", () => {
  it("최근 4주 같은 요일 평균, 0원(휴무) 제외", () => {
    const sales = { "2026-12-14": 10000, "2026-12-07": 0, "2026-11-30": 14000, "2026-11-23": 12000 }
    expect(sameWeekdayBaseline(sales, "2026-12-21", addDays)).toBe(12000)
    expect(sameWeekdayBaseline({}, "2026-12-21", addDays)).toBeNull()
    expect(salesChangePct(6000, 12000)).toBe(-50)
    expect(salesChangePct(6000, null)).toBeNull()
  })
})

describe("detectBriefingAnomalies", () => {
  it("매출 급감·마감 미입력·결근을 잡고 high를 먼저", () => {
    const a = detectBriefingAnomalies([
      row({ store: "Asoke", late: 3 }),
      row({ store: "Silom", sales: 4000, changePct: -60, closeMissing: true, absent: 1 }),
    ])
    expect(a.map((x) => `${x.store}:${x.kind}`)).toEqual([
      "Silom:sales_drop",
      "Silom:close_missing",
      "Asoke:late",
      "Silom:absent",
    ])
  })

  it("기준 매출이 작으면 매출 변동은 무시", () => {
    expect(detectBriefingAnomalies([row({ baselineSales: 1000, sales: 100, changePct: -90 })])).toEqual([])
  })
})

describe("formatBriefingText", () => {
  it("LINE용 — 표·굵게 없이 수치가 그대로 들어간다", () => {
    const stores = [row({ store: "Silom", sales: 12345 }), row({ store: "Asoke", sales: 8000 })]
    const text = formatBriefingText(
      {
        date: "2026-12-21",
        totals: { sales: 20345, orders: 100, baselineSales: null, changePct: null, scheduled: 10, clockedIn: 9, absent: 1, late: 0, openComplaints: 0, closeMissing: 0 },
        stores,
        anomalies: [],
      },
      "th"
    )
    expect(text).not.toMatch(/\*\*|\|/)
    expect(answerMentionsFact(text, { value: 20345 })).toBe(true)
    expect(text).toContain("Silom")
  })
})

describe("answerMentionsFact", () => {
  it("천 단위 쉼표 허용, 다른 숫자의 일부는 불인정", () => {
    expect(answerMentionsFact("출근 8명", { value: 8 })).toBe(true)
    expect(answerMentionsFact("매출 12,345 THB", { value: 12345 })).toBe(true)
    expect(answerMentionsFact("출근 18명", { value: 8 })).toBe(false)
    expect(answerMentionsFact("기록 22건", { value: 8 })).toBe(false)
  })
})
