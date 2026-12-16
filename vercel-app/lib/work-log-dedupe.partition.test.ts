import { describe, expect, it } from "vitest"
import {
  finishedWorkLogContinuesPrevious,
  partitionWorkLogRowsForDate,
} from "./work-log-dedupe"

describe("partitionWorkLogRowsForDate", () => {
  it("puts same-day 100% / Finish into finish", () => {
    const out = partitionWorkLogRowsForDate(
      [
        {
          id: "a",
          log_date: "2026-12-15",
          content: "task A",
          progress: 100,
          status: "Continue",
        },
        {
          id: "b",
          log_date: "2026-12-15",
          content: "task B",
          progress: 40,
          status: "Continue",
        },
      ],
      "2026-12-15"
    )
    expect(out.finish.map((x) => x.id)).toEqual(["a"])
    expect(out.continueItems.map((x) => x.id)).toEqual(["b"])
  })

  it("does not re-pull past Continue when same content already finished today", () => {
    const out = partitionWorkLogRowsForDate(
      [
        {
          id: "today-done",
          log_date: "2026-12-15",
          content: "permit docs",
          progress: 100,
          status: "Finish",
        },
        {
          id: "past-cont",
          log_date: "2026-12-14",
          content: "permit docs",
          progress: 56,
          status: "Continue",
        },
      ],
      "2026-12-15"
    )
    expect(out.finish.map((x) => x.id)).toEqual(["today-done"])
    expect(out.continueItems).toEqual([])
  })

  it("does not re-pull past Continue when same content is already in today continue", () => {
    const out = partitionWorkLogRowsForDate(
      [
        {
          id: "today-cont",
          log_date: "2026-12-15",
          content: "check invoices",
          progress: 70,
          status: "Continue",
          manager_comment: "⚡ 이월됨 (2026-12-14 부터)",
        },
        {
          id: "past-cont",
          log_date: "2026-12-14",
          content: "check invoices",
          progress: 70,
          status: "Continue",
        },
      ],
      "2026-12-15"
    )
    expect(out.continueItems.map((x) => x.id)).toEqual(["today-cont"])
  })

  it("skips past Continue that already reached 100%", () => {
    const out = partitionWorkLogRowsForDate(
      [
        {
          id: "past-done",
          log_date: "2026-12-14",
          content: "router temp",
          progress: 100,
          status: "Continue",
        },
      ],
      "2026-12-15"
    )
    expect(out.continueItems).toEqual([])
    expect(out.finish).toEqual([])
  })

  it("drops same-day Continue when Finish with same content exists", () => {
    const out = partitionWorkLogRowsForDate(
      [
        {
          id: "fin",
          log_date: "2026-12-15",
          content: "dup task",
          progress: 100,
          status: "Finish",
        },
        {
          id: "cont",
          log_date: "2026-12-15",
          content: "dup task",
          progress: 80,
          status: "Continue",
        },
      ],
      "2026-12-15"
    )
    expect(out.finish.map((x) => x.id)).toEqual(["fin"])
    expect(out.continueItems).toEqual([])
  })

  it("hides a carried task when today finish continues that text", () => {
    const out = partitionWorkLogRowsForDate(
      [
        {
          id: "today-done",
          log_date: "2026-12-16",
          content: "เรียนรู้ระบบ ERP ให้ดีๆแพ",
          progress: 100,
          status: "Finish",
        },
        {
          id: "past-cont",
          log_date: "2026-12-10",
          content: "เรียนรู้ระบบ ERP",
          progress: 61,
          status: "Continue",
        },
      ],
      "2026-12-16"
    )
    expect(out.finish.map((x) => x.id)).toEqual(["today-done"])
    expect(out.continueItems).toEqual([])
  })

  it("hides same-day carry when the finished text continues it", () => {
    const out = partitionWorkLogRowsForDate(
      [
        {
          id: "fin",
          log_date: "2026-12-16",
          content: "เรียนรู้ระบบ ERP ให้ดีๆแพ",
          progress: 100,
          status: "Finish",
        },
        {
          id: "cont",
          log_date: "2026-12-16",
          content: "เรียนรู้ระบบ ERP",
          progress: 61,
          status: "Continue",
        },
      ],
      "2026-12-16"
    )
    expect(out.finish.map((x) => x.id)).toEqual(["fin"])
    expect(out.continueItems).toEqual([])
  })

  it("keeps the longer finish when both the short and continued text are done the same day", () => {
    const out = partitionWorkLogRowsForDate(
      [
        {
          id: "short",
          log_date: "2026-12-16",
          content: "เรียนรู้ระบบ ERP",
          progress: 100,
          status: "Finish",
        },
        {
          id: "long",
          log_date: "2026-12-16",
          content: "เรียนรู้ระบบ ERP ให้ดีๆแพ",
          progress: 100,
          status: "Finish",
        },
      ],
      "2026-12-16"
    )
    expect(out.finish.map((x) => x.id)).toEqual(["long"])
  })

  it("still shows the carry on a day before the continued finish", () => {
    const out = partitionWorkLogRowsForDate(
      [
        {
          id: "later-done",
          log_date: "2026-12-16",
          content: "เรียนรู้ระบบ ERP ให้ดีๆแพ",
          progress: 100,
          status: "Finish",
        },
        {
          id: "past-cont",
          log_date: "2026-12-10",
          content: "เรียนรู้ระบบ ERP",
          progress: 61,
          status: "Continue",
        },
      ],
      "2026-12-10"
    )
    expect(out.continueItems.map((x) => x.id)).toEqual(["past-cont"])
    expect(out.finish).toEqual([])
  })

  it("does not treat a glued longer word as the same task", () => {
    expect(finishedWorkLogContinuesPrevious("check stock", "check stockroom daily")).toBe(false)
    const out = partitionWorkLogRowsForDate(
      [
        {
          id: "fin",
          log_date: "2026-12-16",
          content: "check stockroom daily",
          progress: 100,
          status: "Finish",
        },
        {
          id: "cont",
          log_date: "2026-12-10",
          content: "check stock",
          progress: 40,
          status: "Continue",
        },
      ],
      "2026-12-16"
    )
    expect(out.continueItems.map((x) => x.id)).toEqual(["cont"])
  })
})
