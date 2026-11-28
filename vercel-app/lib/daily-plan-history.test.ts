import { describe, expect, it } from "vitest"
import { addBangkokCalendarDays } from "@/lib/bangkok-time"
import {
  DAILY_PLAN_HISTORY_MAX_DAYS,
  DAILY_PLAN_OUTSIDE_SHIFT_GRACE_MINUTES,
  bulkFlaggedIds,
  buildDailyPlanHistory,
  clampHistoryRange,
  completionDurationMinutes,
  heatStatus,
  longestMissStreak,
  pairAttendanceSessions,
  shiftWindowMs,
  suspiciousSummaryForPlan,
  type HistoryItemInput,
  type HistoryPlanInput,
} from "@/lib/daily-plan-history"

const TODAY = "2026-11-28"
const NOW = Date.parse(`${TODAY}T12:00:00+07:00`)

function item(p: Partial<HistoryItemInput> & Pick<HistoryItemInput, "id">): HistoryItemInput {
  return {
    source: "routine",
    status: "todo",
    title: `task ${p.id}`,
    estMinutes: 30,
    actualMinutes: null,
    startedAt: null,
    finishedAt: null,
    timeSlot: "09:00",
    sortOrder: p.id,
    delegatedToEmployeeId: null,
    storeName: "CM MBK",
    ...p,
  }
}

function plan(p: Partial<HistoryPlanInput> & Pick<HistoryPlanInput, "id" | "planDate" | "items">): HistoryPlanInput {
  return {
    employeeId: 7,
    employeeName: "Anan",
    employeeStore: "CM MBK",
    roleScope: "staff",
    position: "kitchen",
    storeName: "CM MBK",
    routeStores: [],
    shiftIn: "09:00",
    shiftOut: "18:00",
    status: "in_progress",
    travelMinutes: 0,
    ...p,
  }
}

function build(plans: HistoryPlanInput[], extra: { sessions?: ReturnType<typeof pairAttendanceSessions>; detail?: number } = {}) {
  return buildDailyPlanHistory({
    plans,
    sessions: extra.sessions || [],
    today: TODAY,
    nowMs: NOW,
    rangeStart: "2026-11-01",
    rangeEnd: TODAY,
    detailEmployeeId: extra.detail,
  })
}

describe("daily plan history flags", () => {
  it("TOO_FAST is under 20% of expected, not equal", () => {
    const fast = item({
      id: 1,
      status: "done",
      estMinutes: 30,
      startedAt: `${TODAY}T09:00:00+07:00`,
      finishedAt: `${TODAY}T09:05:00+07:00`,
      actualMinutes: 5,
    })
    const edge = item({
      id: 2,
      status: "done",
      estMinutes: 30,
      startedAt: `${TODAY}T09:00:00+07:00`,
      finishedAt: `${TODAY}T09:06:00+07:00`,
      actualMinutes: 6,
    })
    const zeroEst = item({
      id: 3,
      status: "done",
      estMinutes: 0,
      startedAt: `${TODAY}T09:00:00+07:00`,
      finishedAt: `${TODAY}T09:01:00+07:00`,
      actualMinutes: 1,
    })
    const res = build([plan({ id: 1, planDate: TODAY, items: [fast, edge, zeroEst] })], { detail: 7 })
    const flags = new Map((res.detail?.tasks || []).map((t) => [t.id, t.flags]))
    expect(flags.get(1)).toContain("TOO_FAST")
    expect(flags.get(2) || []).not.toContain("TOO_FAST")
    expect(flags.get(3) || []).not.toContain("TOO_FAST")
    expect(completionDurationMinutes(fast)).toBe(5)
  })

  it("LEFT_OPEN is over 3x expected, not equal", () => {
    const over = item({
      id: 1,
      status: "awaiting_verify",
      estMinutes: 10,
      startedAt: `${TODAY}T09:00:00+07:00`,
      finishedAt: `${TODAY}T09:31:00+07:00`,
      actualMinutes: 31,
    })
    const edge = item({
      id: 2,
      status: "done",
      estMinutes: 10,
      startedAt: `${TODAY}T10:00:00+07:00`,
      finishedAt: `${TODAY}T10:30:00+07:00`,
      actualMinutes: 30,
    })
    const res = build([plan({ id: 1, planDate: TODAY, items: [over, edge] })], { detail: 7 })
    const flags = new Map((res.detail?.tasks || []).map((t) => [t.id, t.flags]))
    expect(flags.get(1)).toContain("LEFT_OPEN")
    expect(flags.get(2) || []).not.toContain("LEFT_OPEN")
  })

  it("uses timestamps over stored actual minutes", () => {
    const row = item({
      id: 1,
      status: "done",
      estMinutes: 30,
      actualMinutes: 30,
      startedAt: `${TODAY}T09:00:00+07:00`,
      finishedAt: `${TODAY}T09:01:00+07:00`,
    })
    const res = suspiciousSummaryForPlan(plan({ id: 1, planDate: TODAY, items: [row] }), [], TODAY, NOW)
    expect(res.flags).toContain("TOO_FAST")
  })

  it("BULK flags 3+ completions inside 60 seconds, per employee", () => {
    const at = (sec: number) => Date.parse(`${TODAY}T11:00:00+07:00`) + sec * 1000
    const stamp = (id: number, employeeId: number, sec: number) => ({ id, employeeId, finishedMs: at(sec) })
    const clustered = bulkFlaggedIds([stamp(1, 7, 0), stamp(2, 7, 30), stamp(3, 7, 60)])
    expect([...clustered].sort()).toEqual([1, 2, 3])
    const over = bulkFlaggedIds([stamp(1, 7, 0), stamp(2, 7, 30), stamp(3, 7, 61)])
    expect(over.size).toBe(0)
    const pair = bulkFlaggedIds([stamp(1, 7, 0), stamp(2, 7, 10)])
    expect(pair.size).toBe(0)
    const split = bulkFlaggedIds([stamp(1, 7, 0), stamp(2, 8, 0), stamp(3, 9, 0)])
    expect(split.size).toBe(0)
    const chain = bulkFlaggedIds([stamp(1, 7, 0), stamp(2, 7, 30), stamp(3, 7, 60), stamp(4, 7, 90)])
    expect([...chain].sort()).toEqual([1, 2, 3, 4])

    const done = (id: number, sec: number) =>
      item({
        id,
        status: "done",
        estMinutes: 20,
        startedAt: new Date(at(sec) - 10 * 60000).toISOString(),
        finishedAt: new Date(at(sec)).toISOString(),
        actualMinutes: 10,
        timeSlot: "11:00",
      })
    const res = build([
      plan({
        id: 1,
        planDate: TODAY,
        items: [done(1, 0), done(2, 20), done(3, 40)],
      }),
    ])
    expect(res.employees[0].flagCounts.BULK).toBe(3)
    expect(res.employees[0].suspicious).toBe(3)
  })

  it("OUTSIDE_SHIFT uses attendance when that day's clock-in exists, else the shift", () => {
    const doneAt = (hm: string) =>
      item({
        id: 1,
        status: "done",
        estMinutes: 20,
        timeSlot: "09:00",
        startedAt: `${TODAY}T09:00:00+07:00`,
        finishedAt: `${TODAY}T${hm}:00+07:00`,
        actualMinutes: 20,
      })
    const shiftOnly = suspiciousSummaryForPlan(
      plan({ id: 1, planDate: TODAY, items: [doneAt("08:00")] }),
      [],
      TODAY,
      NOW
    )
    expect(shiftOnly.flags).toContain("OUTSIDE_SHIFT")

    const insideShift = suspiciousSummaryForPlan(
      plan({ id: 1, planDate: TODAY, items: [doneAt("10:00")] }),
      [],
      TODAY,
      NOW
    )
    expect(insideShift.flags).not.toContain("OUTSIDE_SHIFT")

    const sessions = pairAttendanceSessions([
      { employeeId: 7, atMs: Date.parse(`${TODAY}T10:00:00+07:00`), kind: "in" },
      { employeeId: 7, atMs: Date.parse(`${TODAY}T19:00:00+07:00`), kind: "out" },
    ])
    const beforeClockIn = suspiciousSummaryForPlan(
      plan({ id: 1, planDate: TODAY, items: [doneAt("09:30")] }),
      sessions,
      TODAY,
      NOW
    )
    expect(beforeClockIn.flags).toContain("OUTSIDE_SHIFT")
    const duringAttendance = suspiciousSummaryForPlan(
      plan({ id: 1, planDate: TODAY, items: [doneAt("18:30")] }),
      sessions,
      TODAY,
      NOW
    )
    expect(duringAttendance.flags).not.toContain("OUTSIDE_SHIFT")

    const noWindow = build([
      plan({
        id: 1,
        planDate: TODAY,
        shiftIn: "",
        shiftOut: "",
        items: [doneAt("10:00")],
      }),
    ])
    expect(noWindow.employees[0].suspicious).toBe(0)
    expect(noWindow.skippedNoWindow).toBe(1)
  })

  it("shift grace and overnight window, and an unclosed clock-in", () => {
    const grace = DAILY_PLAN_OUTSIDE_SHIFT_GRACE_MINUTES
    const win = shiftWindowMs(TODAY, "22:00", "08:00")
    expect(win).not.toBeNull()
    const morning = Date.parse(`2026-11-29T07:00:00+07:00`)
    expect(morning).toBeGreaterThan(win!.startMs)
    expect(morning).toBeLessThan(win!.endMs)

    const overnight = item({
      id: 1,
      status: "done",
      estMinutes: 15,
      timeSlot: "22:00",
      startedAt: `${TODAY}T22:00:00+07:00`,
      finishedAt: "2026-11-29T07:00:00+07:00",
      actualMinutes: 15,
    })
    const night = suspiciousSummaryForPlan(
      plan({ id: 1, planDate: TODAY, shiftIn: "22:00", shiftOut: "08:00", items: [overnight] }),
      [],
      TODAY,
      NOW
    )
    expect(night.flags).not.toContain("OUTSIDE_SHIFT")

    const early = new Date(Date.parse(`${TODAY}T09:00:00+07:00`) - (grace + 1) * 60000)
    const hh = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Bangkok",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(early)
    const tooEarly = item({
      id: 1,
      status: "done",
      estMinutes: 20,
      startedAt: early.toISOString(),
      finishedAt: early.toISOString(),
      actualMinutes: 20,
      timeSlot: "09:00",
    })
    expect(hh).not.toBe("")
    const flagged = suspiciousSummaryForPlan(plan({ id: 1, planDate: TODAY, items: [tooEarly] }), [], TODAY, NOW)
    expect(flagged.flags).toContain("OUTSIDE_SHIFT")

    const open = pairAttendanceSessions([{ employeeId: 7, atMs: Date.parse(`${TODAY}T09:00:00+07:00`), kind: "in" }])
    expect(open).toHaveLength(1)
    expect(open[0].openEnded).toBe(true)
    const mid = item({
      id: 1,
      status: "done",
      estMinutes: 20,
      startedAt: `${TODAY}T12:00:00+07:00`,
      finishedAt: `${TODAY}T12:20:00+07:00`,
      actualMinutes: 20,
    })
    expect(suspiciousSummaryForPlan(plan({ id: 1, planDate: TODAY, items: [mid] }), open, TODAY, NOW).flags).not.toContain(
      "OUTSIDE_SHIFT"
    )
    const nextAfternoon = item({
      id: 2,
      status: "done",
      estMinutes: 20,
      startedAt: "2026-11-29T05:00:00+07:00",
      finishedAt: "2026-11-29T05:20:00+07:00",
      actualMinutes: 20,
    })
    expect(
      suspiciousSummaryForPlan(plan({ id: 1, planDate: TODAY, items: [nextAfternoon] }), open, TODAY, NOW).flags
    ).toContain("OUTSIDE_SHIFT")
  })
})

describe("daily plan history aggregation", () => {
  it("missed, late, streak, heatmap, and below-average", () => {
    const y1 = "2026-11-25"
    const y2 = "2026-11-26"
    const y3 = "2026-11-27"
    const low = plan({
      id: 1,
      employeeId: 1,
      employeeName: "Bo",
      planDate: y1,
      items: [item({ id: 11, status: "todo", timeSlot: "09:00" })],
    })
    const low2 = plan({
      id: 2,
      employeeId: 1,
      employeeName: "Bo",
      planDate: y2,
      items: [item({ id: 12, status: "todo", timeSlot: "09:00" })],
    })
    const lowGap = plan({
      id: 3,
      employeeId: 1,
      employeeName: "Bo",
      planDate: TODAY,
      items: [item({ id: 13, status: "skipped", timeSlot: "09:00" })],
    })
    const high = plan({
      id: 4,
      employeeId: 2,
      employeeName: "Cha",
      planDate: y3,
      items: [
        item({
          id: 21,
          status: "done",
          startedAt: `${y3}T09:00:00+07:00`,
          finishedAt: `${y3}T09:20:00+07:00`,
          actualMinutes: 20,
        }),
      ],
    })
    const res = build([low, low2, lowGap, high], { detail: 1 })
    const bo = res.employees.find((e) => e.employeeId === 1)!
    const cha = res.employees.find((e) => e.employeeId === 2)!
    expect(bo.assigned).toBe(3)
    expect(bo.completed).toBe(0)
    expect(bo.missed).toBe(3)
    expect(bo.late).toBe(2)
    expect(bo.missStreak).toBe(2)
    expect(bo.daysWorked).toBe(3)
    expect(cha.completionRate).toBe(100)
    expect(cha.missed).toBe(0)
    expect(res.storeAvgRate).toBe(Math.round((1 / 4) * 100))
    expect(bo.belowAverage).toBe(true)
    expect(cha.belowAverage).toBe(false)
    const days = new Map((res.detail?.days || []).map((d) => [d.date, d.status]))
    expect(days.get(y1)).toBe("red")
    expect(days.get(y2)).toBe("red")
    expect(days.get("2026-11-24")).toBe("grey")
    expect(days.get(TODAY)).toBe("red")
    expect(res.summary.assigned).toBe(4)
    expect(res.summary.completed).toBe(1)
    expect(heatStatus({ assigned: 2, completed: 2, late: 1, missed: 0 })).toBe("yellow")
    expect(heatStatus({ assigned: 2, completed: 2, late: 0, missed: 0 })).toBe("green")
    expect(heatStatus({ assigned: 0, completed: 0, late: 0, missed: 0 })).toBe("grey")
  })

  it("does not count today's open task as missed, and ignores visits, cancels, and delegated originals", () => {
    const res = build(
      [
        plan({
          id: 1,
          planDate: TODAY,
          items: [
            item({ id: 2, status: "doing", timeSlot: "09:00", estMinutes: 0, startedAt: `${TODAY}T09:05:00+07:00` }),
            item({ id: 3, source: "visit", status: "done", title: "visit", estMinutes: 0 }),
            item({ id: 4, status: "cancelled" }),
            item({
              id: 5,
              status: "awaiting_verify",
              estMinutes: 0,
              delegatedToEmployeeId: 9,
              startedAt: `${TODAY}T09:00:00+07:00`,
              finishedAt: `${TODAY}T09:10:00+07:00`,
              actualMinutes: 10,
            }),
            item({
              id: 6,
              status: "done",
              startedAt: `${TODAY}T09:40:00+07:00`,
              finishedAt: `${TODAY}T10:00:00+07:00`,
              actualMinutes: 20,
            }),
            item({ id: 9, status: "todo", timeSlot: "18:00", estMinutes: 0, sortOrder: 90 }),
          ],
        }),
      ],
      { detail: 7 }
    )
    const emp = res.employees[0]
    expect(emp.assigned).toBe(3)
    expect(emp.completed).toBe(1)
    expect(emp.missed).toBe(0)
    expect(emp.late).toBe(1)
    expect(res.detail?.tasks.some((t) => t.id === 3)).toBe(true)
    expect(res.detail?.tasks.some((t) => t.id === 4)).toBe(false)
  })

  it("counts a past unfinished task as missed and late, and a closed today plan as missed", () => {
    const yesterday = addBangkokCalendarDays(TODAY, -1)
    const res = build([
      plan({
        id: 1,
        planDate: yesterday,
        items: [item({ id: 1, status: "doing", startedAt: `${yesterday}T09:00:00+07:00` })],
      }),
      plan({
        id: 2,
        planDate: TODAY,
        status: "closed",
        items: [item({ id: 2, status: "todo", timeSlot: "18:00" })],
      }),
    ])
    expect(res.employees[0].missed).toBe(2)
    expect(res.employees[0].late).toBe(1)
  })

  it("clamps the range to 92 days and to today", () => {
    const end = TODAY
    const start = addBangkokCalendarDays(end, -100)
    const capped = clampHistoryRange(start, end, TODAY)
    expect(capped.capped).toBe(true)
    expect(capped.end).toBe(TODAY)
    expect(capped.start).toBe(addBangkokCalendarDays(end, -(DAILY_PLAN_HISTORY_MAX_DAYS - 1)))
    const future = clampHistoryRange("2026-12-01", "2026-12-20", TODAY)
    expect(future.end).toBe(TODAY)
    expect(future.start).toBe(TODAY)
    const month = clampHistoryRange("", "", TODAY)
    expect(month.start).toBe("2026-11-01")
    expect(month.end).toBe(TODAY)
    expect(month.capped).toBe(false)
  })

  it("breaks a miss streak on a gap day and across a month boundary keeps consecutive days", () => {
    expect(longestMissStreak(["2026-11-01", "2026-11-02", "2026-11-04"])).toBe(2)
    expect(longestMissStreak(["2026-11-30", "2026-12-01", "2026-12-02"])).toBe(3)
    expect(longestMissStreak([])).toBe(0)
  })

  it("pairs clock-in and clock-out and ignores a second clock-in", () => {
    const sessions = pairAttendanceSessions([
      { employeeId: 7, atMs: Date.parse(`${TODAY}T09:00:00+07:00`), kind: "in" },
      { employeeId: 7, atMs: Date.parse(`${TODAY}T09:05:00+07:00`), kind: "in" },
      { employeeId: 7, atMs: Date.parse(`${TODAY}T18:00:00+07:00`), kind: "out" },
      { employeeId: 8, atMs: Date.parse(`${TODAY}T10:00:00+07:00`), kind: "in" },
      { employeeId: 8, atMs: Date.parse(`${TODAY}T14:00:00+07:00`), kind: "out" },
    ])
    const mine = sessions.filter((s) => s.employeeId === 7)
    expect(mine).toHaveLength(1)
    expect(mine[0].startMs).toBe(Date.parse(`${TODAY}T09:00:00+07:00`))
    expect(mine[0].endMs).toBe(Date.parse(`${TODAY}T18:00:00+07:00`))
    expect(sessions.filter((s) => s.employeeId === 8)).toHaveLength(1)
  })
})
