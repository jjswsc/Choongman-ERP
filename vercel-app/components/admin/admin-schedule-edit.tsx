"use client"
import { appAlert, appConfirm } from "@/lib/app-message"
import { buildErpExcelHtmlDocument, erpExcelSimpleTableStyle, triggerErpExcelHtmlDownload } from "@/lib/erp-excel-export"

import * as React from "react"
import { RotateCcw, Copy, Save, Calendar, ZoomIn, ZoomOut, Maximize2, Minimize2, Printer, FileSpreadsheet, CalendarDays } from "lucide-react"
import { useAuth } from "@/lib/auth-context"
import { useLang } from "@/lib/lang-context"
import { useT } from "@/lib/i18n"
import { translateApiMessage } from "@/lib/translate-api-message"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { getAdminEmployeeList, getWeeklySchedule, saveSchedule, type AdminEmployeeItem } from "@/lib/api-client"
import { SchedulePersonEditMark, ScheduleWeekEditLine, useScheduleEditChanges } from "@/components/attendance/schedule-edit-log-panel"
import { getMondayOfWeekBangkok, addDaysSchedule, todayStrBangkok } from "@/lib/attendance-utils"
import { applyStaffShiftToSlots, sameWeekdayDatesInMonth, shiftDraftFromQuick } from "@/lib/schedule-batch-apply"
import { cn, displayLabelShort } from "@/lib/utils"
import { findStaffForScheduleSlotName } from "@/lib/employee-display-name"
import {
  SCHEDULE_HOUR_DEFAULT_END,
  SCHEDULE_HOUR_DEFAULT_START,
  SCHEDULE_HOUR_MAX,
  buildScheduleEmployeeRoster,
  findScheduleSaveDuplicates,
  resolveScheduleRosterEntry,
  resolveScheduleSavePayloadFromSlot,
  scheduleBreakSlotKey,
  scheduleSaveDedupeId,
  scheduleSlotKeyFromEmployee,
  scheduleSlotKeyFromLoadedRow,
  scheduleWorkSlotKeyFromSlot,
  isScheduleBreakSlot,
  isScheduleLeaveSlot,
  buildScheduleHalfHourOptions,
  scheduleGridEndHourForExclusiveEndMinutes,
} from "@/lib/schedule-employee-slot"
import { translateLeaveTypeFromDb } from "@/lib/leave-type-i18n"
import { ADMIN_BTN_XS_CN, ADMIN_DIALOG_SCROLL_CN } from "@/lib/admin-ui-standards"

function get30MinIntervals(start: string, end: string): string[] {
  const result: string[] = []
  const [sh, sm] = start.split(":").map(Number)
  const [eh, em] = end.split(":").map(Number)
  let cur = sh * 60 + sm
  const finish = eh * 60 + em
  while (cur < finish) {
    const h = Math.floor(cur / 60).toString().padStart(2, "0")
    const m = (cur % 60).toString().padStart(2, "0")
    result.push(`${h}:${m}`)
    cur += 30
  }
  return result
}

const DAY_LABELS = ["att_mon", "att_tue", "att_wed", "att_thu", "att_fri", "att_sat", "att_sun"] as const

/** getAdminEmployeeList와 동일: 퇴사 예정일(미래)만 있는 직원은 시간표에 포함 */
function isSchedulableEmployee(e: AdminEmployeeItem): boolean {
  if (e.employmentStatus === "resigned") return false
  if (e.employmentStatus === "active" || e.employmentStatus === "leave" || e.employmentStatus === "suspended")
    return true
  const r = String(e.resign || "").trim().slice(0, 10)
  if (!r) return true
  return r > todayStrBangkok()
}

interface StaffItem {
  id?: number
  name: string
  nameTitle?: string
  nick: string
  dept: string
  employeeCode?: string
}

function staffSlotKey(s: Pick<StaffItem, "name" | "employeeCode">): string {
  return scheduleSlotKeyFromEmployee({ employeeCode: s.employeeCode, name: s.name })
}

function staffListToRoster(list: StaffItem[]) {
  return buildScheduleEmployeeRoster(
    list.map((s) => ({
      id: s.id,
      name: s.name,
      nick: s.nick,
      name_title: s.nameTitle,
      employee_code: s.employeeCode,
    }))
  )
}

type ScheduleSaveRowDraft = {
  date: string
  name: string
  employeeCode?: string
  pIn: string
  pOut: string
  pBS: string
  pBE: string
  remark: string
  plan_in_prev_day?: boolean
}

/** 슬롯 키(코드·이름)가 달라도 같은 직원이면 한 행으로 합침 */
function collapseMergedSlotsByEmployee(
  mergedByDateSlot: Record<string, { work: string[]; break: string[]; areas: string[] }>,
  roster: ReturnType<typeof buildScheduleEmployeeRoster>
): Record<string, { work: string[]; break: string[]; areas: string[]; slotKey: string }> {
  const out: Record<string, { work: string[]; break: string[]; areas: string[]; slotKey: string }> = {}
  for (const [mergeKey, v] of Object.entries(mergedByDateSlot)) {
    const idx = mergeKey.indexOf("|")
    const date = mergeKey.slice(0, idx)
    const slotKey = mergeKey.slice(idx + 1)
    const resolved = resolveScheduleSavePayloadFromSlot(slotKey, roster)
    const dedupeId = scheduleSaveDedupeId(resolved, slotKey)
    const idKey = `${date}|${dedupeId}`
    if (!out[idKey]) {
      out[idKey] = { work: [], break: [], areas: [], slotKey }
    }
    out[idKey].work.push(...v.work)
    out[idKey].break.push(...v.break)
    for (const a of v.areas) {
      if (!out[idKey].areas.includes(a)) out[idKey].areas.push(a)
    }
  }
  return out
}

function buildSaveRowsFromCollapsed(
  collapsed: Record<string, { work: string[]; break: string[]; areas: string[]; slotKey: string }>,
  dayStrs: string[],
  roster: ReturnType<typeof buildScheduleEmployeeRoster>
): ScheduleSaveRowDraft[] {
  const rows: ScheduleSaveRowDraft[] = []
  for (const [idKey, v] of Object.entries(collapsed)) {
    const idx = idKey.indexOf("|")
    const date = idKey.slice(0, idx)
    const resolved = resolveScheduleSavePayloadFromSlot(v.slotKey, roster)
    const dayIdx = dayStrs.indexOf(date)
    if (dayIdx < 0) continue
    const all = [...v.work, ...v.break].sort()
    if (all.length === 0) continue
    const pIn = all[0]
    const last = all[all.length - 1]
    const [lh, lm] = last.split(":").map(Number)
    let lm2 = lm + 30
    let lh2 = lh
    if (lm2 >= 60) {
      lm2 -= 60
      lh2++
    }
    const isOvernight = lh2 >= 24
    const storeDate = date
    let pOut: string
    const plan_in_prev_day = isOvernight
    if (isOvernight) {
      const outH = lh2 - 24
      const outM = lm2
      pOut = `${String(outH).padStart(2, "0")}:${String(outM).padStart(2, "0")}`
    } else {
      pOut = `${String(lh2).padStart(2, "0")}:${String(lm2).padStart(2, "0")}`
    }
    let pBS = ""
    let pBE = ""
    if (v.break.length > 0) {
      const bSorted = v.break.sort()
      pBS = bSorted[0]
      const bLast = bSorted[bSorted.length - 1]
      const [bh, bm] = bLast.split(":").map(Number)
      let bm2 = bm + 30
      let bh2 = bh
      if (bm2 >= 60) {
        bm2 -= 60
        bh2++
      }
      pBE = `${String(bh2).padStart(2, "0")}:${String(bm2).padStart(2, "0")}`
    }
    rows.push({
      date: storeDate,
      name: resolved.name,
      ...(resolved.employeeCode ? { employeeCode: resolved.employeeCode } : {}),
      pIn,
      pOut,
      pBS,
      pBE,
      remark: `[${v.areas.join(", ")}]`,
      plan_in_prev_day,
    })
  }
  return rows
}

export function AdminScheduleEdit({
  stores: _stores,
  storeFilter,
  onStoreChange: _onStoreChange,
  staffByStore,
}: {
  stores: string[]
  storeFilter: string
  onStoreChange: (v: string) => void
  staffByStore?: Record<string, { name: string; nick: string; nameTitle?: string }[]>
}) {
  const { auth } = useAuth()
  const { lang } = useLang()
  const t = useT(lang)

  const [monday, setMonday] = React.useState(() => getMondayOfWeekBangkok())
  const [startHour, setStartHour] = React.useState(SCHEDULE_HOUR_DEFAULT_START)
  const [endHour, setEndHour] = React.useState(SCHEDULE_HOUR_DEFAULT_END)
  const [staffList, setStaffList] = React.useState<StaffItem[]>([])
  const [selectedStaffKeys, setSelectedStaffKeys] = React.useState<string[]>([])
  const [applySpan, setApplySpan] = React.useState<"week" | "month">("week")
  const [slotData, setSlotData] = React.useState<Record<string, string[]>>({})
  const [leaveByDay, setLeaveByDay] = React.useState<Record<number, Set<string>>>({})
  const [leaveDetails, setLeaveDetails] = React.useState<{ name: string; dayIdx: number; dateStr: string; type: string }[]>([])
  const [leaveModalOpen, setLeaveModalOpen] = React.useState(false)
  const [loading, setLoading] = React.useState(false)
  const [saving, setSaving] = React.useState(false)

  const [quickStart, setQuickStart] = React.useState("09:00")
  const [quickWorkHours, setQuickWorkHours] = React.useState(8)
  const [quickBreakStart, setQuickBreakStart] = React.useState("13:00")
  const [quickBreakHours, setQuickBreakHours] = React.useState(1)
  const [quickDay, setQuickDay] = React.useState(0)
  const [zoom, setZoom] = React.useState(100)
  const [slotViewHour, setSlotViewHour] = React.useState(false)
  const [isFullscreen, setIsFullscreen] = React.useState(false)

  const store = storeFilter === "All" || !storeFilter ? "" : storeFilter
  const { changes: editChanges, reload: reloadEditLog } = useScheduleEditChanges(store, monday, !!store && !!monday)
  const isOffice = store.toLowerCase().includes("office") || store.includes("오피스") || store.includes("본사")
  const areas = isOffice ? (["Office"] as const) : (["Service", "Kitchen"] as const)

  React.useEffect(() => {
    if (!store || !auth) return
    getAdminEmployeeList({ userStore: auth.store || "", userRole: auth.role || "" }).then((r) => {
      const list = (r.list || []).filter((e) => String(e.store || "").trim() === store && isSchedulableEmployee(e))
      if (list.length > 0) {
        setStaffList(
          list.map((e) => ({
            id: e.row,
            name: String(e.name || "").trim(),
            nameTitle: String((e as { nameTitle?: string }).nameTitle || "").trim() || undefined,
            nick: String(e.nick || e.name || "").trim(),
            dept: String(e.job || "").trim(),
            employeeCode: String(e.employeeCode || "").trim() || undefined,
          }))
        )
      } else if (staffByStore?.[store]?.length) {
        setStaffList(
          staffByStore[store].map((e) => ({
            name: String(e.name || "").trim(),
            nameTitle: String(e.nameTitle || "").trim() || undefined,
            nick: String(e.nick || e.name || "").trim(),
            dept: "",
            employeeCode: undefined,
          }))
        )
      } else {
        setStaffList([])
      }
    })
  }, [store, auth?.store, auth?.role, staffByStore])

  React.useEffect(() => {
    const allowed = new Set(staffList.map((s) => staffSlotKey(s)))
    setSelectedStaffKeys((prev) => {
      const next = prev.filter((k) => allowed.has(k))
      return next.length === prev.length ? prev : next
    })
  }, [staffList])

  // 매장·주·직원 목록 준비 시 저장된 시간표 불러오기 (직원코드 매핑용)
  React.useEffect(() => {
    if (store && monday && staffList.length > 0) loadSaved()
  }, [store, monday, staffList])

  const snapToMonday = (v: string) => {
    const m = getMondayOfWeekBangkok(v)
    if (m) setMonday(m)
  }

  const getSlotKey = (day: number, area: string, time: string) => `${day}-${area}-${time}`

  const getSlotNames = (day: number, area: string, time: string): string[] =>
    slotData[getSlotKey(day, area, time)] || []

  const loadSaved = async () => {
    if (!store || !monday) {
      await appAlert(t("att_store_monday_required"))
      return
    }
    setLoading(true)
    getWeeklySchedule({ store, monday })
      .then((data) => {
        const roster = staffListToRoster(staffList)
        const next: Record<string, string[]> = {}
        const leaveMap: Record<number, Set<string>> = {}
        const leaveDetailList: { name: string; dayIdx: number; dateStr: string; type: string }[] = []
        const dayStrsLocal = Array.from({ length: 7 }, (_, i) => addDaysSchedule(monday, i))
        let maxLoadedHour = SCHEDULE_HOUR_DEFAULT_START
        for (const row of data || []) {
          const dateStr = row.date?.slice(0, 10)
          const dayIdx = dayStrsLocal.indexOf(dateStr)
          // schedule_date는 항상 근무 시작일. plan_in_prev_day는 퇴근만 다음날이라는 의미이므로 표시는 시작일(dayIdx)에
          const displayDayIdx = dayIdx
          if (displayDayIdx < 0) continue
          const area = row.area || "Service"
          const isLeave = !!(row as { leaveType?: string }).leaveType
          const leaveType = (row as { leaveType?: string }).leaveType
          const slotVal = isLeave
            ? `LEAVE_${leaveType}_${row.name}`
            : scheduleSlotKeyFromLoadedRow(row, roster)
          if (isLeave && displayDayIdx >= 0) {
            if (!leaveMap[displayDayIdx]) leaveMap[displayDayIdx] = new Set()
            leaveMap[displayDayIdx].add(row.name)
            leaveDetailList.push({
              name: row.name,
              dayIdx: displayDayIdx,
              dateStr: dateStr ? `${dateStr.slice(5).replace("-", "/")}` : "",
              type: leaveType || "휴가",
            })
          }
          const pIn = row.pIn || "09:00"
          const pOut = row.pOut || "18:00"
          const [, oh, om] = pOut.match(/(\d{1,2})\s*[:\s]\s*(\d{1,2})/) || [null, 0, 0]
          const outH = parseInt(String(oh), 10)
          const outM = parseInt(String(om), 10)
          const endSlot = row.plan_in_prev_day ? `${String(outH + 24).padStart(2, "0")}:${String(outM).padStart(2, "0")}` : pOut
          const workTimes = get30MinIntervals(pIn, endSlot)
          const breakTimes = !isLeave && row.pBS && row.pBE ? get30MinIntervals(row.pBS, row.pBE) : []
          for (const t of [...workTimes, ...breakTimes]) {
            const th = parseInt(t.split(":")[0] || "", 10)
            if (Number.isFinite(th) && th > maxLoadedHour) maxLoadedHour = th
          }
          for (const t of workTimes) {
            const key = getSlotKey(displayDayIdx, area, t)
            const names = next[key] || []
            const val = breakTimes.includes(t) ? scheduleBreakSlotKey(slotVal) : slotVal
            if (!names.includes(val)) names.push(val)
            next[key] = names
          }
        }
        setSlotData(next)
        setLeaveByDay(leaveMap)
        setLeaveDetails(leaveDetailList)
        setEndHour((prev) => Math.max(prev, Math.min(SCHEDULE_HOUR_MAX, maxLoadedHour)))
      })
      .catch(async () => {
        await appAlert(t("att_load_failed"))
      })
      .finally(() => setLoading(false))
  }

  const resetGrid = () => {
    setSlotData({})
    // leaveByDay, leaveDetails는 유지 (휴가 정보는 주 단위로 loadSaved 시 설정됨)
  }

  const staffWithLeave = React.useMemo(() => {
    const set = new Set<string>()
    Object.values(leaveByDay).forEach((names) => names.forEach((n) => set.add(n)))
    return set
  }, [leaveByDay])

  const selectedStaffList = staffList.filter((s) => selectedStaffKeys.includes(staffSlotKey(s)))

  const resetOnePerson = async () => {
    if (selectedStaffList.length === 0) {
      await appAlert(t("att_staff_select") + " " + t("att_select_first"))
      return
    }
    setSlotData((prev) => {
      const next = { ...prev }
      for (const s of selectedStaffList) {
        const slotKey = staffSlotKey(s)
        const brkKey = scheduleBreakSlotKey(slotKey)
        const isLeaveEntry = (n: string) =>
          isScheduleLeaveSlot(n) && n.split("_").slice(2).join("_") === s.name
        for (const key of Object.keys(next)) {
          const vals = next[key] || []
          const filtered = vals.filter((n) => n !== slotKey && n !== brkKey && !isLeaveEntry(n))
          if (filtered.length === 0) delete next[key]
          else if (filtered.length !== vals.length) next[key] = filtered
        }
      }
      return next
    })
  }

  /** 해당 요일 전체 초기화 */
  const resetDay = (day: number) => {
    setSlotData((prev) => {
      const next = { ...prev }
      for (const key of Object.keys(prev)) {
        if (key.startsWith(`${day}-`)) delete next[key]
      }
      return next
    })
  }

  /** 일별 초기화: 직원 선택 시 해당 요일의 선택한 직원만, 미선택 시 해당 요일 전체 */
  const resetStaffOnDay = (day: number) => {
    if (selectedStaffList.length === 0) {
      resetDay(day)
      return
    }
    setSlotData((prev) => {
      const next = { ...prev }
      for (const s of selectedStaffList) {
        const slotKey = staffSlotKey(s)
        const brkKey = scheduleBreakSlotKey(slotKey)
        const isLeaveEntry = (n: string) =>
          isScheduleLeaveSlot(n) && n.split("_").slice(2).join("_") === s.name
        for (const key of Object.keys(next)) {
          if (!key.startsWith(`${day}-`)) continue
          const vals = next[key] || []
          const filtered = vals.filter((n) => n !== slotKey && n !== brkKey && !isLeaveEntry(n))
          if (filtered.length === 0) delete next[key]
          else if (filtered.length !== vals.length) next[key] = filtered
        }
      }
      return next
    })
  }

  const staffIsOnLeave = (staff: StaffItem, names: Set<string> | undefined) => {
    if (!names || names.size === 0) return false
    if (names.has(staff.name)) return true
    return !!(staff.employeeCode && names.has(staff.employeeCode))
  }

  const applyQuick = async (area: string) => {
    if (selectedStaffList.length === 0) {
      await appAlert(t("att_staff_select") + " " + t("att_select_first"))
      return
    }
    const [sh, sm] = quickStart.split(":").map(Number)
    const endMin = (sh || 0) * 60 + (sm || 0) + (quickWorkHours + quickBreakHours) * 60
    const gridEndHour = Math.max(endHour, scheduleGridEndHourForExclusiveEndMinutes(endMin))

    const paint = (list: StaffItem[], replaceAllAreas: boolean) => {
      if (list.length === 0) return
      if (gridEndHour > endHour) setEndHour(gridEndHour)
      setSlotData((prev) => {
        let next = prev
        for (const s of list) {
          next = applyStaffShiftToSlots(next, {
            day: quickDay,
            area,
            slotKey: staffSlotKey(s),
            startHour,
            gridEndHour,
            quickStart,
            workHours: quickWorkHours,
            breakStart: quickBreakStart,
            breakHours: quickBreakHours,
            replaceAllAreas,
          })
        }
        return next
      })
    }

    if (applySpan === "week") {
      const skipped = selectedStaffList.filter((s) => staffIsOnLeave(s, leaveByDay[quickDay]))
      const applicable = selectedStaffList.filter((s) => !staffIsOnLeave(s, leaveByDay[quickDay]))
      if (applicable.length === 0) {
        await appAlert(t("leaveDayCannotSchedule") || "해당 요일은 휴가일이라 스케줄을 넣을 수 없습니다.")
        return
      }
      paint(applicable, false)
      if (skipped.length > 0) {
        await appAlert(
          t("att_month_leave_skipped").replace("{names}", skipped.map((s) => displayLabelShort(s.nick)).join(", "))
        )
      }
      return
    }

    const anchor = addDaysSchedule(monday, quickDay)
    const dates = sameWeekdayDatesInMonth(anchor)
    if (dates.length === 0) {
      await appAlert(t("att_month_apply_none"))
      return
    }
    const dateLabel = dates
      .map((d) => {
        const [, mm, dd] = d.split("-")
        return `${parseInt(mm, 10)}/${parseInt(dd, 10)}`
      })
      .join(", ")
    const ok = await appConfirm(
      t("att_month_apply_confirm")
        .replace("{month}", anchor.slice(0, 7))
        .replace("{weekday}", t(DAY_LABELS[quickDay]))
        .replace("{n}", String(dates.length))
        .replace("{dates}", dateLabel)
        .replace("{count}", String(selectedStaffList.length))
    )
    if (!ok) return

    setSaving(true)
    try {
      const byWeek = new Map<string, string[]>()
      for (const date of dates) {
        const mon = getMondayOfWeekBangkok(date)
        const list = byWeek.get(mon) || []
        list.push(date)
        byWeek.set(mon, list)
      }
      const leaveByDate = new Map<string, Set<string>>()
      const addLeave = (date: string, token: string) => {
        const key = date.slice(0, 10)
        const name = token.trim()
        if (!key || !name) return
        const set = leaveByDate.get(key) || new Set<string>()
        set.add(name)
        leaveByDate.set(key, set)
      }
      for (const [idx, names] of Object.entries(leaveByDay)) {
        const date = addDaysSchedule(monday, Number(idx))
        for (const name of names) addLeave(date, name)
      }
      const otherWeeks = [...byWeek.keys()].filter((w) => w !== monday)
      try {
        const loaded = await Promise.all(otherWeeks.map((w) => getWeeklySchedule({ store, monday: w })))
        otherWeeks.forEach((_, i) => {
          for (const row of loaded[i] || []) {
            if (!row.leaveType) continue
            addLeave(String(row.date || ""), row.name)
            if (row.employeeCode) addLeave(String(row.date || ""), row.employeeCode)
          }
        })
      } catch {
        await appAlert(t("att_load_failed"))
        return
      }

      const skippedNames: string[] = []
      const jobs: { weekMonday: string; rows: ScheduleSaveRowDraft[] }[] = []
      const visibleApplicable: StaffItem[] = []
      for (const [weekMonday, weekDates] of byWeek) {
        const batchRows: ScheduleSaveRowDraft[] = []
        for (const date of weekDates) {
          for (const s of selectedStaffList) {
            if (staffIsOnLeave(s, leaveByDate.get(date))) {
              const label = displayLabelShort(s.nick)
              if (!skippedNames.includes(label)) skippedNames.push(label)
              continue
            }
            if (weekMonday === monday && date === anchor) visibleApplicable.push(s)
            const draft = shiftDraftFromQuick(quickStart, quickWorkHours, quickBreakStart, quickBreakHours)
            batchRows.push({
              date,
              name: s.name,
              ...(s.employeeCode ? { employeeCode: s.employeeCode } : {}),
              pIn: draft.pIn,
              pOut: draft.pOut,
              pBS: draft.pBS,
              pBE: draft.pBE,
              remark: `[${area}]`,
              ...(draft.plan_in_prev_day ? { plan_in_prev_day: true } : {}),
            })
          }
        }
        if (batchRows.length > 0) jobs.push({ weekMonday, rows: batchRows })
      }
      if (jobs.length === 0) {
        await appAlert(t("att_month_apply_none"))
        return
      }
      const roster = staffListToRoster(staffList)
      for (const job of jobs) {
        const duplicates = findScheduleSaveDuplicates(job.rows, roster)
        if (duplicates.length > 0) {
          const namesList = [...new Set(duplicates.map((d) => d.name))].join(", ")
          await appAlert(t("schedule_dup_area").replace("{names}", namesList))
          return
        }
      }

      paint(visibleApplicable, true)
      const ordered = [
        ...jobs.filter((j) => j.weekMonday === monday),
        ...jobs.filter((j) => j.weekMonday !== monday).sort((a, b) => a.weekMonday.localeCompare(b.weekMonday)),
      ]
      for (const job of ordered) {
        const r = await saveSchedule({ store, monday: job.weekMonday, rows: job.rows, merge: true })
        if (!r.success) {
          if (job.weekMonday === monday) loadSaved()
          if (r.message === "schedule_dup_area" && r.duplicateNames) {
            await appAlert(t("schedule_dup_area").replace("{names}", r.duplicateNames))
          } else if (r.message === "schedule_merge_empty") {
            await appAlert(t("att_month_apply_none"))
          } else {
            await appAlert((translateApiMessage(r.message, t) || t("att_month_apply_failed")) + (job.weekMonday ? ` (${job.weekMonday})` : ""))
          }
          return
        }
      }
      reloadEditLog()
      const done = t("att_month_apply_done").replace("{n}", String(dates.length))
      const skip =
        skippedNames.length > 0
          ? "\n" + t("att_month_leave_skipped").replace("{names}", skippedNames.join(", "))
          : ""
      await appAlert(done + skip)
    } catch (e) {
      await appAlert(t("att_month_apply_failed") + ": " + (e instanceof Error ? e.message : String(e)))
    } finally {
      setSaving(false)
    }
  }

  const buildRowsFromSlotData = (targetMonday: string): ScheduleSaveRowDraft[] => {
    const roster = staffListToRoster(staffList)
    const targetDayStrs = Array.from({ length: 7 }, (_, i) => addDaysSchedule(targetMonday, i))
    const map: Record<string, { work: string[]; break: string[] }> = {}
    for (const [key, names] of Object.entries(slotData)) {
      if (!names.length) continue
      const [dayStr, area, time] = key.split("-")
      const day = parseInt(dayStr, 10)
      if (day < 0 || day > 6) continue
      const datePart = targetDayStrs[day]
      if (!datePart) continue
      for (const n of names) {
        if (isScheduleLeaveSlot(n)) continue
        const realSlotKey = isScheduleBreakSlot(n) ? scheduleWorkSlotKeyFromSlot(n) : n
        const recKey = `${datePart}_${realSlotKey}_${area}`
        if (!map[recKey]) map[recKey] = { work: [], break: [] }
        if (isScheduleBreakSlot(n)) map[recKey].break.push(time)
        else map[recKey].work.push(time)
      }
    }

    const mergedByDateSlot: Record<string, { work: string[]; break: string[]; areas: string[] }> = {}
    for (const [k, v] of Object.entries(map)) {
      const parts = k.split("_")
      const date = parts[0]
      const area = parts[parts.length - 1]
      const slotKey = parts.slice(1, -1).join("_")
      const mergeKey = `${date}|${slotKey}`
      if (!mergedByDateSlot[mergeKey]) mergedByDateSlot[mergeKey] = { work: [], break: [], areas: [] }
      mergedByDateSlot[mergeKey].work.push(...v.work)
      mergedByDateSlot[mergeKey].break.push(...v.break)
      if (!mergedByDateSlot[mergeKey].areas.includes(area)) mergedByDateSlot[mergeKey].areas.push(area)
    }

    const collapsed = collapseMergedSlotsByEmployee(mergedByDateSlot, roster)
    return buildSaveRowsFromCollapsed(collapsed, targetDayStrs, roster)
  }

  const copyToNext = async () => {
    if (!store || !monday) {
      await appAlert(t("att_store_monday_required"))
      return
    }
    const nextMonday = addDaysSchedule(monday, 7)
    if (!await appConfirm(t("att_copy_confirm").replace("{date}", nextMonday))) return

    const roster = staffListToRoster(staffList)
    const rows = buildRowsFromSlotData(nextMonday)
    if (rows.length === 0) {
      await appAlert(t("att_no_data_to_save") || "복사할 스케줄 데이터가 없습니다.")
      return
    }
    const duplicates = findScheduleSaveDuplicates(rows, roster)
    if (duplicates.length > 0) {
      const namesList = [...new Set(duplicates.map((d) => d.name))].join(", ")
      await appAlert(t("schedule_dup_area").replace("{names}", namesList))
      return
    }

    setSaving(true)
    saveSchedule({ store, monday: nextMonday, rows })
      .then(async (r) => {
        if (r.success) {
          reloadEditLog()
          await appAlert(translateApiMessage(r.message, t) || (t("att_saved") || "저장되었습니다."))
          setMonday(nextMonday)
        } else if (r.message === "schedule_dup_area" && r.duplicateNames) {
          await appAlert(t("schedule_dup_area").replace("{names}", r.duplicateNames))
        } else {
          await appAlert(translateApiMessage(r.message, t) || (t("att_save_failed") || "저장에 실패했습니다."))
        }
      })
      .catch(async (e) => {
        await appAlert((t("att_save_failed") || "저장 실패") + ": " + (e?.message || e))
      })
      .finally(() => setSaving(false))
  }

  const doSave = async () => {
    if (!store || !monday) {
      await appAlert(t("att_store_monday_required"))
      return
    }
    const roster = staffListToRoster(staffList)
    const rows = buildRowsFromSlotData(monday)
    if (rows.length === 0) {
      await appAlert(t("att_no_data_to_save"))
      return
    }
    const duplicates = findScheduleSaveDuplicates(rows, roster)
    if (duplicates.length > 0) {
      const namesList = [...new Set(duplicates.map((d) => d.name))].join(", ")
      await appAlert(t("schedule_dup_area").replace("{names}", namesList))
      return
    }
    setSaving(true)
    saveSchedule({ store, monday, rows })
      .then(async (r) => {
        if (r.success) {
          reloadEditLog()
          await appAlert(translateApiMessage(r.message, t) || t("att_saved"))
        }
        else if (r.message === "schedule_dup_area" && r.duplicateNames) {
          await appAlert(t("schedule_dup_area").replace("{names}", r.duplicateNames))
        } else {
          await appAlert(translateApiMessage(r.message, t) || t("att_save_failed"))
        }
      })
      .catch(async (e) => {
        await appAlert(t("att_save_failed") + ": " + (e?.message || e))
      })
      .finally(() => setSaving(false))
  }

  const dayStrs = Array.from({ length: 7 }, (_, i) => addDaysSchedule(monday, i))
  const dailyStaffCountByArea = React.useMemo(() => {
    const result: Record<number, Record<string, number>> = {}
    for (let d = 0; d < 7; d++) {
      result[d] = { Service: 0, Kitchen: 0, Office: 0 }
      for (const ar of ["Service", "Kitchen", "Office"] as const) {
        const names = new Set<string>()
        for (const [key, vals] of Object.entries(slotData)) {
          if (!key.startsWith(`${d}-${ar}-`)) continue
          for (const n of vals) {
            if (isScheduleLeaveSlot(n)) continue
            names.add(isScheduleBreakSlot(n) ? scheduleWorkSlotKeyFromSlot(n) : n)
          }
        }
        result[d][ar] = names.size
      }
    }
    return result
  }, [slotData])
  const hours: number[] = []
  for (let h = startHour; h <= endHour; h++) hours.push(h)
  const hourOptions = Array.from({ length: SCHEDULE_HOUR_MAX + 1 }, (_, i) => i)
  const timeOptions = Array.from({ length: SCHEDULE_HOUR_MAX + 1 }, (_, i) =>
    ["00", "30"].map((m) => `${String(i).padStart(2, "0")}:${m}`)
  ).flat()
  /** 휴게 시작: 그리드와 동일(기본 06:00~31:30). 자정 이후는 24:00=00:00, 31:00=07:00 */
  const breakStartOptions = React.useMemo(
    () => buildScheduleHalfHourOptions(startHour, endHour),
    [startHour, endHour]
  )

  type PersonSchedule = { name: string; area: string; workDays: string[]; breakDays: string[]; leaveType?: string }
  const scheduleForExport = React.useMemo(() => {
    const map: Record<string, { work: string[]; break: string[]; leaveType?: string }> = {}
    for (const [key, names] of Object.entries(slotData)) {
      if (!names.length) continue
      const [dayStr, area, time] = key.split("-")
      const day = parseInt(dayStr, 10)
      const datePart = dayStrs[day]
      for (const n of names) {
        let realName: string
        let leaveType: string | undefined
        if (n.startsWith("LEAVE_")) {
          const parts = n.split("_")
          leaveType = parts[1] || "휴가"
          realName = parts.slice(2).join("_") || n
        } else {
          realName = isScheduleBreakSlot(n) ? scheduleWorkSlotKeyFromSlot(n) : n
        }
        const recKey = `${datePart}_${realName}_${area}`
        if (!map[recKey]) map[recKey] = { work: [], break: [] }
        if (n.startsWith("LEAVE_")) {
          map[recKey].leaveType = leaveType
          map[recKey].work.push(time)
        } else if (isScheduleBreakSlot(n)) {
          map[recKey].break.push(time)
        } else {
          map[recKey].work.push(time)
        }
      }
    }
    const byPerson: Record<string, PersonSchedule> = {}
    for (const [k, v] of Object.entries(map)) {
      const parts = k.split("_")
      const date = parts[0]
      const area = parts[parts.length - 1]
      const name = parts.slice(1, -1).join("_")
      const dayIdx = dayStrs.indexOf(date)
      if (dayIdx < 0) continue
      const pk = `${name}|${area}`
      if (!byPerson[pk]) byPerson[pk] = { name, area, workDays: ["", "", "", "", "", "", ""], breakDays: ["", "", "", "", "", "", ""], leaveType: v.leaveType }
      const all = [...v.work, ...v.break].sort()
      if (all.length === 0) continue
      const workStr = v.leaveType ? (t("scheduleLeaveShort") || "휴가") : (() => {
        const pIn = all[0]
        const last = all[all.length - 1]
        const [lh, lm] = last.split(":").map(Number)
        let lm2 = lm + 30
        let lh2 = lh
        if (lm2 >= 60) { lm2 -= 60; lh2++ }
        const outH = lh2 >= 24 ? lh2 - 24 : lh2
        const outM = lm2
        const pOutDisplay = `${String(outH).padStart(2, "0")}:${String(outM).padStart(2, "0")}`
        return `${pIn}-${pOutDisplay}`
      })()
      let breakStr = ""
      if (!v.leaveType && v.break.length > 0) {
        const bSorted = v.break.sort()
        const pBS = bSorted[0]
        const bLast = bSorted[bSorted.length - 1]
        const [bh, bm] = bLast.split(":").map(Number)
        let bm2 = bm + 30
        let bh2 = bh
        if (bm2 >= 60) { bm2 -= 60; bh2++ }
        const pBE = `${String(bh2).padStart(2, "0")}:${String(bm2).padStart(2, "0")}`
        breakStr = `${pBS}-${pBE}`
      }
      byPerson[pk].workDays[dayIdx] = workStr
      byPerson[pk].breakDays[dayIdx] = breakStr
    }
    return Object.values(byPerson).sort((a, b) => (a.name + a.area).localeCompare(b.name + b.area))
  }, [slotData, dayStrs])

  const weekRangeStr = dayStrs.length >= 7
    ? `${dayStrs[0].replace(/-/g, ".")} ~ ${dayStrs[6].slice(5).replace(/-/g, ".")}`
    : ""
  const dayLabels = DAY_LABELS.map((k) => t(k))
  const daysFull = dayStrs.map((s) => {
    const [, m, d] = s.split("-")
    return `${parseInt(m, 10)}/${parseInt(d, 10)}`
  })

  /** 시간표 UI·인쇄·엑셀: 슬롯 키(직원코드) → 닉 표시 */
  const nickForSchedule = (slotKey: string) => {
    const roster = staffListToRoster(staffList)
    const hit = resolveScheduleRosterEntry(slotKey, roster)
    if (hit?.nick) return displayLabelShort(hit.nick)
    const byName = findStaffForScheduleSlotName(
      staffList.map((s) => ({ name: s.name, nick: s.nick })),
      slotKey
    )
    return displayLabelShort(byName?.nick) || slotKey
  }

  const escapeXml = (s: string) =>
    String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

  const handlePrint = () => {
    if (scheduleForExport.length === 0) return
    const area = document.getElementById("admin-schedule-print-area")
    if (!area) return
    const style = document.createElement("style")
    style.id = "admin-schedule-print-style"
    style.textContent = `@media print {
      body * { visibility: hidden; }
      #admin-schedule-print-area, #admin-schedule-print-area * { visibility: visible; }
      #admin-schedule-print-area { position: absolute; left: 0; top: 0; width: 100%; display: block !important; }
      .print\\:hidden { display: none !important; }
    }`
    document.head.appendChild(style)
    window.print()
    document.getElementById("admin-schedule-print-style")?.remove()
  }

  const handleExcel = () => {
    if (scheduleForExport.length === 0) return
    const headers = ["", ...dayLabels.map((d, i) => `${d} ${daysFull[i]}`)]
    const dataRows: string[][] = []
    for (const p of scheduleForExport) {
      const workRow = [`${nickForSchedule(p.name)} (${p.area})`]
      const breakRow = [""]
      for (let i = 0; i < 7; i++) {
        workRow.push(p.workDays[i] || "-")
        breakRow.push(p.breakDays[i] ? `R ${p.breakDays[i]}` : "")
      }
      dataRows.push(workRow)
      dataRows.push(breakRow)
    }
    const tableBody = `<table>
<tr><td class="head">${escapeXml(t("scheduleWeek") || "주간 시간표")}</td><td colspan="7">${escapeXml(weekRangeStr)}</td></tr>
<tr><td class="head">${escapeXml(t("scheduleStorePlaceholder") || "매장")}</td><td colspan="7">${escapeXml(store)}</td></tr>
<tr></tr>
<tr class="head">${headers.map((c) => `<td>${escapeXml(c)}</td>`).join("")}</tr>
${dataRows.map((row) => `<tr>${row.map((c) => `<td>${escapeXml(c)}</td>`).join("")}</tr>`).join("")}
</table>`
    const html = buildErpExcelHtmlDocument(tableBody, erpExcelSimpleTableStyle({ withHead: true }))
    triggerErpExcelHtmlDownload(html, `schedule_${store}_${monday}.xls`)
  }

  if (!store) {
    return (
      <div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
        {t("att_select_store")}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {store ? <ScheduleWeekEditLine changes={editChanges} /> : null}
      {/* Smart tool */}
      <div className="rounded-lg border-2 border-primary/30 bg-primary/5 p-4">
        <h6 className="mb-3 font-bold text-primary">{t("att_smart_tool")}</h6>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-xs font-semibold">{t("att_start_date")}</label>
            <Select value={quickStart} onValueChange={setQuickStart}>
              <SelectTrigger className="h-8 w-24 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {timeOptions.slice(12, 48).map((tm) => (
                  <SelectItem key={tm} value={tm}>{tm}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">{t("att_work_hours")}</label>
            <Input
              type="number"
              step={0.5}
              min={0.5}
              max={16}
              value={quickWorkHours}
              onChange={(e) => setQuickWorkHours(parseFloat(e.target.value) || 0)}
              className="h-8 w-20 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">{t("att_break_start")}</label>
            <Select value={quickBreakStart} onValueChange={setQuickBreakStart}>
              <SelectTrigger className="h-8 w-24 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {breakStartOptions.map((tm) => (
                  <SelectItem key={tm} value={tm}>{tm}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">{t("att_break_hours")}</label>
            <Input
              type="number"
              step={0.5}
              min={0}
              max={4}
              value={quickBreakHours}
              onChange={(e) => setQuickBreakHours(parseFloat(e.target.value) || 0)}
              className="h-8 w-20 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">{t("att_apply_day")}</label>
            <Select value={String(quickDay)} onValueChange={(v) => setQuickDay(parseInt(v, 10))}>
              <SelectTrigger className="h-8 w-28 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DAY_LABELS.map((key, i) => (
                  <SelectItem key={key} value={String(i)}>{t(key)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">{t("att_apply_span")}</label>
            <Select value={applySpan} onValueChange={(v) => setApplySpan(v === "month" ? "month" : "week")}>
              <SelectTrigger className="h-8 w-28 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="week">{t("att_apply_span_week")}</SelectItem>
                <SelectItem value="month">{t("att_apply_span_month")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex gap-2">
            {!isOffice && (
              <>
                <Button size="sm" className="h-8 bg-[#E65100] hover:bg-[#E65100]/90" onClick={() => applyQuick("Service")} disabled={saving}>
                  Service
                </Button>
                <Button size="sm" className="h-8 bg-[#2E7D32] hover:bg-[#2E7D32]/90" onClick={() => applyQuick("Kitchen")} disabled={saving}>
                  Kitchen
                </Button>
              </>
            )}
            <Button size="sm" className="h-8 bg-[#1976D2] hover:bg-[#1976D2]/90" onClick={() => applyQuick("Office")} disabled={saving}>
              Office
            </Button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Staff list */}
        <div className="lg:col-span-2 rounded-lg border bg-card p-3 max-h-[500px] overflow-auto">
          <div className="mb-2 space-y-2 border-b pb-2">
            <h6 className="font-bold">{t("att_staff_select")}</h6>
            <p className="text-[10px] leading-snug text-muted-foreground">{t("att_staff_multi_hint")}</p>
            <div className="flex flex-wrap items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={`${ADMIN_BTN_XS_CN} text-xs`}
                onClick={() => setSelectedStaffKeys(staffList.map((s) => staffSlotKey(s)))}
              >
                {t("att_staff_select_all")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={`${ADMIN_BTN_XS_CN} text-xs`}
                onClick={() => setSelectedStaffKeys([])}
              >
                {t("att_staff_select_none")}
              </Button>
              <span className="text-[10px] text-muted-foreground">
                {t("att_staff_selected_n").replace("{n}", String(selectedStaffKeys.length))}
              </span>
            </div>
            <Dialog open={leaveModalOpen} onOpenChange={setLeaveModalOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm" className={`${ADMIN_BTN_XS_CN} text-xs`}>
                  <CalendarDays className="mr-1 h-3.5 w-3.5" />
                  {t("scheduleLeaveThisWeek") || "이번 주 휴가"}
                </Button>
              </DialogTrigger>
              <DialogContent className={cn("max-w-sm", ADMIN_DIALOG_SCROLL_CN)}>
                <DialogHeader>
                  <DialogTitle>{t("scheduleLeaveThisWeek") || "이번 주 휴가 현황"}</DialogTitle>
                </DialogHeader>
                <div className="max-h-64 overflow-y-auto space-y-2 text-sm">
                  {leaveDetails.length === 0 ? (
                    <p className="text-muted-foreground py-4 text-center">{t("scheduleNoLeaveThisWeek") || "이번 주 휴가 신청이 없습니다."}</p>
                  ) : (
                    (() => {
                      const byName = new Map<string, { dayIdx: number; dateStr: string; type: string }[]>()
                      for (const L of leaveDetails) {
                        if (!byName.has(L.name)) byName.set(L.name, [])
                        byName.get(L.name)!.push({ dayIdx: L.dayIdx, dateStr: L.dateStr, type: L.type })
                      }
                      return Array.from(byName.entries()).map(([name, items]) => (
                        <div key={name} className="rounded border p-2">
                          <span className="font-semibold">{nickForSchedule(name)}</span>
                          <span className="text-muted-foreground ml-1">: </span>
                          <span>{items.map((i) => {
                            const typeLabel = translateLeaveTypeFromDb(i.type, t)
                            return `${t(DAY_LABELS[i.dayIdx])} ${i.dateStr} ${typeLabel}`
                          }).join(", ")}</span>
                        </div>
                      ))
                    })()
                  )}
                </div>
              </DialogContent>
            </Dialog>
          </div>
          <div className="space-y-1">
            {staffList.map((s) => {
              const slotKey = staffSlotKey(s)
              const picked = selectedStaffKeys.includes(slotKey)
              return (
              <button
                key={slotKey}
                type="button"
                aria-pressed={picked}
                onClick={() =>
                  setSelectedStaffKeys((prev) =>
                    prev.includes(slotKey) ? prev.filter((k) => k !== slotKey) : [...prev, slotKey]
                  )
                }
                className={cn(
                  "w-full text-left rounded px-2 py-1.5 text-xs",
                  picked ? "bg-primary text-primary-foreground" : staffWithLeave.has(s.name) ? "bg-pink-100 dark:bg-pink-950/40 hover:bg-pink-200 dark:hover:bg-pink-950/60" : "hover:bg-muted"
                )}
              >
                <span className="font-medium">{picked ? "✓ " : ""}{displayLabelShort(s.nick)}</span>
                {s.employeeCode ? (
                  <span className="ml-1 text-[10px] opacity-80">{s.employeeCode}</span>
                ) : null}
                <SchedulePersonEditMark
                  changes={editChanges}
                  employeeId={s.id}
                  employeeCode={s.employeeCode}
                  names={[s.nick, s.name]}
                  store={store}
                  className={picked ? "text-primary-foreground/90" : undefined}
                />
              </button>
            )})}
          </div>
        </div>

        {/* Grid - 보기 전용 (클릭 수정 비활성화) */}
        <div className="lg:col-span-10 space-y-3">
          {/* 인쇄용 영역 - 검색한 스케줄만 매장/기간과 함께 출력 */}
          {scheduleForExport.length > 0 && (
            <div id="admin-schedule-print-area" className="hidden print:block">
              <div className="border-b pb-2 mb-2 text-sm">
                <p><span className="font-semibold">{t("scheduleStorePlaceholder")}:</span> {store}</p>
                <p><span className="font-semibold">{t("schedulePeriod")}:</span> {weekRangeStr}</p>
              </div>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="border px-2 py-1.5 font-semibold text-left w-24"></th>
                    {dayLabels.map((d, i) => (
                      <th key={d} className="border px-2 py-1.5 font-semibold text-center">
                        {d} {daysFull[i]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {scheduleForExport.map((p) => (
                    <React.Fragment key={p.name + p.area}>
                      <tr className="border-b">
                        <td className="border px-2 py-1 font-medium">
                          {nickForSchedule(p.name)} ({p.area})
                        </td>
                        {p.workDays.map((w, i) => (
                          <td key={i} className="border px-2 py-1 text-center">{w || "-"}</td>
                        ))}
                      </tr>
                      <tr className="border-b">
                        <td className="border px-2 py-1 text-muted-foreground"></td>
                        {p.breakDays.map((b, i) => (
                          <td key={i} className="border px-2 py-1 text-center text-muted-foreground text-[10px]">{b ? `R ${b}` : ""}</td>
                        ))}
                      </tr>
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Input type="date" value={monday} onChange={(e) => snapToMonday(e.target.value)} className="h-9 w-36 text-xs" />
            <Select value={String(startHour)} onValueChange={(v) => setStartHour(parseInt(v, 10))}>
              <SelectTrigger className="h-9 w-20 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {hourOptions.map((h) => (
                  <SelectItem key={h} value={String(h)}>{String(h).padStart(2, "0")}:00</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span>~</span>
            <Select value={String(endHour)} onValueChange={(v) => setEndHour(parseInt(v, 10))}>
              <SelectTrigger className="h-9 w-20 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {hourOptions.map((h) => (
                  <SelectItem key={h} value={String(h)}>{String(h).padStart(2, "0")}:00</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button size="sm" className="h-9" onClick={loadSaved} disabled={loading}>
              <Calendar className="mr-1 h-3.5 w-3.5" />
              {t("att_load_saved")}
            </Button>
            <Button size="sm" variant="outline" className="h-9" onClick={resetGrid}>
              <RotateCcw className="mr-1 h-3.5 w-3.5" />
              {t("att_reset")}
            </Button>
            <Button size="sm" variant="outline" className="h-9" onClick={resetOnePerson} disabled={selectedStaffKeys.length === 0} title={selectedStaffKeys.length > 0 ? t("att_reset_one") : t("att_staff_select")}>
              <RotateCcw className="mr-1 h-3.5 w-3.5" />
              {t("att_reset_one")}
            </Button>
            <Button size="sm" variant="outline" className="h-9" onClick={copyToNext} disabled={!store || !monday} title={!store ? t("att_store_monday_required") : undefined}>
              <Copy className="mr-1 h-3.5 w-3.5" />
              {t("att_copy_next")}
            </Button>
            <Button size="sm" className="h-9 bg-green-600 hover:bg-green-700" onClick={doSave} disabled={saving}>
              <Save className="mr-1 h-3.5 w-3.5" />
              {saving ? t("loading") : t("att_save_schedule")}
            </Button>
            {scheduleForExport.length > 0 && (
              <>
                <Button size="sm" variant="outline" className="h-9 print:hidden" onClick={handlePrint} title={t("schedulePrintHint") || t("pettyPrintHint")}>
                  <Printer className="mr-1 h-3.5 w-3.5" />
                  {t("printBtn")}
                </Button>
                <Button size="sm" variant="outline" className="h-9 print:hidden" onClick={handleExcel} title={t("scheduleExcelHint") || t("pettyExcelHint")}>
                  <FileSpreadsheet className="mr-1 h-3.5 w-3.5" />
                  {t("excelBtn")}
                </Button>
              </>
            )}
            <div className="flex items-center gap-1 ml-2 border-l pl-2">
              <Button size="sm" variant="outline" className="h-9 w-9 p-0" onClick={() => setZoom((z) => Math.max(75, z - 25))} title={t("att_zoom_out")}>
                <ZoomOut className="h-4 w-4" />
              </Button>
              <span className="text-xs font-medium min-w-[3rem] text-center">{zoom}%</span>
              <Button size="sm" variant="outline" className="h-9 w-9 p-0" onClick={() => setZoom((z) => Math.min(200, z + 25))} title={t("att_zoom_in")}>
                <ZoomIn className="h-4 w-4" />
              </Button>
              <Button size="sm" variant={slotViewHour ? "default" : "outline"} className="h-9 px-2 text-xs" onClick={() => setSlotViewHour(!slotViewHour)} title={t("att_view_1h")}>
                1h
              </Button>
              <Button size="sm" variant={isFullscreen ? "default" : "outline"} className="h-9 px-2" onClick={() => setIsFullscreen(!isFullscreen)} title={isFullscreen ? (t("att_fullscreen_exit") || "확장 끄기") : (t("att_fullscreen") || "확장")}>
                {isFullscreen ? (
                  <>
                    <Minimize2 className="mr-1 h-4 w-4" />
                    <span className="text-xs">{t("att_fullscreen_exit") || "확장 끄기"}</span>
                  </>
                ) : (
                  <Maximize2 className="h-4 w-4" />
                )}
              </Button>
            </div>
          </div>

          <div
            className={cn("overflow-auto rounded-xl border-2 border-border bg-card relative", isFullscreen ? "fixed inset-4 z-50 shadow-2xl" : "max-h-[700px]")}
            style={{ paddingBottom: 8 }}
          >
            {isFullscreen && (
              <Button
                size="sm"
                variant="secondary"
                className="fixed top-4 right-4 z-[60] shadow-lg"
                onClick={() => setIsFullscreen(false)}
                title={t("att_fullscreen_exit") || "확장 끄기"}
              >
                <Minimize2 className="mr-1.5 h-4 w-4" />
                {t("att_fullscreen_exit") || "확장 끄기"}
              </Button>
            )}
            <table
              className="w-full border-collapse"
              style={{
                fontSize: slotViewHour ? `${13 * (zoom / 100)}px` : `${11 * (zoom / 100)}px`,
                minWidth: "max-content",
              }}
            >
              <thead className="sticky top-0 bg-muted z-10 shadow-sm">
                <tr>
                  <th className="border border-border px-3 py-2 w-16 bg-muted font-semibold">{t("att_time")}</th>
                  {dayStrs.map((d, i) => (
                    <th key={d} colSpan={areas.length} className="border border-border px-2 py-2 text-center font-semibold">
                      <span className="inline-flex items-center gap-1">
                        {t(DAY_LABELS[i])} {d.slice(5)}
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-6 w-6 p-0 rounded hover:bg-destructive/20"
                          title={
                            selectedStaffList.length === 0
                              ? t("att_reset_day")
                              : selectedStaffList.length === 1
                                ? t("att_reset_staff_on_day").replace("{name}", displayLabelShort(selectedStaffList[0].nick))
                                : t("att_reset_selected_on_day").replace("{n}", String(selectedStaffList.length))
                          }
                          onClick={(e) => {
                            e.stopPropagation()
                            resetStaffOnDay(i)
                          }}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </Button>
                      </span>
                    </th>
                  ))}
                </tr>
                <tr>
                  <th className="border border-border px-1 py-1 bg-muted/80" />
                  {dayStrs.map((d, i) =>
                    areas.map((ar) => {
                      const areaLabels: Record<string, string> = {
                        Service: t("scheduleAreaService") || "서비스",
                        Kitchen: t("scheduleAreaKitchen") || "주방",
                        Office: t("scheduleAreaOffice") || "오피스",
                      }
                      const label = areaLabels[ar]
                      const count = dailyStaffCountByArea[i]?.[ar] ?? 0
                      return (
                        <th
                          key={`${d}-${ar}`}
                          className={cn(
                            "border border-border px-2 py-1.5 min-w-[60px] font-medium text-center",
                            ar === "Service" && "bg-orange-100 dark:bg-orange-950/30",
                            ar === "Kitchen" && "bg-green-100 dark:bg-green-950/30",
                            ar === "Office" && "bg-blue-100 dark:bg-blue-950/30"
                          )}
                        >
                          <span className="block">{label}</span>
                          <span className="block text-xs font-bold text-primary mt-0.5">{count}명</span>
                        </th>
                      )
                    })
                  )}
                </tr>
              </thead>
              <tbody>
                {(slotViewHour ? hours : hours.flatMap((h) => [h, h])).map((_, rowIdx) => {
                  const hourNum = slotViewHour ? hours[rowIdx] : hours[Math.floor(rowIdx / 2)]
                  const half = slotViewHour ? 0 : (rowIdx % 2) * 30
                  const timeLabel = slotViewHour ? `${String(hourNum).padStart(2, "0")}:00` : `${String(hourNum).padStart(2, "0")}:${String(half).padStart(2, "0")}`
                  const slotMinH = slotViewHour ? Math.max(40, 28 * (zoom / 100)) : Math.max(32, 22 * (zoom / 100))
                  const timesToShow = slotViewHour ? [0, 30] : [half]
                  return (
                    <tr key={`${hourNum}-${half}`}>
                      <td className="border border-border px-2 py-1 font-bold text-center bg-muted/50 sticky left-0">{timeLabel}</td>
                      {dayStrs.map((_, day) =>
                        areas.map((area) => (
                          <td key={`${day}-${area}`} className="border border-border p-0 align-top">
                            {timesToShow.map((hx, ti) => {
                              const time = `${String(hourNum).padStart(2, "0")}:${String(hx).padStart(2, "0")}`
                              const names = getSlotNames(day, area, time)
                              const hasData = names.length > 0
                              return (
                                <div
                                  key={time}
                                  className={cn(
                                    "flex flex-wrap items-center justify-center gap-1 p-1.5",
                                    hasData && "bg-primary/10",
                                    slotViewHour && ti === 1 && "border-t border-dashed border-border"
                                  )}
                                  style={{ minHeight: slotMinH }}
                                >
                                  {names.map((n) => {
                                    const isLeave = isScheduleLeaveSlot(n)
                                    const [, leaveName] = isLeave ? [n.split("_")[1] || "휴가", n.split("_").slice(2).join("_")] : [null, ""]
                                    const displayName = isScheduleBreakSlot(n)
                                      ? "R"
                                      : isLeave
                                        ? nickForSchedule(leaveName)
                                        : nickForSchedule(n)
                                    return (
                                      <span
                                        key={n}
                                        className={cn(
                                          "px-1.5 py-0.5 rounded text-[10px] font-medium truncate max-w-full",
                                          isScheduleBreakSlot(n) ? "bg-gray-600 text-white" : isLeave ? "bg-slate-500 text-white" : area === "Service" ? "bg-orange-500 text-white" : area === "Kitchen" ? "bg-green-600 text-white" : "bg-blue-500 text-white"
                                        )}
                                      >
                                        {displayName}
                                      </span>
                                    )
                                  })}
                                </div>
                              )
                            })}
                          </td>
                        ))
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}
