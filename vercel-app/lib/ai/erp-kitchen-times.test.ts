import { describe, expect, it } from "vitest"
import { classifyKitchenChannel, computeKitchenTimes, parseKitchenTimestampMs } from "@/lib/ai/erp-kitchen-times"

describe("parseKitchenTimestampMs", () => {
  it("tz 없는 값은 방콕 벽시계로 해석", () => {
    expect(parseKitchenTimestampMs("2026-12-22 12:00:00")).toBe(Date.parse("2026-12-22T05:00:00Z"))
  })
  it("+07:00·Z는 표기대로 해석", () => {
    expect(parseKitchenTimestampMs("2026-12-22T12:10:00+07:00")).toBe(Date.parse("2026-12-22T05:10:00Z"))
    expect(parseKitchenTimestampMs("2026-12-22T05:10:00.000Z")).toBe(Date.parse("2026-12-22T05:10:00Z"))
  })
  it("빈 값·이상값은 null", () => {
    expect(parseKitchenTimestampMs("")).toBeNull()
    expect(parseKitchenTimestampMs("abc")).toBeNull()
  })
})

describe("classifyKitchenChannel", () => {
  it("API 배달 memo는 delivery", () => {
    expect(classifyKitchenChannel({ order_type: "dine_in", memo: "grab_order:abc" })).toBe("delivery")
  })
  it("takeout / 기본 dine_in", () => {
    expect(classifyKitchenChannel({ order_type: "take-out" })).toBe("takeout")
    expect(classifyKitchenChannel({ order_type: "" })).toBe("dine_in")
  })
})

describe("computeKitchenTimes", () => {
  const rows = [
    {
      id: "o1",
      store_code: "CM Huamak",
      order_type: "dine_in",
      created_at: "2026-12-22T05:00:00Z",
      items_json: [
        { name: "Chicken", qty: 1, addedAt: "2026-12-22 12:00:00", servedAt: "2026-12-22T12:12:00+07:00" },
        { name: "Rice", qty: 2, addedAt: "2026-12-22 12:00:00", servedAt: "2026-12-22T12:20:00+07:00" },
        { name: "Coke", qty: 1, addedAt: "2026-12-22 12:00:00" },
        { name: "Void", qty: 1, cancelledAt: "2026-12-22 12:01:00" },
      ],
    },
    {
      id: "o2",
      store_code: "CM Huamak",
      order_type: "takeout",
      created_at: "2026-12-22T05:30:00Z",
      items_json: JSON.stringify([
        { name: "Wings", qty: 1, addedAt: "2026-12-22 12:30:00", packedAt: "2026-12-22T12:40:00+07:00" },
      ]),
    },
  ]

  it("줄 소요·체크율·채널·느린 주문 순서", () => {
    const r = computeKitchenTimes(rows, new Map([["o1", "2026-12-22T05:25:00Z"]]))
    expect(r.overall.orders).toBe(2)
    expect(r.overall.lines).toBe(4)
    expect(r.overall.doneLines).toBe(3)
    expect(r.overall.checkRatePct).toBe(75)
    expect(r.overall.avgLineMin).toBe(14)
    expect(r.byChannel.dine_in?.avgLineMin).toBe(16)
    expect(r.byChannel.takeout?.avgLineMin).toBe(10)
    expect(r.slowestOrders[0]).toMatchObject({ orderId: "o1", orderTime: "12:00", lastDoneMin: 20, readyBtnMin: 25 })
    expect(r.byHour).toEqual([{ hour: "12:00", orders: 2, avgLineMin: 14, doneLines: 3 }])
  })

  it("음수·비정상적으로 긴 소요는 제외", () => {
    const r = computeKitchenTimes(
      [
        {
          id: "x",
          created_at: "2026-12-22T05:00:00Z",
          items_json: [
            { name: "A", addedAt: "2026-12-22 12:00:00", servedAt: "2026-12-22T11:50:00+07:00" },
            { name: "B", addedAt: "2026-12-22 12:00:00", servedAt: "2026-12-22T18:00:00+07:00" },
          ],
        },
      ],
      new Map()
    )
    expect(r.overall.doneLines).toBe(0)
    expect(r.slowestOrders).toEqual([])
  })
})
