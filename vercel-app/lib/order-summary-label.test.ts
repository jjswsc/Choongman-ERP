import { describe, expect, it } from "vitest"
import { formatOrderItemSummary, formatOutboundLocationLabel } from "./order-summary-label"

const t = (k: string) =>
  (
    {
      orderSummaryMore: "+{n} ခု",
      orderSummaryEmpty: "ပစ္စည်းမရှိ",
      outTypeForce: "အတင်းထုတ်",
      outWhUnspecified: "(သတ်မချက်)",
    } as Record<string, string>
  )[k] || k

describe("formatOrderItemSummary", () => {
  it("translates the extra-item count from the item list", () => {
    const label = formatOrderItemSummary(t, {
      summary: "Frozen Marinade +6 more",
      items: [
        { name: "Frozen Marinade BLK 29-35 g. / Pcs." },
        { name: "Batter" },
        { name: "Sauce" },
      ],
    })
    expect(label).toBe("Frozen Marinade BLK 29-35 g. / Pcs. +2 ခု")
  })

  it("rewrites an English summary when items are missing", () => {
    expect(formatOrderItemSummary(t, { summary: "Frozen Marinade +6 more" })).toBe(
      "Frozen Marinade +6 ခု"
    )
  })

  it("replaces the Korean empty and force-outbound placeholders", () => {
    expect(formatOrderItemSummary(t, { summary: "내용 없음" })).toBe("ပစ္စည်းမရှိ")
    expect(formatOrderItemSummary(t, { summary: "강제출고" })).toBe("အတင်းထုတ်")
  })
})

describe("formatOutboundLocationLabel", () => {
  it("translates the unspecified warehouse token", () => {
    expect(formatOutboundLocationLabel(t, "(미지정)")).toBe("(သတ်မချက်)")
    expect(formatOutboundLocationLabel(t, "Jidubang")).toBe("Jidubang")
  })
})
