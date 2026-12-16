import { describe, expect, it } from "vitest"
import { shouldShowTranslatedOriginal } from "@/lib/translated-with-original"

describe("shouldShowTranslatedOriginal", () => {
  it("shows original only when translation differs", () => {
    expect(shouldShowTranslatedOriginal("ท้องเสีย", "설사")).toBe(true)
    expect(shouldShowTranslatedOriginal("설사", "설사")).toBe(false)
    expect(shouldShowTranslatedOriginal("", "설사")).toBe(false)
    expect(shouldShowTranslatedOriginal("ท้องเสีย", "")).toBe(false)
  })
})
