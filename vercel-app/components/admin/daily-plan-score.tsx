"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Download, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { AdminTableScroll } from "@/components/erp/admin-responsive-list"
import { cn } from "@/lib/utils"
import {
  getDailyPlanScoreSummary,
  type DailyPlanScorePerson,
} from "@/lib/api-client"
import { getBangkokTodayDateString } from "@/lib/bangkok-time"
import { dailyPlanLabelers, minutesLabel } from "@/lib/daily-plan-i18n"

type T = (k: string) => string

function monthStart(ymd: string): string {
  return `${ymd.slice(0, 7)}-01`
}

function csvEscape(v: string | number): string {
  const s = String(v ?? "")
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

export function DailyPlanScore({ t }: { t: T }) {
  const label = dailyPlanLabelers(t)
  const today = getBangkokTodayDateString()
  const [start, setStart] = useState(() => monthStart(today))
  const [end, setEnd] = useState(today)
  const [role, setRole] = useState("all")
  const [storeFilter, setStoreFilter] = useState("")
  const [deptFilter, setDeptFilter] = useState("")
  const [q, setQ] = useState("")
  const [people, setPeople] = useState<DailyPlanScorePerson[]>([])
  const [kpi, setKpi] = useState<DailyPlanScoreSummaryResponseKpi | null>(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await getDailyPlanScoreSummary(start, end)
      setPeople(Array.isArray(res.people) ? res.people : [])
      setKpi(res.kpi || null)
    } finally {
      setLoading(false)
    }
  }, [start, end])

  useEffect(() => {
    void load()
  }, [load])

  const storeOptions = useMemo(() => {
    const set = new Set<string>()
    for (const p of people) {
      const s = (p.storeName || "").trim()
      if (s) set.add(s)
    }
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [people])

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const storeNeedle = storeFilter.trim().toLowerCase()
    const dept = deptFilter.trim().toLowerCase()
    return people
      .filter((r) => role === "all" || r.roleScope === role)
      .filter((r) => !storeNeedle || (r.storeName || "").trim().toLowerCase() === storeNeedle)
      .filter((r) => !dept || String(r.position || "").trim().toLowerCase() === dept)
      .filter((r) => {
        if (!needle) return true
        return `${r.employeeName} ${r.storeName}`.toLowerCase().includes(needle)
      })
  }, [people, role, storeFilter, deptFilter, q])

  const viewKpi = useMemo(() => {
    const assigned = filtered.reduce((s, r) => s + r.eligible, 0)
    const done = filtered.reduce((s, r) => s + r.done, 0)
    const withWork = filtered.filter((r) => r.eligible > 0)
    return {
      people: filtered.length,
      assigned,
      doneRate: assigned > 0 ? Math.round((done / assigned) * 100) : 0,
      late: filtered.reduce((s, r) => s + r.late, 0),
      notDone: filtered.reduce((s, r) => s + r.notDone, 0),
      suspicious: filtered.reduce((s, r) => s + r.suspicious, 0),
      avgScore:
        withWork.length > 0 ? Math.round(withWork.reduce((s, r) => s + r.score, 0) / withWork.length) : 0,
      estMinutes: kpi?.estMinutes ?? 0,
      actualMinutes: kpi?.actualMinutes ?? 0,
    }
  }, [filtered, kpi])

  const exportCsv = () => {
    const header = [
      "employee",
      "store",
      "role",
      "position",
      "planDays",
      "assigned",
      "done",
      "doneRate",
      "late",
      "notDone",
      "suspicious",
      "score",
      "grade",
    ]
    const lines = [header.join(",")]
    for (const r of filtered) {
      lines.push(
        [
          r.employeeName,
          r.storeName,
          r.roleScope,
          r.position,
          r.planDays,
          r.eligible,
          r.done,
          r.doneRate,
          r.late,
          r.notDone,
          r.suspicious,
          r.score,
          r.grade,
        ]
          .map(csvEscape)
          .join(",")
      )
    }
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `daily-plan-score_${start}_${end}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{t("dp_score_hint")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="h-9 w-40" />
        <span className="text-xs text-muted-foreground">~</span>
        <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className="h-9 w-40" />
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
        <Button size="sm" variant="ghost" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
        </Button>
        <Button size="sm" variant="outline" className="h-8 gap-1 text-xs" onClick={exportCsv} disabled={filtered.length === 0}>
          <Download className="h-3.5 w-3.5" />
          CSV
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: t("dp_score_kpi_people"), value: `${viewKpi.people}` },
          { label: t("dp_score_kpi_assigned"), value: `${viewKpi.assigned}` },
          { label: t("dp_kpi_rate"), value: `${viewKpi.doneRate}%` },
          { label: t("dp_kpi_late"), value: `${viewKpi.late}`, warn: viewKpi.late > 0 },
          { label: t("dp_score_kpi_not_done"), value: `${viewKpi.notDone}`, warn: viewKpi.notDone > 0 },
          { label: t("dp_score_kpi_avg"), value: `${viewKpi.avgScore}` },
        ].map((c) => (
          <Card key={c.label}>
            <CardContent className="p-3">
              <div className="text-xs text-muted-foreground">{c.label}</div>
              <div className={cn("text-xl font-semibold", c.warn && "text-amber-600")}>{c.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {t("dp_kpi_time")}: {minutesLabel(viewKpi.actualMinutes, t)} / {t("dp_est")}{" "}
        {minutesLabel(viewKpi.estMinutes, t)} · {t("dp_score_kpi_suspicious")}: {viewKpi.suspicious}
      </p>

      <AdminTableScroll>
        <table className="w-full min-w-[56rem] text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="p-2">{t("dp_col_person")}</th>
              <th className="p-2">{t("dp_filter_store")}</th>
              <th className="p-2">{t("dp_col_role")}</th>
              <th className="p-2 text-right">{t("dp_score_col_days")}</th>
              <th className="p-2 text-right">{t("dp_score_kpi_assigned")}</th>
              <th className="p-2 text-right">{t("dp_item_done")}</th>
              <th className="p-2 text-right">%</th>
              <th className="p-2 text-right">{t("dp_kpi_late")}</th>
              <th className="p-2 text-right">{t("dp_score_kpi_not_done")}</th>
              <th className="p-2 text-right">{t("dp_score_col_score")}</th>
              <th className="p-2 text-center">{t("dp_score_col_grade")}</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={11} className="p-4 text-center text-muted-foreground">
                  {loading ? t("dp_loading") : t("dp_score_empty")}
                </td>
              </tr>
            ) : (
              filtered.map((r) => (
                <tr
                  key={r.employeeId}
                  className={cn("border-b", r.belowStoreAvg && "bg-amber-50/80 dark:bg-amber-950/30")}
                >
                  <td className="p-2 font-medium">{r.employeeName}</td>
                  <td className="p-2">{r.storeName}</td>
                  <td className="p-2">
                    {label.role(r.roleScope)}
                    {r.position ? ` · ${label.position(r.position)}` : ""}
                  </td>
                  <td className="p-2 text-right tabular-nums">{r.planDays}</td>
                  <td className="p-2 text-right tabular-nums">{r.eligible}</td>
                  <td className="p-2 text-right tabular-nums">{r.done}</td>
                  <td className="p-2 text-right tabular-nums">{r.doneRate}%</td>
                  <td className="p-2 text-right tabular-nums">{r.late}</td>
                  <td className="p-2 text-right tabular-nums">{r.notDone}</td>
                  <td className="p-2 text-right tabular-nums font-semibold">{r.score}</td>
                  <td className="p-2 text-center font-semibold">{r.grade}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </AdminTableScroll>
    </div>
  )
}

type DailyPlanScoreSummaryResponseKpi = {
  people: number
  assigned: number
  doneRate: number
  late: number
  notDone: number
  suspicious: number
  avgScore: number
  estMinutes: number
  actualMinutes: number
}
