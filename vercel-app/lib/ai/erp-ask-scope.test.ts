import { describe, expect, it } from "vitest"
import { clipAskHistory, queryAsksAllStores, resolveAskStoreFromQuery } from "./erp-ask-scope"

describe("queryAsksAllStores", () => {
  it("detects Korean all-store wording", () => {
    expect(queryAsksAllStores("어제 전매장 출근한 총 인원 몇명이야?")).toBe(true)
    expect(queryAsksAllStores("전체 매장 매출 비교")).toBe(true)
    expect(queryAsksAllStores("CM Office 출근 인원")).toBe(false)
  })
})

describe("resolveAskStoreFromQuery", () => {
  it("overrides screen store when the question asks all stores", () => {
    expect(
      resolveAskStoreFromQuery({
        query: "어제 전매장 출근한 총 인원 몇명이야?",
        resolvedStore: "CM Office",
        storeScope: "all",
      })
    ).toBe("All")
  })

  it("keeps own-store scope even if the question says all stores", () => {
    expect(
      resolveAskStoreFromQuery({
        query: "전매장 출근 인원",
        resolvedStore: "CM Silom",
        storeScope: "own_store",
      })
    ).toBe("CM Silom")
  })

  it("keeps all-store scope on a follow-up that does not name a store", () => {
    expect(
      resolveAskStoreFromQuery({
        query: "8명이 출근했는데 왜 22명이라고 하지?",
        resolvedStore: "CM Office",
        storeScope: "all",
        history: [{ role: "user", content: "어제 전매장 출근한 총 인원 몇명이야?" }],
        storeTokens: ["CM Office", "CM Silom"],
      })
    ).toBe("All")
  })
})

describe("clipAskHistory", () => {
  it("keeps the latest turns and drops empty rows", () => {
    const turns = Array.from({ length: 16 }, (_, i) => ({
      role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      content: `m${i}`,
    }))
    const clipped = clipAskHistory([{ role: "user", content: "  " }, ...turns])
    expect(clipped).toHaveLength(12)
    expect(clipped[0]?.content).toBe("m4")
    expect(clipped.at(-1)?.content).toBe("m15")
  })
})
