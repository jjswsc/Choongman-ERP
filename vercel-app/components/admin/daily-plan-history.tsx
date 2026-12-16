"use client"

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Download, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { AdminTableScroll } from "@/components/erp/admin-responsive-list"
import { DailyPlanFlagBadges } from "@/components/daily-plan/daily-plan-flag-badges"
import { cn } from "@/lib/utils"
import {
  getDailyPlanHistory,
  type DailyPlanHistoryDetail,
  type DailyPlanHistoryEmployee,
} from "@/lib/api-client"
import { getBangkokMonthRange, getBangkokTodayDateString } from "@/lib/bangkok-time"
import { downloadCsv } from "@/lib/crm-export"
import { dailyPlanItemTitle, dailyPlanLabelers, minutesLabel } from "@/lib/daily-plan-i18n"
import type { HeatStatus } from "@/lib/daily-plan-history"
import { tr } from "@/lib/i18n"
import { useLang } from "@/lib/lang-context"
import { useTranslatedTextMap } from "@/lib/use-ui-translate"
import { TranslatedWithOriginal } from "@/components/erp/translated-with-original"

type T = (k: string) => string
type SortKey =
  | "name"
  | "store"
  | "assigned"
  | "completed"
  | "rate"
  | "late"
  | "missed"
  | "suspicious"
  | "days"
  | "streak"
  | "actual"

const HEAT: Record<HeatStatus, string> = {
  green: "bg-emerald-500",
  yellow: "bg-amber-400",
  red: "bg-red-500",
  grey: "bg-muted-foreground/25",
}

function bkkDateTime(iso: string | null): string {
  if (!iso) return ""
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ""
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(new Date(ms))
    .replace("T", " ")
}

function placeOf(e: Pick<DailyPlanHistoryEmployee, "storeName" | "routeStores">): string {
  const route = (e.routeStores || []).filter(Boolean).join(", ")
  return route || e.storeName || ""
}

export function DailyPlanHistory({ t }: { t: T }) {
  const { lang } = useLang()
  const label = dailyPlanLabelers(t)
  const today = getBangkokTodayDateString()
  const [start, setStart] = useState(() => getBangkokMonthRange().startStr)
  const [end, setEnd] = useState(today)
  const [role, setRole] = useState("all")
  const [storeFilter, setStoreFilter] = useState("")
  const [deptFilter, setDeptFilter] = useState("")
  const [q, setQ] = useState("")
  const [storeOptions, setStoreOptions] = useState<string[]>([])
  const [employees, setEmployees] = useState<DailyPlanHistoryEmployee[]>([])
  const [loading, setLoading] = useState(false)
  const [notReady, setNotReady] = useState(false)
  const [needsStore, setNeedsStore] = useState(false)
  const [tooMany, setTooMany] = useState(false)
  const [truncated, setTruncated] = useState(false)
  const [rangeCapped, setRangeCapped] = useState(false)
  const [attendanceAvailable, setAttendanceAvailable] = useState(true)
  const [skippedNoWindow, setSkippedNoWindow] = useState(0)
  const [error, setError] = useState("")
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "name", dir: "asc" })
  const [openId, setOpenId] = useState<number | null>(null)
  const [detail, setDetail] = useState<DailyPlanHistoryDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const detailReq = useRef(0)

  const load = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const res = await getDailyPlanHistory({ start, end, store: storeFilter })
      if (!res.success) {
        setError(res.message || t("dp_save_fail"))
        return
      }
      setNotReady(!!res.notReady)
      setNeedsStore(!!res.needsStore)
      setTooMany(!!res.tooMany)
      setTruncated(!!res.truncated)
      setRangeCapped(!!res.rangeCapped)
      setAttendanceAvailable(res.attendanceAvailable !== false)
      setSkippedNoWindow(Number(res.skippedNoWindow || 0))
      setStoreOptions(Array.isArray(res.storeOptions) ? res.storeOptions : [])
      setEmployees(Array.isArray(res.employees) ? res.employees : [])
      if (res.rangeCapped && res.start && res.start !== start) setStart(res.start)
      if (res.end && res.end !== end) setEnd(res.end)
    } catch {
      setError(t("dp_save_fail"))
    } finally {
      setLoading(false)
    }
  }, [start, end, storeFilter, t])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    setOpenId(null)
    setDetail(null)
  }, [start, end, storeFilter])

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const dept = deptFilter.trim().toLowerCase()
    return employees.filter((e) => {
      if (role !== "all" && e.roleScope !== role) return false
      if (dept && String(e.position || "").trim().toLowerCase() !== dept) return false
      if (!needle) return true
      const hay = `${e.name} ${e.storeName} ${e.employeeStore} ${(e.routeStores || []).join(" ")}`.toLowerCase()
      return hay.includes(needle)
    })
  }, [employees, role, deptFilter, q])

  const storeAvgRate = useMemo(() => {
    const assigned = employees.reduce((s, e) => s + e.assigned, 0)
    const completed = employees.reduce((s, e) => s + e.completed, 0)
    return assigned > 0 ? Math.round((completed / assigned) * 100) : 0
  }, [employees])

  const summary = useMemo(() => {
    const assigned = filtered.reduce((s, e) => s + e.assigned, 0)
    const completed = filtered.reduce((s, e) => s + e.completed, 0)
    return {
      assigned,
      completed,
      completionRate: assigned > 0 ? Math.round((completed / assigned) * 100) : 0,
      late: filtered.reduce((s, e) => s + e.late, 0),
      missed: filtered.reduce((s, e) => s + e.missed, 0),
      suspicious: filtered.reduce((s, e) => s + e.suspicious, 0),
      actual: filtered.reduce((s, e) => s + e.actualMinutes, 0),
      est: filtered.reduce((s, e) => s + e.estMinutes, 0),
    }
  }, [filtered])

  const rows = useMemo(() => {
    const marked = filtered.map((e) => ({
      ...e,
      belowAverage: e.assigned > 0 && e.completionRate < storeAvgRate,
    }))
    const dir = sort.dir === "asc" ? 1 : -1
    const value = (e: (typeof marked)[number]): string | number => {
      switch (sort.key) {
        case "name":
          return e.name
        case "store":
          return placeOf(e)
        case "assigned":
          return e.assigned
        case "completed":
          return e.completed
        case "rate":
          return e.completionRate
        case "late":
          return e.late
        case "missed":
          return e.missed
        case "suspicious":
          return e.suspicious
        case "days":
          return e.daysWorked
        case "streak":
          return e.missStreak
        case "actual":
          return e.actualMinutes
        default:
          return e.name
      }
    }
    return [...marked].sort((a, b) => {
      const av = value(a)
      const bv = value(b)
      if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir
      return String(av).localeCompare(String(bv)) * dir
    })
  }, [filtered, storeAvgRate, sort])

  const titles = useMemo(() => {
    const out: string[] = []
    const seen = new Set<string>()
    const push = (raw: string | null | undefined) => {
      const s = String(raw || "").trim()
      if (!s || seen.has(s)) return
      seen.add(s)
      out.push(s)
    }
    for (const task of detail?.tasks || []) {
      push(task.title)
      push(dailyPlanItemTitle(task.title, t))
    }
    return out
  }, [detail, t])
  const trText = useTranslatedTextMap(titles, lang, { force: true })

  const toggleSort = (key: SortKey) => {
    setSort((prev) => {
      if (prev.key !== key) return { key, dir: key === "name" || key === "store" ? "asc" : "desc" }
      return { key, dir: prev.dir === "asc" ? "desc" : "asc" }
    })
  }

  const openEmployee = async (employeeId: number) => {
    if (openId === employeeId) {
      setOpenId(null)
      setDetail(null)
      return
    }
    const req = ++detailReq.current
    setOpenId(employeeId)
    setDetail(null)
    setDetailLoading(true)
    try {
      const res = await getDailyPlanHistory({ start, end, store: storeFilter, employeeId })
      if (req !== detailReq.current) return
      setDetail(res.detail || null)
    } finally {
      if (req === detailReq.current) setDetailLoading(false)
    }
  }

  const exportEmployees = () => {
    downloadCsv(
      `daily-plan-history-${start}-${end}.csv`,
      [
        t("dp_col_person"),
        t("dp_col_role"),
        t("dp_col_store"),
        t("dp_filter_dept"),
        t("dp_hist_col_assigned"),
        t("dp_hist_col_completed"),
        t("dp_kpi_rate"),
        t("dp_kpi_late"),
        t("dp_hist_col_missed"),
        t("dp_hist_col_suspicious"),
        t("dp_hist_col_days"),
        t("dp_hist_col_streak"),
        t("dp_actual"),
        t("dp_est"),
        t("dp_hist_below_short"),
      ],
      rows.map((e) => [
        e.name,
        label.role(e.roleScope),
        placeOf(e),
        label.position(e.position),
        String(e.assigned),
        String(e.completed),
        String(e.completionRate),
        String(e.late),
        String(e.missed),
        String(e.suspicious),
        String(e.daysWorked),
        String(e.missStreak),
        String(e.actualMinutes),
        String(e.estMinutes),
        e.belowAverage ? "1" : "0",
      ])
    )
  }

  const exportDetail = () => {
    if (!detail) return
    const who = rows.find((e) => e.employeeId === detail.employeeId)?.name || String(detail.employeeId)
    downloadCsv(
      `daily-plan-history-${who}-${start}-${end}.csv`,
      [
        t("dp_date"),
        t("dp_hist_col_task"),
        t("dp_col_store"),
        t("dp_col_status"),
        t("dp_hist_col_planned"),
        t("dp_hist_col_completed_at"),
        t("dp_est"),
        t("dp_actual"),
        t("dp_hist_col_suspicious"),
      ],
      detail.tasks.map((task) => [
        task.date,
        dailyPlanItemTitle(task.title, t),
        task.storeName,
        label.itemStatus(task.status),
        task.plannedStart ? `${task.plannedNextDay ? "+1 " : ""}${task.plannedStart}` : "",
        bkkDateTime(task.completedAt),
        String(task.estMinutes),
        task.actualMinutes == null ? "" : String(task.actualMinutes),
        task.flags
          .map((flag) => {
            const key =
              flag === "TOO_FAST"
                ? "dp_flag_too_fast"
                : flag === "BULK"
                  ? "dp_flag_bulk"
                  : flag === "OUTSIDE_SHIFT"
                    ? "dp_flag_outside"
                    : flag === "LEFT_OPEN"
                      ? "dp_flag_left_open"
                      : ""
            return key ? t(key) : flag
          })
          .join("|"),
      ])
    )
  }

  const thBtn = (key: SortKey, labelText: string, align: "left" | "right" = "left", hint?: string) => (
    <th className={cn("p-1.5", align === "right" && "text-right")}>
      <button
        type="button"
        className={cn("inline-flex items-center gap-0.5 hover:text-foreground", align === "right" && "ml-auto")}
        onClick={() => toggleSort(key)}
        title={hint}
      >
        {labelText}
        {sort.key === key ? (sort.dir === "asc" ? " ↑" : " ↓") : ""}
      </button>
    </th>
  )

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="h-9 w-40" />
        <span className="text-xs">~</span>
        <Input type="date" value={end} max={today} onChange={(e) => setEnd(e.target.value)} className="h-9 w-40" />
        <div className="flex gap-1">
          {["all", "supervisor", "manager", "staff"].map((r) => (
            <Button
              key={r}
              size="sm"
              variant={role === r ? "default" : "outline"}
              className="h-8 text-xs"
              onClick={() => setRole(r)}
            >
              {r === "all" ? t("dp_all") : label.role(r)}
            </Button>
          ))}
        </div>
        <Button size="sm" variant="ghost" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
        </Button>
        <select
          value={storeFilter}
          onChange={(e) => setStoreFilter(e.target.value)}
          className="h-8 min-w-[10rem] rounded border bg-background px-2 text-xs"
          aria-label={t("dp_filter_store")}
        >
          <option value="">{t("dp_filter_all_stores")}</option>
          {storeOptions.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          className="h-8 rounded border bg-background px-2 text-xs"
          aria-label={t("dp_filter_dept")}
        >
          <option value="">{t("dp_all")}</option>
          {(["service", "kitchen", "office"] as const).map((d) => (
            <option key={d} value={d}>
              {label.position(d)}
            </option>
          ))}
        </select>
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("dp_search_person")}
          className="h-8 w-48"
        />
        <Button size="sm" variant="outline" className="h-8 text-xs" onClick={exportEmployees} disabled={rows.length === 0}>
          <Download className="mr-1 h-3.5 w-3.5" />
          {t("dp_hist_export")}
        </Button>
      </div>

      <p className="text-[11px] text-muted-foreground">{t("dp_hist_flag_legend")}</p>
      <p className="text-[11px] text-muted-foreground">{t("dp_hist_missed_hint")}</p>
      {rangeCapped ? <p className="text-xs text-amber-700">{t("dp_hist_range_capped")}</p> : null}
      {truncated ? <p className="text-xs text-amber-700">{t("dp_hist_truncated")}</p> : null}
      {!attendanceAvailable ? <p className="text-xs text-amber-700">{t("dp_hist_attendance_off")}</p> : null}
      {skippedNoWindow > 0 ? (
        <p className="text-xs text-muted-foreground">{tr(t, "dp_hist_no_window", { n: skippedNoWindow })}</p>
      ) : null}
      {notReady ? <p className="text-sm text-amber-600">{t("dp_not_ready")}</p> : null}
      {error ? <p className="text-sm text-red-600">{error}</p> : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {[
          { label: t("dp_hist_kpi_assigned"), value: String(summary.assigned), sub: `${t("dp_hist_col_completed")} ${summary.completed}` },
          { label: t("dp_kpi_rate"), value: `${summary.completionRate}%`, sub: tr(t, "dp_hist_avg_hint", { n: storeAvgRate }) },
          { label: t("dp_kpi_late"), value: String(summary.late), sub: "", warn: summary.late > 0 },
          { label: t("dp_hist_kpi_missed"), value: String(summary.missed), sub: "", warn: summary.missed > 0 },
          { label: t("dp_hist_kpi_suspicious"), value: String(summary.suspicious), sub: "", warn: summary.suspicious > 0 },
          {
            label: t("dp_kpi_time"),
            value: minutesLabel(summary.actual, t),
            sub: `${t("dp_est")} ${minutesLabel(summary.est, t)}`,
          },
        ].map((k) => (
          <Card key={k.label} className={cn("border-l-4", k.warn ? "border-red-500/50" : "border-blue-500/30")}>
            <CardContent className="p-3">
              <p className="text-xs text-muted-foreground">{k.label}</p>
              <p className="text-xl font-bold tabular-nums">{loading ? "—" : k.value}</p>
              {k.sub ? <p className="text-[11px] text-muted-foreground">{k.sub}</p> : null}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardContent className="p-2">
          {needsStore ? (
            <p className="p-4 text-center text-sm text-muted-foreground">{t("dp_hist_needs_store")}</p>
          ) : tooMany ? (
            <p className="p-4 text-center text-sm text-muted-foreground">{t("dp_hist_too_many")}</p>
          ) : rows.length === 0 ? (
            <p className="p-4 text-center text-sm text-muted-foreground">{loading ? t("loading") : t("dp_hist_empty")}</p>
          ) : (
            <AdminTableScroll>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    {thBtn("name", t("dp_col_person"))}
                    {thBtn("store", t("dp_col_store"))}
                    {thBtn("assigned", t("dp_hist_col_assigned"), "right")}
                    {thBtn("completed", t("dp_hist_col_completed"), "right")}
                    {thBtn("rate", t("dp_kpi_rate"), "right")}
                    {thBtn("late", t("dp_kpi_late"), "right")}
                    {thBtn("missed", t("dp_hist_col_missed"), "right")}
                    {thBtn("suspicious", t("dp_hist_col_suspicious"), "right")}
                    {thBtn("days", t("dp_hist_col_days"), "right")}
                    {thBtn("streak", t("dp_hist_col_streak"), "right", t("dp_hist_streak_hint"))}
                    {thBtn("actual", t("dp_col_time"), "right")}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((e) => {
                    const open = openId === e.employeeId
                    return (
                      <Fragment key={e.employeeId}>
                        <tr
                          className={cn(
                            "cursor-pointer border-b hover:bg-muted/40",
                            e.belowAverage && "bg-amber-50 dark:bg-amber-950/30"
                          )}
                          onClick={() => void openEmployee(e.employeeId)}
                          aria-expanded={open}
                          title={e.belowAverage ? t("dp_hist_below_avg") : undefined}
                        >
                          <td className="p-1.5">
                            <p className="font-medium">{e.name}</p>
                            <p className="text-[10px] text-muted-foreground">
                              {label.role(e.roleScope)}
                              {e.position && e.position !== "all" ? ` · ${label.position(e.position)}` : ""}
                              {e.belowAverage ? ` · ${t("dp_hist_below_short")}` : ""}
                            </p>
                          </td>
                          <td className="p-1.5">{placeOf(e)}</td>
                          <td className="p-1.5 text-right tabular-nums">{e.assigned}</td>
                          <td className="p-1.5 text-right tabular-nums">{e.completed}</td>
                          <td className="p-1.5 text-right tabular-nums">{e.completionRate}%</td>
                          <td className={cn("p-1.5 text-right tabular-nums", e.late > 0 && "font-semibold text-red-600")}>
                            {e.late}
                          </td>
                          <td className={cn("p-1.5 text-right tabular-nums", e.missed > 0 && "font-semibold text-red-600")}>
                            {e.missed}
                          </td>
                          <td className={cn("p-1.5 text-right tabular-nums", e.suspicious > 0 && "font-semibold text-orange-700")}>
                            {e.suspicious}
                          </td>
                          <td className="p-1.5 text-right tabular-nums">{e.daysWorked}</td>
                          <td className="p-1.5 text-right tabular-nums">{e.missStreak}</td>
                          <td className="p-1.5 text-right tabular-nums">
                            {minutesLabel(e.actualMinutes, t)} / {minutesLabel(e.estMinutes, t)}
                          </td>
                        </tr>
                        {open ? (
                          <tr key={`${e.employeeId}-detail`} className="border-b bg-muted/20">
                            <td colSpan={11} className="p-3">
                              {detailLoading ? (
                                <p className="text-xs text-muted-foreground">{t("loading")}</p>
                              ) : detail && detail.employeeId === e.employeeId ? (
                                <div className="space-y-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="text-xs font-semibold">{t("dp_hist_heatmap")}</p>
                                    <Button size="sm" variant="outline" className="h-7 text-xs" onClick={exportDetail}>
                                      <Download className="mr-1 h-3.5 w-3.5" />
                                      {t("dp_hist_export_detail")}
                                    </Button>
                                  </div>
                                  <div className="flex flex-wrap gap-1">
                                    {detail.days.map((day) => (
                                      <span
                                        key={day.date}
                                        title={`${day.date} ${day.completed}/${day.assigned}`}
                                        className={cn("h-7 w-7 rounded-sm", HEAT[day.status])}
                                      />
                                    ))}
                                  </div>
                                  <div className="flex flex-wrap gap-3 text-[10px] text-muted-foreground">
                                    {(
                                      [
                                        ["green", "dp_hist_legend_green"],
                                        ["yellow", "dp_hist_legend_yellow"],
                                        ["red", "dp_hist_legend_red"],
                                        ["grey", "dp_hist_legend_grey"],
                                      ] as const
                                    ).map(([status, key]) => (
                                      <span key={status} className="inline-flex items-center gap-1">
                                        <span className={cn("h-3 w-3 rounded-sm", HEAT[status])} />
                                        {t(key)}
                                      </span>
                                    ))}
                                  </div>
                                  <p className="text-xs font-semibold">{t("dp_hist_tasks")}</p>
                                  <div className="max-h-80 overflow-auto">
                                    <table className="w-full text-xs">
                                      <thead>
                                        <tr className="border-b text-left text-muted-foreground">
                                          <th className="p-1">{t("dp_date")}</th>
                                          <th className="p-1">{t("dp_hist_col_task")}</th>
                                          <th className="p-1">{t("dp_col_status")}</th>
                                          <th className="p-1">{t("dp_hist_col_planned")}</th>
                                          <th className="p-1">{t("dp_hist_col_completed_at")}</th>
                                          <th className="p-1 text-right">{t("dp_col_time")}</th>
                                          <th className="p-1">{t("dp_hist_col_suspicious")}</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {detail.tasks.map((task) => (
                                          <tr key={task.id} className="border-b">
                                            <td className="p-1 whitespace-nowrap">{task.date}</td>
                                            <td className="max-w-[240px] p-1">
                                              <TranslatedWithOriginal
                                                original={dailyPlanItemTitle(task.title, t)}
                                                translated={trText(dailyPlanItemTitle(task.title, t))}
                                              />
                                            </td>
                                            <td className="p-1">{label.itemStatus(task.status)}</td>
                                            <td className="p-1 whitespace-nowrap">
                                              {task.plannedStart
                                                ? `${task.plannedNextDay ? "+1 " : ""}${task.plannedStart}`
                                                : "—"}
                                            </td>
                                            <td className="p-1 whitespace-nowrap">{bkkDateTime(task.completedAt) || "—"}</td>
                                            <td className="p-1 text-right tabular-nums">
                                              {task.actualMinutes == null ? "—" : minutesLabel(task.actualMinutes, t)} /{" "}
                                              {minutesLabel(task.estMinutes, t)}
                                            </td>
                                            <td className="p-1">
                                              <DailyPlanFlagBadges flags={task.flags} t={t} />
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              ) : (
                                <p className="text-xs text-muted-foreground">{t("dp_hist_empty")}</p>
                              )}
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </AdminTableScroll>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
