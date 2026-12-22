/** 아침 브리핑 — 이상 감지·문구 생성 (순수 함수, 서버·클라이언트 공용) */

export type BriefingLang = "ko" | "en" | "th"

export type BriefingStoreRow = {
  store: string
  sales: number
  orders: number
  /** 최근 4주 같은 요일 평균 매출 (없으면 null) */
  baselineSales: number | null
  changePct: number | null
  scheduled: number
  clockedIn: number
  absent: number
  late: number
  openComplaints: number
  closeMissing: boolean
  closeDiff: number | null
}

export type BriefingAnomalyKind =
  | "sales_drop"
  | "sales_spike"
  | "absent"
  | "late"
  | "close_missing"
  | "close_diff"
  | "complaints_open"

export type BriefingAnomaly = {
  store: string
  kind: BriefingAnomalyKind
  severity: "high" | "medium"
  value: number
  baseline?: number | null
}

export type BriefingThresholds = {
  salesDropPct: number
  salesSpikePct: number
  /** 기준 매출이 이보다 작으면 매출 변동 이상 감지 안 함 (THB) */
  minBaselineSales: number
  closeDiffAbs: number
  lateCount: number
  openComplaints: number
}

export const DEFAULT_BRIEFING_THRESHOLDS: BriefingThresholds = {
  salesDropPct: 30,
  salesSpikePct: 60,
  minBaselineSales: 3000,
  closeDiffAbs: 100,
  lateCount: 2,
  openComplaints: 3,
}

export type DailyBriefing = {
  date: string
  scopeStore: string
  generatedAt: string
  lang: BriefingLang
  totals: {
    sales: number
    orders: number
    baselineSales: number | null
    changePct: number | null
    scheduled: number
    clockedIn: number
    absent: number
    late: number
    openComplaints: number
    closeMissing: number
  }
  stores: BriefingStoreRow[]
  anomalies: BriefingAnomaly[]
  text: string
}

export function salesChangePct(sales: number, baseline: number | null): number | null {
  if (baseline == null || baseline <= 0) return null
  return Math.round(((sales - baseline) / baseline) * 1000) / 10
}

/** 최근 4주 같은 요일 평균 — 0원 날은 휴무로 보고 제외 */
export function sameWeekdayBaseline(dailySales: Record<string, number>, date: string, addDays: (ymd: string, d: number) => string): number | null {
  const values = [7, 14, 21, 28].map((d) => dailySales[addDays(date, -d)] || 0).filter((v) => v > 0)
  if (!values.length) return null
  return Math.round(values.reduce((s, v) => s + v, 0) / values.length)
}

export function detectBriefingAnomalies(
  rows: BriefingStoreRow[],
  th: BriefingThresholds = DEFAULT_BRIEFING_THRESHOLDS
): BriefingAnomaly[] {
  const out: BriefingAnomaly[] = []
  for (const r of rows) {
    if (r.baselineSales != null && r.baselineSales >= th.minBaselineSales && r.changePct != null) {
      if (r.changePct <= -th.salesDropPct) {
        out.push({ store: r.store, kind: "sales_drop", severity: r.changePct <= -th.salesDropPct * 1.5 ? "high" : "medium", value: r.changePct, baseline: r.baselineSales })
      } else if (r.changePct >= th.salesSpikePct) {
        out.push({ store: r.store, kind: "sales_spike", severity: "medium", value: r.changePct, baseline: r.baselineSales })
      }
    }
    if (r.closeMissing) out.push({ store: r.store, kind: "close_missing", severity: "high", value: r.sales })
    else if (r.closeDiff != null && Math.abs(r.closeDiff) >= th.closeDiffAbs) {
      out.push({ store: r.store, kind: "close_diff", severity: Math.abs(r.closeDiff) >= th.closeDiffAbs * 10 ? "high" : "medium", value: r.closeDiff })
    }
    if (r.absent > 0) out.push({ store: r.store, kind: "absent", severity: r.absent >= 2 ? "high" : "medium", value: r.absent })
    if (r.late >= th.lateCount) out.push({ store: r.store, kind: "late", severity: "medium", value: r.late })
    if (r.openComplaints >= th.openComplaints) out.push({ store: r.store, kind: "complaints_open", severity: "medium", value: r.openComplaints })
  }
  const rank = (a: BriefingAnomaly) => (a.severity === "high" ? 0 : 1)
  return out.sort((a, b) => rank(a) - rank(b) || a.store.localeCompare(b.store))
}

const L: Record<BriefingLang, Record<string, string>> = {
  ko: {
    title: "📊 AI 아침 브리핑",
    total: "전체 매출",
    orders: "주문",
    ordersUnit: "건",
    vsUsual: "평소 같은 요일 대비",
    check: "⚠️ 확인 필요",
    none: "✅ 특이사항 없음",
    stores: "🏪 매장별",
    in: "출근",
    late: "지각",
    absent: "미출근",
    people: "명",
    sales_drop: "매출 감소",
    sales_spike: "매출 급증",
    close_missing: "일마감 미입력",
    close_diff: "정산 차액",
    complaints_open: "미처리 불만",
    usual: "평소",
    count: "건",
    more: "외",
  },
  en: {
    title: "📊 AI morning briefing",
    total: "Total sales",
    orders: "Orders",
    ordersUnit: "",
    vsUsual: "vs usual same weekday",
    check: "⚠️ Needs attention",
    none: "✅ Nothing unusual",
    stores: "🏪 By store",
    in: "In",
    late: "Late",
    absent: "No-show",
    people: "",
    sales_drop: "Sales drop",
    sales_spike: "Sales spike",
    close_missing: "Daily close missing",
    close_diff: "Close variance",
    complaints_open: "Open complaints",
    usual: "usual",
    count: "",
    more: "more",
  },
  th: {
    title: "📊 สรุปเช้า AI",
    total: "ยอดขายรวม",
    orders: "ออเดอร์",
    ordersUnit: "",
    vsUsual: "เทียบวันเดียวกันปกติ",
    check: "⚠️ ต้องตรวจสอบ",
    none: "✅ ไม่มีความผิดปกติ",
    stores: "🏪 แยกสาขา",
    in: "เข้างาน",
    late: "สาย",
    absent: "ไม่มา",
    people: " คน",
    sales_drop: "ยอดขายลดลง",
    sales_spike: "ยอดขายพุ่ง",
    close_missing: "ยังไม่ปิดยอด",
    close_diff: "ส่วนต่างปิดยอด",
    complaints_open: "ข้อร้องเรียนค้าง",
    usual: "ปกติ",
    count: "",
    more: "อีก",
  },
}

function fmt(n: number): string {
  return Math.round(n).toLocaleString("en-US")
}

function pct(n: number | null): string {
  if (n == null) return ""
  return `${n > 0 ? "+" : ""}${n}%`
}

export function describeAnomaly(a: BriefingAnomaly, lang: BriefingLang): string {
  const t = L[lang]
  switch (a.kind) {
    case "sales_drop":
    case "sales_spike":
      return `${a.store} ${t[a.kind]} ${pct(a.value)}${a.baseline != null ? ` (${t.usual} ${fmt(a.baseline)} THB)` : ""}`
    case "close_missing":
      return `${a.store} ${t.close_missing} (${fmt(a.value)} THB)`
    case "close_diff":
      return `${a.store} ${t.close_diff} ${a.value > 0 ? "+" : ""}${fmt(a.value)} THB`
    case "absent":
      return `${a.store} ${t.absent} ${a.value}${t.people}`
    case "late":
      return `${a.store} ${t.late} ${a.value}${t.people}`
    case "complaints_open":
      return `${a.store} ${t.complaints_open} ${a.value}${t.count}`
  }
}

/** LINE에 바로 붙여넣을 수 있는 텍스트 (표·굵게 없음) */
export function formatBriefingText(
  b: Pick<DailyBriefing, "date" | "totals" | "stores" | "anomalies">,
  lang: BriefingLang,
  opts?: { maxAnomalies?: number; maxStores?: number }
): string {
  const t = L[lang]
  const maxA = opts?.maxAnomalies ?? 10
  const maxS = opts?.maxStores ?? 30
  const lines: string[] = [`${t.title} · ${b.date}`]
  const change = b.totals.changePct != null ? ` (${t.vsUsual} ${pct(b.totals.changePct)})` : ""
  lines.push(`${t.total} ${fmt(b.totals.sales)} THB${change} · ${t.orders} ${fmt(b.totals.orders)}${t.ordersUnit}`)
  if (b.totals.scheduled > 0 || b.totals.clockedIn > 0) {
    lines.push(
      `${t.in} ${b.totals.clockedIn}/${b.totals.scheduled}${t.people} · ${t.absent} ${b.totals.absent}${t.people} · ${t.late} ${b.totals.late}${t.people}`
    )
  }
  lines.push("")
  if (b.anomalies.length) {
    lines.push(`${t.check} ${b.anomalies.length}${t.count}`)
    b.anomalies.slice(0, maxA).forEach((a, i) => lines.push(`${i + 1}. ${a.severity === "high" ? "🔴" : "🟠"} ${describeAnomaly(a, lang)}`))
    if (b.anomalies.length > maxA) lines.push(`… ${t.more} ${b.anomalies.length - maxA}`)
  } else {
    lines.push(t.none)
  }
  const active = b.stores.filter((s) => s.sales > 0 || s.scheduled > 0)
  if (active.length > 1) {
    lines.push("", t.stores)
    for (const s of active.slice(0, maxS)) {
      const parts = [`${fmt(s.sales)} THB${s.changePct != null ? ` (${pct(s.changePct)})` : ""}`]
      if (s.scheduled > 0) parts.push(`${t.in} ${s.clockedIn}/${s.scheduled}`)
      if (s.late > 0) parts.push(`${t.late} ${s.late}`)
      lines.push(`- ${s.store} ${parts.join(" · ")}`)
    }
  }
  return lines.join("\n")
}
