/** 주문 요약의 `+N more`·출고지 `(미지정)` 은 서버가 언어 없이 붙인다. 화면에서 로그인 언어로 바꾼다. */

const ENGLISH_MORE = /\s+\+(\d+)\s+more$/

export function formatOrderItemSummary(
  t: (k: string) => string,
  opts: { items?: { name?: string | null }[] | null; summary?: string | null }
): string {
  const names = (opts.items || []).map((it) => String(it?.name || "").trim()).filter(Boolean)
  const first = names[0] || ""
  if (first && names.length > 1) {
    return `${first} ${t("orderSummaryMore").replace("{n}", String(names.length - 1))}`
  }
  if (first) return first

  const raw = String(opts.summary || "").trim()
  if (!raw || raw === "Items" || raw === "내용 없음") return t("orderSummaryEmpty")
  if (raw === "강제출고") return t("outTypeForce")
  const more = raw.match(ENGLISH_MORE)
  if (more) {
    const head = raw.replace(ENGLISH_MORE, "").trim()
    if (head) return `${head} ${t("orderSummaryMore").replace("{n}", more[1])}`
  }
  return raw
}

export function formatOutboundLocationLabel(
  t: (k: string) => string,
  loc: string | null | undefined
): string {
  const s = String(loc || "").trim()
  if (!s || s === "(미지정)" || s === "(Unspecified)") return t("outWhUnspecified")
  return s
}
