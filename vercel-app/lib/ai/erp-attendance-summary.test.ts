import { describe, expect, it } from "vitest"
import { summarizeAttendanceLogs, type AttendanceLogInput } from "./erp-attendance-summary"

function log(partial: Partial<AttendanceLogInput> & { name: string; log_type: string }): AttendanceLogInput {
  return {
    store_name: "CM Office",
    log_at: "2026-12-21T02:00:00.000Z",
    ...partial,
  }
}

describe("summarizeAttendanceLogs", () => {
  it("counts unique clock-ins, not raw log rows", () => {
    const names = [
      "Aphichai Koedtnawee",
      "Jutharat Chuawiset",
      "Kittipat Pinto",
      "Krithiya Samrankai",
      "Onkanya Chayangsu",
      "Phornithita Khiawnet",
      "Prawat Thosanguan",
      "Tuddaw Tubburee",
    ]
    const rows: AttendanceLogInput[] = []
    names.forEach((name, i) => {
      rows.push(log({ id: i * 3 + 1, name, log_type: "출근", log_at: "2026-12-21T02:00:00.000Z" }))
      rows.push(log({ id: i * 3 + 2, name, log_type: "휴식시작", log_at: "2026-12-21T05:00:00.000Z" }))
      rows.push(log({ id: i * 3 + 3, name, log_type: "퇴근", log_at: "2026-12-21T11:00:00.000Z" }))
    })
    // 8 people * 3 logs = 24, drop 2 break logs to match the reported 22-log case shape
    rows.splice(1, 1)
    rows.splice(3, 1)

    const summary = summarizeAttendanceLogs(rows, { singleDay: true, splitByStore: false })
    expect(summary.clockedInCount).toBe(8)
    expect(summary.logCount).toBe(22)
    expect(summary.clockedInNames).toHaveLength(8)
    expect(summary.employees).toHaveLength(8)
  })

  it("splits all-store totals by store_name", () => {
    const rows: AttendanceLogInput[] = [
      log({ name: "A", store_name: "CM Office", log_type: "출근" }),
      log({ name: "A", store_name: "CM Office", log_type: "퇴근" }),
      log({ name: "B", store_name: "CM Silom", log_type: "출근" }),
      log({ name: "C", store_name: "CM Silom", log_type: "출근" }),
    ]
    const summary = summarizeAttendanceLogs(rows, { singleDay: true, splitByStore: true })
    expect(summary.clockedInCount).toBe(3)
    expect(summary.byStore).toEqual([
      { store: "CM Office", clockedInCount: 1, logCount: 2 },
      { store: "CM Silom", clockedInCount: 2, logCount: 2 },
    ])
  })
})
