/** AI 답변과 별개로 도구 조회 결과에서 바로 뽑은 핵심 수치 (서버·클라이언트 공용) */

export type AiFactTone = "neutral" | "good" | "warn" | "bad"

export type AiFact = {
  key: string
  label: string
  value: number | string
  unit?: string
  /** 매장·기간 등 수치의 범위 */
  context?: string
  tool: string
  tone?: AiFactTone
}

function numberVariants(n: number): string[] {
  const out = new Set<string>()
  const rounded = Math.round(n)
  out.add(String(rounded))
  out.add(rounded.toLocaleString("en-US"))
  if (!Number.isInteger(n)) {
    const one = Math.round(n * 10) / 10
    out.add(String(one))
    out.add(one.toLocaleString("en-US", { maximumFractionDigits: 1 }))
  }
  return [...out]
}

/** 답변 본문에 이 수치가 그대로(천 단위 쉼표 허용) 들어 있는지 */
export function answerMentionsFact(answer: string, fact: Pick<AiFact, "value">): boolean {
  const text = String(answer || "")
  if (typeof fact.value === "number") {
    if (!Number.isFinite(fact.value)) return true
    return numberVariants(fact.value).some((v) => {
      const re = new RegExp(`(^|[^\\d.,])${v.replace(/[.,]/g, (c) => `\\${c}`)}(?![\\d])`)
      return re.test(text)
    })
  }
  const s = String(fact.value || "").trim()
  return !s || text.includes(s)
}

export function formatAiFactValue(fact: Pick<AiFact, "value" | "unit">): string {
  const v =
    typeof fact.value === "number"
      ? new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(fact.value)
      : String(fact.value)
  return fact.unit ? `${v} ${fact.unit}` : v
}
