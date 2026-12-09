import { describe, expect, it } from "vitest"
import {
  filterOptionSelectionGroupsForAudience,
  filterPosOptionsForVisibleGroups,
  inferOptionSelectionGroupsFromOptions,
  isGroupVisibleForStepAudience,
  isPosOptionalAddonSelectionGroupKey,
  normalizeOptionGroupsForMenu,
  parseOptionSelectionConfigFromDb,
  resolvePosOptionGroupRequired,
  syncOptionSelectionConfigToGroupKeys,
} from "@/lib/pos-option-selection-groups"

describe("pos-option-selection-groups audience", () => {
  it("parses audience from db json", () => {
    const rows = parseOptionSelectionConfigFromDb([
      { key: "sidedish", label: "Side", audience: "delivery", required: true, minSelect: 1, maxSelect: 1 },
    ])
    expect(rows[0]?.audience).toBe("delivery")
  })

  it("filters groups and options for hall vs delivery", () => {
    const config = new Map([
      ["part", { audience: "all" as const }],
      ["sidedish", { audience: "delivery" as const }],
    ])
    const hallGroups = filterOptionSelectionGroupsForAudience(["part", "sidedish"], config, "hall")
    expect(hallGroups).toEqual(["part"])

    const visible = new Set(hallGroups)
    const options = filterPosOptionsForVisibleGroups(
      [
        { optionStepValues: { part: "Wing" } },
        { optionStepValues: { sidedish: "Kimchi" } },
        { optionStepValues: { part: "Wing", sidedish: "Kimchi" } },
      ],
      visible
    )
    expect(options).toHaveLength(1)
    expect(options[0]?.optionStepValues?.part).toBe("Wing")
  })

  it("filters by audience even when config key casing differs", () => {
    const config = new Map([
      ["SideDish", { audience: "delivery" as const }],
    ])
    const hallGroups = filterOptionSelectionGroupsForAudience(["sidedish"], config, "hall")
    const deliveryGroups = filterOptionSelectionGroupsForAudience(["sidedish"], config, "delivery")
    expect(hallGroups).toEqual([])
    expect(deliveryGroups).toEqual(["sidedish"])
  })

  it("isGroupVisibleForStepAudience treats missing as all", () => {
    expect(isGroupVisibleForStepAudience(undefined, "hall")).toBe(true)
    expect(isGroupVisibleForStepAudience("delivery", "hall")).toBe(false)
  })

  it("BBQ menu codes keep sidedish without auto-injecting part", () => {
    expect(normalizeOptionGroupsForMenu(["sidedish", "part"], "C021")).toEqual(["sidedish"])
  })

  it("infers groups from option_step_values when menu groups missing", () => {
    const groups = inferOptionSelectionGroupsFromOptions(
      [
        { optionStepValues: { part: "Boneless" } },
        { optionStepValues: { sidedish: "Kimchi" } },
      ],
      "C020"
    )
    expect(groups).toEqual(["sidedish"])
  })

  it("treats add/soup as optional by default so QR can skip Small Kimchi Soup", () => {
    expect(isPosOptionalAddonSelectionGroupKey("add")).toBe(true)
    expect(isPosOptionalAddonSelectionGroupKey("soup")).toBe(true)
    expect(isPosOptionalAddonSelectionGroupKey("part")).toBe(false)
    expect(resolvePosOptionGroupRequired("add", undefined)).toBe(false)
    expect(resolvePosOptionGroupRequired("add", { required: true })).toBe(true)
    expect(resolvePosOptionGroupRequired("part", undefined)).toBe(true)

    const synced = syncOptionSelectionConfigToGroupKeys(["set_main", "add"], [
      { key: "set_main", label: "set_main", required: true },
    ])
    expect(synced.find((r) => r.key === "add")?.required).toBe(false)
    expect(synced.find((r) => r.key === "set_main")?.required).toBe(true)
  })
})
