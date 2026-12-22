import { describe, expect, it } from "vitest"
import { summarizeScheduleVsAttendance } from "@/lib/ai/erp-schedule-attendance"

/** 방콕 HH:MM → UTC ISO (방콕 = UTC+7) */
function bkk(ymd: string, hm: string): string {
  const [h, m] = hm.split(":").map(Number)
  const d = new Date(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10)), h - 7, m))
  return d.toISOString()
}

describe("summarizeScheduleVsAttendance", () => {
  const day = "2026-12-21"
  const schedules = [
    { schedule_date: day, store_name: "Silom", name: "A", employee_id: 1, plan_in: "09:00" },
    { schedule_date: day, store_name: "Silom", name: "B", employee_id: 2, plan_in: "09:00" },
    { schedule_date: day, store_name: "Silom", name: "C", employee_id: 3, plan_in: "10:00" },
    { schedule_date: day, store_name: "Asoke", name: "D", employee_id: 4, plan_in: "11:00" },
  ]

  it("근무표 대비 출근·지각·결근·휴가·근무표 없는 출근을 나눈다", () => {
    const s = summarizeScheduleVsAttendance({
      schedules,
      logs: [
        { name: "A", store_name: "Silom", employee_id: 1, log_type: "출근", log_at: bkk(day, "08:55") },
        { name: "A", store_name: "Silom", employee_id: 1, log_type: "퇴근", log_at: bkk(day, "18:00") },
        { name: "B", store_name: "Silom", employee_id: 2, log_type: "출근", log_at: bkk(day, "09:20") },
        { name: "E", store_name: "Asoke", employee_id: 5, log_type: "출근", log_at: bkk(day, "10:00") },
      ],
      leaves: [{ name: "D", employee_id: 4, leave_date: day, status: "승인" }],
      now: { ymd: "2026-12-22", hm: "08:00" },
    })
    expect(s.scheduledCount).toBe(4)
    expect(s.clockedInScheduled).toBe(2)
    expect(s.lateCount).toBe(1)
    expect(s.late[0]).toMatchObject({ name: "B", lateMin: 20 })
    expect(s.onLeaveCount).toBe(1)
    expect(s.absentCount).toBe(1)
    expect(s.absent[0]).toMatchObject({ name: "C", store: "Silom" })
    expect(s.unscheduledCount).toBe(1)
    expect(s.unscheduled[0].name).toBe("E")
    expect(s.byStore.find((r) => r.store === "Silom")).toMatchObject({ scheduled: 3, clockedIn: 2, absent: 1, late: 1 })
  })

  it("오늘 예정 시각 전인 사람은 결근이 아니라 미도래로 센다", () => {
    const s = summarizeScheduleVsAttendance({
      schedules,
      logs: [],
      leaves: [],
      now: { ymd: day, hm: "09:30" },
    })
    expect(s.absentCount).toBe(2)
    expect(s.notYetCount).toBe(2)
  })

  it("매장명이 달라도(지점 표기 차이) 같은 직원이면 출근으로 매칭한다", () => {
    const s = summarizeScheduleVsAttendance({
      schedules: [{ schedule_date: day, store_name: "Silom", name: "A", employee_id: 1, plan_in: "09:00" }],
      logs: [{ name: "A", store_name: "CM Silom", employee_id: 1, log_type: "출근", log_at: bkk(day, "09:00") }],
      leaves: [],
      now: { ymd: "2026-12-22", hm: "08:00" },
    })
    expect(s.clockedInScheduled).toBe(1)
    expect(s.absentCount).toBe(0)
    expect(s.unscheduledCount).toBe(0)
  })

  it("late_min이 있으면 계산값보다 우선한다", () => {
    const s = summarizeScheduleVsAttendance({
      schedules: [{ schedule_date: day, store_name: "Silom", name: "A", employee_id: 1, plan_in: "09:00" }],
      logs: [{ name: "A", store_name: "Silom", employee_id: 1, log_type: "출근", log_at: bkk(day, "09:10"), late_min: 0 }],
      leaves: [],
      now: { ymd: "2026-12-22", hm: "08:00" },
    })
    expect(s.lateCount).toBe(0)
  })
})
