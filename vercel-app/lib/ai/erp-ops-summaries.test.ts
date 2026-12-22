import { describe, expect, it } from "vitest"
import {
  deliveryPlatformFromMemo,
  normalizeDeliveryPlatformKey,
  summarizeComplaints,
  summarizeDailyClose,
  summarizeDeliveryOps,
  summarizeMenuCost,
  summarizeStoreOrders,
} from "@/lib/ai/erp-ops-summaries"

describe("summarizeComplaints", () => {
  it("접수·조사중·보류만 미처리로 센다", () => {
    const s = summarizeComplaints(
      [
        { id: 1, status: "접수", store_name: "Silom" },
        { id: 2, status: "조사중", store_name: "Silom" },
        { id: 3, status: "완료", store_name: "Asoke" },
        { id: 4, status: "보류", store_name: "Asoke" },
      ],
      { splitByStore: true }
    )
    expect(s.total).toBe(4)
    expect(s.openCount).toBe(3)
  })
})

describe("summarizeDailyClose", () => {
  it("매출이 있는데 마감이 없으면 미입력, 차액은 허용치 이상만", () => {
    const s = summarizeDailyClose([
      { storeCode: "A", businessDate: "2026-12-21", systemTotal: 5000, settlementTotal: 0, diffTotal: 5000, hasSettlement: false, closeStatus: "draft" },
      { storeCode: "B", businessDate: "2026-12-21", systemTotal: 8000, settlementTotal: 7800, diffTotal: 200, hasSettlement: true, closeStatus: "locked" },
      { storeCode: "C", businessDate: "2026-12-21", systemTotal: 3000, settlementTotal: 3000, diffTotal: 0, hasSettlement: true, closeStatus: "locked" },
      { storeCode: "D", businessDate: "2026-12-21", systemTotal: 0, settlementTotal: 0, diffTotal: 0, hasSettlement: false, closeStatus: "draft" },
    ])
    expect(s.checked).toBe(3)
    expect(s.missingCount).toBe(1)
    expect(s.missing[0].store).toBe("A")
    expect(s.diffCount).toBe(1)
    expect(s.diffs[0]).toMatchObject({ store: "B", diff: 200 })
  })
})

describe("summarizeStoreOrders", () => {
  it("대기 건수·금액·오래된 대기 순서", () => {
    const s = summarizeStoreOrders(
      [
        { id: 1, order_date: "2026-12-20T03:00:00Z", store_name: "Silom", total: 1000, status: "Pending" },
        { id: 2, order_date: "2026-12-15T03:00:00Z", store_name: "Asoke", total: "2500", status: "Pending" },
        { id: 3, order_date: "2026-12-18T03:00:00Z", store_name: "Silom", total: 500, status: "Approved" },
      ],
      { today: "2026-12-22", splitByStore: true }
    )
    expect(s.orderCount).toBe(3)
    expect(s.amountTotal).toBe(4000)
    expect(s.pendingCount).toBe(2)
    expect(s.pendingOldest[0]).toMatchObject({ id: 2, ageDays: 7 })
    expect(s.byStore?.[0]).toMatchObject({ store: "Asoke", amount: 2500 })
  })
})

describe("delivery", () => {
  it("플랫폼 이름 정규화와 memo 판별", () => {
    expect(normalizeDeliveryPlatformKey("Grab Food")).toBe("grab")
    expect(normalizeDeliveryPlatformKey("LINE MAN")).toBe("lineman")
    expect(deliveryPlatformFromMemo("auto grab_order:123")).toBe("grab")
    expect(deliveryPlatformFromMemo("hall")).toBe("")
  })

  it("취소율 = 취소 / (완료 + 취소)", () => {
    const s = summarizeDeliveryOps({
      sales: [
        { platform: "grab", orders: 90, total: 27000 },
        { platform: "LINE MAN", orders: 10, total: 3000 },
      ],
      cancels: [{ platform: "grab" }, { platform: "grab" }, { platform: "grab" }, { platform: "grab" }, { platform: "grab" }, { platform: "grab" }, { platform: "grab" }, { platform: "grab" }, { platform: "grab" }, { platform: "grab" }],
    })
    expect(s.completedOrders).toBe(100)
    expect(s.cancels).toBe(10)
    expect(s.cancelRatePct).toBe(9.1)
    expect(s.platforms[0]).toMatchObject({ platform: "grab", cancelRatePct: 10 })
  })
})

describe("summarizeMenuCost", () => {
  it("원가율 정렬·임계 초과·레시피 없음", () => {
    const s = summarizeMenuCost(
      [
        { menuCode: "M1", menuName: "Kimchi Fried Rice", priceHall: 100, costHall: 45 },
        { menuCode: "M2", menuName: "Bulgogi", priceHall: 200, costHall: 60 },
        { menuCode: "M3", menuName: "Water", priceHall: 20, costHall: 0 },
        { menuCode: "M4", menuName: "Old", priceHall: 100, costHall: 90, isActive: false },
        { menuCode: "M1", menuName: "Kimchi Fried Rice", optionId: 9, optionName: "Large", priceHall: 130, costHall: 60 },
      ],
      { channel: "hall", thresholdPct: 40, limit: 10, sort: "high" }
    )
    expect(s.menuCount).toBe(3)
    expect(s.menus.map((m) => m.code)).toEqual(["M1", "M2"])
    expect(s.avgCostRatioPct).toBe(37.5)
    expect(s.overThresholdCount).toBe(1)
    expect(s.noRecipe).toEqual(["Water"])
  })
})
