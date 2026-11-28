import { describe, expect, it } from "vitest"
import {
  computeDailyPlanPersonScore,
  countsAsNotDone,
  dutyAllowAmount,
  dutyScorePassesDiligenceGate,
  gradeFromScore,
  type DailyPlanScorePlanInput,
} from "./daily-plan-score"

function plan(p: Partial<DailyPlanScorePlanInput> & { planDate: string }): DailyPlanScorePlanInput {
  return {
    planStatus: "in_progress",
    items: [],
    ...p,
  }
}

describe("gradeFromScore / dutyAllowAmount", () => {
  it("maps score bands to S/A/B/C/F", () => {
    expect(gradeFromScore(90)).toBe("S")
    expect(gradeFromScore(89)).toBe("A")
    expect(gradeFromScore(80)).toBe("A")
    expect(gradeFromScore(70)).toBe("B")
    expect(gradeFromScore(60)).toBe("C")
    expect(gradeFromScore(59)).toBe("F")
  })

  it("scales base by grade multipliers", () => {
    expect(dutyAllowAmount(500, "S")).toBe(500)
    expect(dutyAllowAmount(500, "A")).toBe(400)
    expect(dutyAllowAmount(500, "B")).toBe(250)
    expect(dutyAllowAmount(500, "C")).toBe(0)
    expect(dutyAllowAmount(500, "F")).toBe(0)
  })
})

describe("countsAsNotDone", () => {
  it("counts skipped always", () => {
    expect(
      countsAsNotDone({
        planDate: "2026-11-28",
        planStatus: "in_progress",
        todayYmd: "2026-11-28",
        status: "skipped",
      })
    ).toBe(true)
  })

  it("does not count today's open unfinished as not-done", () => {
    expect(
      countsAsNotDone({
        planDate: "2026-11-28",
        planStatus: "in_progress",
        todayYmd: "2026-11-28",
        status: "todo",
      })
    ).toBe(false)
    expect(
      countsAsNotDone({
        planDate: "2026-11-28",
        planStatus: "in_progress",
        todayYmd: "2026-11-28",
        status: "doing",
      })
    ).toBe(false)
  })

  it("counts past or closed unfinished", () => {
    expect(
      countsAsNotDone({
        planDate: "2026-11-27",
        planStatus: "closed",
        todayYmd: "2026-11-28",
        status: "todo",
      })
    ).toBe(true)
    expect(
      countsAsNotDone({
        planDate: "2026-11-28",
        planStatus: "closed",
        todayYmd: "2026-11-28",
        status: "doing",
      })
    ).toBe(true)
  })
})

describe("computeDailyPlanPersonScore", () => {
  it("returns empty score when no plans", () => {
    const s = computeDailyPlanPersonScore({ plans: [], todayYmd: "2026-11-28" })
    expect(s.eligible).toBe(0)
    expect(s.score).toBe(0)
    expect(s.grade).toBe("F")
  })

  it("gives high score for all done, no late", () => {
    const s = computeDailyPlanPersonScore({
      todayYmd: "2026-11-28",
      plans: [
        plan({
          planDate: "2026-11-27",
          planStatus: "closed",
          items: [
            { id: 1, source: "routine", status: "done", timeSlot: "09:00", estMinutes: 30 },
            { id: 2, source: "routine", status: "done", timeSlot: "10:00", estMinutes: 30 },
            { id: 3, source: "visit", status: "done", timeSlot: "11:00", estMinutes: 60 },
          ],
        }),
      ],
    })
    expect(s.eligible).toBe(2)
    expect(s.done).toBe(2)
    expect(s.notDone).toBe(0)
    expect(s.late).toBe(0)
    expect(s.score).toBe(100)
    expect(s.grade).toBe("S")
  })

  it("excludes today's open items from not-done penalty but keeps them in eligible", () => {
    const s = computeDailyPlanPersonScore({
      todayYmd: "2026-11-28",
      nowHm: "08:00",
      plans: [
        plan({
          planDate: "2026-11-28",
          planStatus: "in_progress",
          shiftIn: "09:00",
          items: [
            { id: 1, source: "routine", status: "done", timeSlot: "09:00", estMinutes: 30 },
            { id: 2, source: "routine", status: "todo", timeSlot: "14:00", estMinutes: 30 },
          ],
        }),
      ],
    })
    expect(s.eligible).toBe(2)
    expect(s.done).toBe(1)
    expect(s.notDone).toBe(0)
    expect(s.breakdown.notDonePenalty).toBe(0)
    // 35 completion + 30 quality (no late/not-done yet)
    expect(s.score).toBe(65)
    expect(s.grade).toBe("C")
  })

  it("applies late and not-done penalties on past unfinished", () => {
    const s = computeDailyPlanPersonScore({
      todayYmd: "2026-11-28",
      plans: [
        plan({
          planDate: "2026-11-27",
          planStatus: "closed",
          items: [
            { id: 1, source: "routine", status: "done", timeSlot: "09:00", estMinutes: 15 },
            { id: 2, source: "routine", status: "todo", timeSlot: "10:00", estMinutes: 15 },
            { id: 3, source: "routine", status: "skipped", timeSlot: "11:00", estMinutes: 15 },
            { id: 4, source: "routine", status: "doing", timeSlot: "12:00", estMinutes: 15 },
          ],
        }),
      ],
    })
    expect(s.eligible).toBe(4)
    expect(s.done).toBe(1)
    expect(s.notDone).toBe(3)
    expect(s.late).toBe(2)
    expect(s.score).toBeLessThan(70)
    expect(s.breakdown.latePenalty).toBe(2)
  })

  it("keeps suspicious at 0 unless provided", () => {
    const base = computeDailyPlanPersonScore({
      todayYmd: "2026-11-28",
      plans: [
        plan({
          planDate: "2026-11-27",
          planStatus: "closed",
          items: [{ id: 1, source: "routine", status: "done", estMinutes: 10 }],
        }),
      ],
    })
    expect(base.suspicious).toBe(0)
    expect(base.breakdown.suspiciousPenalty).toBe(0)
    const withSus = computeDailyPlanPersonScore({
      todayYmd: "2026-11-28",
      suspiciousCount: 2,
      plans: [
        plan({
          planDate: "2026-11-27",
          planStatus: "closed",
          items: [{ id: 1, source: "routine", status: "done", estMinutes: 10 }],
        }),
      ],
    })
    expect(withSus.breakdown.suspiciousPenalty).toBe(6)
  })
})

describe("dutyScorePassesDiligenceGate", () => {
  it("passes when gate off or no plans", () => {
    expect(dutyScorePassesDiligenceGate(true, "F", "B", false)).toBe(true)
    expect(dutyScorePassesDiligenceGate(false, null, "B", true)).toBe(true)
  })

  it("blocks when grade below min", () => {
    expect(dutyScorePassesDiligenceGate(true, "C", "B", true)).toBe(false)
    expect(dutyScorePassesDiligenceGate(true, "B", "B", true)).toBe(true)
    expect(dutyScorePassesDiligenceGate(true, "A", "B", true)).toBe(true)
  })
})
