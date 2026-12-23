import { describe, expect, it } from "vitest"
import { suggestHandoffTitle } from "@/lib/ai/handoff-storage"

describe("suggestHandoffTitle", () => {
  it("첫 줄에서 마크다운 기호를 빼고 제목으로 쓴다", () => {
    expect(suggestHandoffTitle("## **오늘 마감 안내**\n본문", "기본")).toBe("오늘 마감 안내")
    expect(suggestHandoffTitle("- 실롬 결근 1명 확인", "기본")).toBe("실롬 결근 1명 확인")
  })

  it("쓸 줄이 없으면 기본 제목", () => {
    expect(suggestHandoffTitle("\n\n", "AI 답변 기반 공지")).toBe("AI 답변 기반 공지")
  })

  it("80자로 자른다", () => {
    expect(suggestHandoffTitle("가".repeat(120), "기본")).toHaveLength(80)
  })
})
