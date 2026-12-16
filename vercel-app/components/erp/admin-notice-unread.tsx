"use client"

import * as React from "react"
import { ChevronDown, ChevronRight, UserX } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { useAuth } from "@/lib/auth-context"
import { useLang } from "@/lib/lang-context"
import { useT } from "@/lib/i18n"
import {
  applyNoticeUnreadAllowanceExclusion,
  getNoticeOptions,
  getNoticeReaderStats,
  getNoticeUnreadAllowanceSettings,
  getNoticeUnreadForEmployee,
  listNoticeUnreadAllowanceExclusions,
  saveNoticeUnreadAllowanceSettings,
  type NoticeReaderStatsRow,
  type NoticeUnreadDetailItem,
} from "@/lib/api-client"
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
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { bangkokInclusivePeriod, bangkokTodayYmd } from "@/lib/bangkok-date"
import { useTranslatedTextMap } from "@/lib/use-ui-translate"
import { TranslatedWithOriginal } from "@/components/erp/translated-with-original"
import { cn } from "@/lib/utils"

function empKey(store: string, name: string) {
  return `${store}|${name}`
}

function defaultPayrollMonth(): string {
  return bangkokTodayYmd().slice(0, 7)
}

function UnreadFilterField({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <span className="text-xs font-medium leading-4 text-muted-foreground">{label}</span>
      {children}
    </div>
  )
}

export function AdminNoticeUnread() {
  const { auth } = useAuth()
  const { lang } = useLang()
  const t = useT(lang)

  const defaultRange = React.useMemo(() => bangkokInclusivePeriod(bangkokTodayYmd(), 30), [])
  const [statsStart, setStatsStart] = React.useState(defaultRange.startYmd)
  const [statsEnd, setStatsEnd] = React.useState(defaultRange.endYmd)
  const [statsType, setStatsType] = React.useState<"all" | "notice" | "order">("notice")
  const [statsStore, setStatsStore] = React.useState<string>("")
  const [statsStoreList, setStatsStoreList] = React.useState<string[]>([])
  const [statsMinMissed, setStatsMinMissed] = React.useState(1)
  /** 발송 후 N일 이상 미확인만 (0=제한 없음, 기본 3일) — 정책 로드 후 동기화 */
  const [minUnreadDays, setMinUnreadDays] = React.useState(3)
  const [penaltyMode, setPenaltyMode] = React.useState<"manual" | "auto">("auto")
  const [policyLoading, setPolicyLoading] = React.useState(false)
  const [policySaving, setPolicySaving] = React.useState(false)
  const [statsItems, setStatsItems] = React.useState<NoticeReaderStatsRow[]>([])
  const [statsLoading, setStatsLoading] = React.useState(false)
  const [statsTruncated, setStatsTruncated] = React.useState(false)
  const [statsNoticeCount, setStatsNoticeCount] = React.useState(0)
  const roleLower = String(auth?.role || "").toLowerCase()
  const isOffice =
    roleLower.includes("director") ||
    roleLower.includes("secretary") ||
    roleLower.includes("officer") ||
    roleLower.includes("accounting") ||
    roleLower.includes("회계")

  const [selected, setSelected] = React.useState<Set<string>>(() => new Set())
  const [expanded, setExpanded] = React.useState<Set<string>>(() => new Set())
  const [detailByKey, setDetailByKey] = React.useState<
    Record<string, { loading: boolean; items: NoticeUnreadDetailItem[]; error?: string }>
  >({})

  const noticeTitles = React.useMemo(() => {
    const out: string[] = []
    const seen = new Set<string>()
    for (const d of Object.values(detailByKey)) {
      for (const n of d.items || []) {
        const t0 = String(n.title || "").trim()
        if (!t0 || seen.has(t0)) continue
        seen.add(t0)
        out.push(t0)
      }
    }
    return out
  }, [detailByKey])
  const trNotice = useTranslatedTextMap(noticeTitles, lang, { force: true })

  const [payrollMonth, setPayrollMonth] = React.useState(defaultPayrollMonth)
  const [excludedKeys, setExcludedKeys] = React.useState<Set<string>>(() => new Set())
  const [confirmOpen, setConfirmOpen] = React.useState(false)
  const [confirmMode, setConfirmMode] = React.useState<"apply" | "remove">("apply")
  const [applying, setApplying] = React.useState(false)
  const [actionMsg, setActionMsg] = React.useState("")

  const loadStores = React.useCallback(() => {
    if (!auth?.store) return
    const isOffice = auth.role === "director" || auth.role === "secretary" || auth.role === "officer"
    getNoticeOptions()
      .then((r) => {
        const allLabel = t("noticeFilterAll")
        const list = isOffice ? r.stores || [] : [auth.store!]
        setStatsStoreList([allLabel, ...list].filter(Boolean))
        if (!isOffice) {
          setStatsStore((prev) => (prev && prev !== allLabel ? prev : auth.store!))
        } else if (!statsStore) {
          setStatsStore(allLabel)
        }
      })
      .catch(() => {
        if (auth?.store) setStatsStoreList([t("noticeFilterAll"), auth.store])
      })
  }, [auth?.store, auth?.role, auth, t, statsStore])

  React.useEffect(() => {
    loadStores()
  }, [loadStores])

  const loadPolicy = React.useCallback(async () => {
    setPolicyLoading(true)
    try {
      const res = await getNoticeUnreadAllowanceSettings()
      if (res.settings) {
        setPenaltyMode(res.settings.mode === "manual" ? "manual" : "auto")
        setMinUnreadDays(Math.max(0, Math.min(90, Number(res.settings.minUnreadDays) || 3)))
        setStatsMinMissed(Math.max(1, Math.min(100, Number(res.settings.minMissed) || 1)))
      }
    } catch {
      /* keep defaults: auto / 3일 */
    } finally {
      setPolicyLoading(false)
    }
  }, [])

  React.useEffect(() => {
    void loadPolicy()
  }, [loadPolicy])

  const loadExclusions = React.useCallback(async (month: string) => {
    try {
      const res = await listNoticeUnreadAllowanceExclusions({ payrollMonth: month })
      const set = new Set<string>()
      for (const row of res.items || []) {
        const s = String(row.store || "").trim()
        const n = String(row.name || "").trim()
        if (s && n) set.add(empKey(s, n))
      }
      setExcludedKeys(set)
    } catch {
      setExcludedKeys(new Set())
    }
  }, [])

  React.useEffect(() => {
    void loadExclusions(payrollMonth)
  }, [payrollMonth, loadExclusions])

  const runReaderStats = React.useCallback(async () => {
    setStatsLoading(true)
    setActionMsg("")
    const allL = t("noticeFilterAll")
    const storeParam =
      !statsStore || statsStore === allL || statsStore === "All" ? undefined : statsStore
    const minM = Math.max(1, Math.min(100, Math.floor(statsMinMissed) || 1))
    setStatsMinMissed(minM)
    try {
      const res = await getNoticeReaderStats({
        startDate: statsStart,
        endDate: statsEnd,
        store: storeParam,
        searchType: statsType,
        minMissed: minM,
        minUnreadDays,
      })
      if (!res.success && res.message) {
        setStatsItems([])
        setStatsTruncated(false)
        setStatsNoticeCount(0)
        setActionMsg(res.message)
        return
      }
      setStatsItems(res.items)
      setStatsTruncated(res.truncated)
      setStatsNoticeCount(res.noticeInRange)
      setSelected(new Set())
      setExpanded(new Set())
      setDetailByKey({})
    } catch (e) {
      setStatsItems([])
      setActionMsg(e instanceof Error ? e.message : String(e))
    } finally {
      setStatsLoading(false)
    }
  }, [statsStart, statsEnd, statsType, statsStore, statsMinMissed, minUnreadDays, t])

  const toggleExpand = React.useCallback(
    async (row: NoticeReaderStatsRow) => {
      const key = empKey(row.store, row.name)
      const willOpen = !expanded.has(key)
      setExpanded((prev) => {
        const next = new Set(prev)
        if (next.has(key)) next.delete(key)
        else next.add(key)
        return next
      })
      if (!willOpen) return
      if (detailByKey[key] != null && !detailByKey[key].loading) return
      setDetailByKey((prev) => ({ ...prev, [key]: { loading: true, items: [] } }))
      try {
        const res = await getNoticeUnreadForEmployee({
          store: row.store,
          name: row.name,
          startDate: statsStart,
          endDate: statsEnd,
          searchType: statsType,
          minUnreadDays,
        })
        setDetailByKey((prev) => ({
          ...prev,
          [key]: {
            loading: false,
            items: res.items,
            error: res.success ? undefined : res.message,
          },
        }))
      } catch (e) {
        setDetailByKey((prev) => ({
          ...prev,
          [key]: {
            loading: false,
            items: [],
            error: e instanceof Error ? e.message : String(e),
          },
        }))
      }
    },
    [detailByKey, expanded, statsStart, statsEnd, statsType, minUnreadDays]
  )

  const toggleSelect = (row: NoticeReaderStatsRow, checked: boolean) => {
    const key = empKey(row.store, row.name)
    setSelected((prev) => {
      const next = new Set(prev)
      if (checked) next.add(key)
      else next.delete(key)
      return next
    })
  }

  const toggleSelectAll = (checked: boolean) => {
    if (!checked) {
      setSelected(new Set())
      return
    }
    setSelected(new Set(statsItems.map((r) => empKey(r.store, r.name))))
  }

  const selectedRows = statsItems.filter((r) => selected.has(empKey(r.store, r.name)))

  const openConfirm = (mode: "apply" | "remove") => {
    if (selectedRows.length === 0) return
    setConfirmMode(mode)
    setConfirmOpen(true)
  }

  const savePenaltyMode = async (next: "manual" | "auto") => {
    if (!isOffice) {
      setPenaltyMode(next)
      return
    }
    setPolicySaving(true)
    setActionMsg("")
    try {
      const res = await saveNoticeUnreadAllowanceSettings({
        mode: next,
        minUnreadDays,
        minMissed: statsMinMissed,
        syncMonth: next === "auto" ? payrollMonth : undefined,
      })
      if (!res.success) {
        setActionMsg(res.message || t("noticeUnreadPenaltyFail"))
        return
      }
      setPenaltyMode(res.settings?.mode === "manual" ? "manual" : "auto")
      let msg = t("noticeUnreadModeSaved")
      if (res.sync && !res.sync.skipped) {
        msg += ` (${t("noticeUnreadAutoSyncDone")
          .replace("{applied}", String(res.sync.applied ?? 0))
          .replace("{removed}", String(res.sync.removed ?? 0))})`
        await loadExclusions(payrollMonth)
      }
      setActionMsg(msg)
    } catch (e) {
      setActionMsg(e instanceof Error ? e.message : String(e))
    } finally {
      setPolicySaving(false)
    }
  }

  const runAutoSync = async () => {
    setPolicySaving(true)
    setActionMsg("")
    try {
      const res = await saveNoticeUnreadAllowanceSettings({
        syncOnly: true,
        syncMonth: payrollMonth,
      })
      if (!res.success) {
        setActionMsg(res.message || t("noticeUnreadPenaltyFail"))
        return
      }
      const sync = res.sync
      if (sync?.skipped) {
        setActionMsg(
          sync.reason === "manual_mode"
            ? t("noticeUnreadModeHintManual")
            : `${t("noticeUnreadPenaltyFail")} (${sync.reason || ""})`
        )
      } else {
        setActionMsg(
          t("noticeUnreadAutoSyncDone")
            .replace("{applied}", String(sync?.applied ?? 0))
            .replace("{removed}", String(sync?.removed ?? 0))
        )
        await loadExclusions(payrollMonth)
      }
    } catch (e) {
      setActionMsg(e instanceof Error ? e.message : String(e))
    } finally {
      setPolicySaving(false)
    }
  }

  const runExclusion = async () => {
    setApplying(true)
    setActionMsg("")
    try {
      const employees = selectedRows.map((r) => {
        const key = empKey(r.store, r.name)
        const detail = detailByKey[key]?.items
        return {
          store: r.store,
          name: r.name,
          missedCount: r.missed,
          noticeIds: detail?.map((d) => d.id),
        }
      })
      const res = await applyNoticeUnreadAllowanceExclusion({
        action: confirmMode,
        payrollMonth,
        periodStart: statsStart,
        periodEnd: statsEnd,
        employees,
      })
      setActionMsg(res.message || (res.success ? t("noticeUnreadPenaltyDone") : t("noticeUnreadPenaltyFail")))
      if (res.success) {
        setConfirmOpen(false)
        await loadExclusions(payrollMonth)
      }
    } catch (e) {
      setActionMsg(e instanceof Error ? e.message : String(e))
    } finally {
      setApplying(false)
    }
  }

  const exportCsv = () => {
    if (statsItems.length === 0) return
    const header = [
      t("noticeReaderStatsColStore"),
      t("noticeReaderStatsColName"),
      t("noticeReaderStatsColJob"),
      t("noticeReaderStatsColTarget"),
      t("noticeReaderStatsColOk"),
      t("noticeReaderStatsColMiss"),
      t("noticeReaderStatsColRate"),
      t("noticeUnreadExcludedCol"),
    ]
    const rows = statsItems.map((row) => {
      const key = empKey(row.store, row.name)
      return [
        row.store,
        row.name,
        row.job,
        row.targeted,
        row.confirmed,
        row.missed,
        `${row.missRate}%`,
        excludedKeys.has(key) ? "Y" : "",
      ]
        .map((c) => `"${String(c).replace(/"/g, '""')}"`)
        .join(",")
    })
    const csv = [header.map((h) => `"${h}"`).join(","), ...rows].join("\n")
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `notice-unread-${statsStart}-${statsEnd}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const allSelected = statsItems.length > 0 && selected.size === statsItems.length

  return (
    <div className="space-y-4">
      <div className="rounded-lg border bg-card p-4 space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <UserX className="h-4 w-4 text-warning" aria-hidden />
            {t("noticeUnreadTabTitle")}
          </h2>
          <p className="text-xs text-muted-foreground mt-1">{t("noticeUnreadTabDesc")}</p>
        </div>

        <div className="flex flex-col gap-3 rounded-md border border-border/70 bg-muted/30 px-3 py-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-end">
              <UnreadFilterField label={t("noticeUnreadModeLabel")} className="w-full sm:w-56">
                <Select
                  value={penaltyMode}
                  onValueChange={(v) => void savePenaltyMode(v === "manual" ? "manual" : "auto")}
                  disabled={policyLoading || policySaving || !isOffice}
                >
                  <SelectTrigger className="h-9 w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">{t("noticeUnreadModeAuto")}</SelectItem>
                    <SelectItem value="manual">{t("noticeUnreadModeManual")}</SelectItem>
                  </SelectContent>
                </Select>
              </UnreadFilterField>
              <UnreadFilterField label={t("noticeUnreadPolicyDaysLabel")} className="w-full sm:w-44">
                <Select
                  value={String(minUnreadDays)}
                  onValueChange={(v) => {
                    const next = Math.max(0, Math.floor(Number(v) || 0))
                    setMinUnreadDays(next)
                    if (!isOffice) return
                    setPolicySaving(true)
                    void saveNoticeUnreadAllowanceSettings({
                      minUnreadDays: next,
                      syncMonth: penaltyMode === "auto" ? payrollMonth : undefined,
                    })
                      .then((res) => {
                        if (!res.success) {
                          setActionMsg(res.message || t("noticeUnreadPenaltyFail"))
                          return
                        }
                        setActionMsg(
                          t("noticeUnreadPolicyDaysSaved").replace("{days}", String(next))
                        )
                        if (res.sync && !res.sync.skipped) {
                          void loadExclusions(payrollMonth)
                        }
                      })
                      .catch((e) =>
                        setActionMsg(e instanceof Error ? e.message : String(e))
                      )
                      .finally(() => setPolicySaving(false))
                  }}
                  disabled={policyLoading || policySaving || !isOffice}
                >
                  <SelectTrigger className="h-9 w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">{t("noticeUnreadMinDaysNone")}</SelectItem>
                    <SelectItem value="1">{t("noticeUnreadMinDays1")}</SelectItem>
                    <SelectItem value="3">{t("noticeUnreadMinDays3")}</SelectItem>
                    <SelectItem value="5">{t("noticeUnreadMinDays5")}</SelectItem>
                    <SelectItem value="7">{t("noticeUnreadMinDays7")}</SelectItem>
                    <SelectItem value="14">{t("noticeUnreadMinDays14")}</SelectItem>
                  </SelectContent>
                </Select>
              </UnreadFilterField>
            </div>
            <p className="text-[11px] leading-snug text-muted-foreground sm:max-w-md sm:text-right">
              {penaltyMode === "auto" ? t("noticeUnreadModeHintAuto") : t("noticeUnreadModeHintManual")}
            </p>
          </div>
          <p className="text-[11px] text-muted-foreground">{t("noticeUnreadPolicyDaysHint")}</p>
        </div>

        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 xl:grid-cols-12">
          <UnreadFilterField
            label={t("noticeReaderStatsRangeHint")}
            className="sm:col-span-2 xl:col-span-4"
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <Input
                type="date"
                value={statsStart}
                onChange={(e) => setStatsStart(e.target.value)}
                className="date-input-compact date-input-mobile-shrink h-9 min-w-0 flex-1 text-xs"
                style={{ minWidth: 0, maxWidth: "none" }}
              />
              <span className="shrink-0 text-xs text-muted-foreground">~</span>
              <Input
                type="date"
                value={statsEnd}
                onChange={(e) => setStatsEnd(e.target.value)}
                className="date-input-compact date-input-mobile-shrink h-9 min-w-0 flex-1 text-xs"
                style={{ minWidth: 0, maxWidth: "none" }}
              />
            </div>
          </UnreadFilterField>
          <UnreadFilterField label={t("stockFilterStore") || t("store")} className="xl:col-span-2">
            <Select value={statsStore || t("noticeFilterAll")} onValueChange={setStatsStore}>
              <SelectTrigger className="h-9 w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(statsStoreList.length === 0 ? [t("noticeFilterAll")] : statsStoreList).map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </UnreadFilterField>
          <UnreadFilterField label={t("noticeReaderStatsTypeLabel")} className="xl:col-span-2">
            <Select
              value={statsType}
              onValueChange={(v) => setStatsType(v as "all" | "notice" | "order")}
            >
              <SelectTrigger className="h-9 w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("noticeReaderStatsTypeAll")}</SelectItem>
                <SelectItem value="notice">{t("noticeReaderStatsTypeNotice")}</SelectItem>
                <SelectItem value="order">{t("noticeReaderStatsTypeOrder")}</SelectItem>
              </SelectContent>
            </Select>
          </UnreadFilterField>
          <UnreadFilterField label={t("noticeUnreadMinDaysLabel")} className="xl:col-span-2">
            <Select
              value={String(minUnreadDays)}
              onValueChange={(v) => setMinUnreadDays(Math.max(0, Math.floor(Number(v) || 0)))}
            >
              <SelectTrigger className="h-9 w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0">{t("noticeUnreadMinDaysNone")}</SelectItem>
                <SelectItem value="1">{t("noticeUnreadMinDays1")}</SelectItem>
                <SelectItem value="3">{t("noticeUnreadMinDays3")}</SelectItem>
                <SelectItem value="5">{t("noticeUnreadMinDays5")}</SelectItem>
                <SelectItem value="7">{t("noticeUnreadMinDays7")}</SelectItem>
                <SelectItem value="14">{t("noticeUnreadMinDays14")}</SelectItem>
              </SelectContent>
            </Select>
          </UnreadFilterField>
          <UnreadFilterField label={t("noticeReaderStatsMinMiss")} className="xl:col-span-2">
            <Input
              type="number"
              min={1}
              max={99}
              value={statsMinMissed}
              onChange={(e) =>
                setStatsMinMissed(Math.max(1, Math.min(99, Math.floor(Number(e.target.value) || 1))))
              }
              className="h-9 w-full text-xs"
            />
          </UnreadFilterField>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" className="h-9" onClick={runReaderStats} disabled={statsLoading}>
            {statsLoading ? t("loading") : t("noticeReaderStatsRun")}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-9"
            onClick={exportCsv}
            disabled={statsLoading || statsItems.length === 0}
          >
            {t("noticeExportCsv")}
          </Button>
          {statsNoticeCount > 0 && !statsLoading ? (
            <p className="text-xs text-muted-foreground sm:ml-auto">
              {t("noticeCountPrefix")} {statsNoticeCount} {t("noticeCountSuffix")}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-3 rounded-md border bg-muted/40 px-3 py-3 sm:flex-row sm:items-end sm:justify-between">
          <UnreadFilterField label={t("noticeUnreadPayrollMonth")} className="w-full sm:w-44">
            <Input
              type="month"
              value={payrollMonth}
              onChange={(e) => setPayrollMonth(e.target.value.slice(0, 7))}
              className="h-9 w-full text-xs"
            />
          </UnreadFilterField>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs tabular-nums text-muted-foreground">
              {t("noticeUnreadSelectedCount")} {selectedRows.length}
            </span>
            {penaltyMode === "auto" && isOffice ? (
              <Button
                type="button"
                variant="secondary"
                className="h-9"
                disabled={policySaving || applying}
                onClick={() => void runAutoSync()}
              >
                {policySaving ? t("loading") : t("noticeUnreadAutoSyncBtn")}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="destructive"
              className="h-9"
              disabled={selectedRows.length === 0 || applying}
              onClick={() => openConfirm("apply")}
            >
              {t("noticeUnreadPenaltyApply")}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-9 bg-background"
              disabled={selectedRows.length === 0 || applying}
              onClick={() => openConfirm("remove")}
            >
              {t("noticeUnreadPenaltyRemove")}
            </Button>
          </div>
        </div>

        {actionMsg ? <p className="text-xs text-muted-foreground">{actionMsg}</p> : null}
        {statsTruncated ? (
          <p className="text-xs text-amber-600 dark:text-amber-500">
            {t("noticeReaderStatsTruncated")}
          </p>
        ) : null}
        {excludedKeys.size > 0 ? (
          <p className="text-[11px] text-muted-foreground">
            <span
              className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm align-middle"
              style={{ background: "hsl(0 72% 51% / 0.35)" }}
              aria-hidden
            />
            {t("noticeUnreadExcludedRowLegend")}
          </p>
        ) : null}
      </div>

      <div className="overflow-auto border rounded-md min-h-[16rem]">
        {statsLoading ? (
          <div className="py-12 text-center text-sm text-muted-foreground">{t("loading")}</div>
        ) : statsItems.length === 0 ? (
          <div className="py-12 px-2 text-center text-sm text-muted-foreground">
            {t("noticeReaderStatsEmpty")}
          </div>
        ) : (
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 bg-muted/90 backdrop-blur z-[1]">
              <tr className="border-b">
                <th className="p-2 w-8">
                  <Checkbox
                    checked={allSelected}
                    onCheckedChange={(v) => toggleSelectAll(v === true)}
                    aria-label="select all"
                  />
                </th>
                <th className="p-2 w-8" />
                <th className="p-2 text-left font-medium">{t("noticeReaderStatsColStore")}</th>
                <th className="p-2 text-left font-medium">{t("noticeReaderStatsColName")}</th>
                <th className="p-2 text-left font-medium hidden sm:table-cell">
                  {t("noticeReaderStatsColJob")}
                </th>
                <th className="p-2 text-right font-medium tabular-nums">
                  {t("noticeReaderStatsColTarget")}
                </th>
                <th className="p-2 text-right font-medium tabular-nums text-[hsl(152,60%,42%)]">
                  {t("noticeReaderStatsColOk")}
                </th>
                <th className="p-2 text-right font-medium tabular-nums text-[hsl(38,92%,50%)]">
                  {t("noticeReaderStatsColMiss")}
                </th>
                <th className="p-2 text-right font-medium tabular-nums w-16">
                  {t("noticeReaderStatsColRate")}
                </th>
                <th className="p-2 text-left font-medium">{t("noticeUnreadExcludedCol")}</th>
              </tr>
            </thead>
            <tbody>
              {statsItems.map((row) => {
                const key = empKey(row.store, row.name)
                const isOpen = expanded.has(key)
                const detail = detailByKey[key]
                const isExcluded = excludedKeys.has(key)
                return (
                  <React.Fragment key={key}>
                    <tr
                      className={cn(
                        "border-b border-border/60",
                        isExcluded
                          ? "bg-[hsl(0_72%_96%)] text-[hsl(0_55%_28%)] hover:bg-[hsl(0_72%_93%)] dark:bg-[hsl(0_40%_16%)] dark:text-[hsl(0_70%_88%)] dark:hover:bg-[hsl(0_40%_20%)]"
                          : "hover:bg-muted/40"
                      )}
                    >
                      <td className="p-2">
                        <Checkbox
                          checked={selected.has(key)}
                          onCheckedChange={(v) => toggleSelect(row, v === true)}
                          aria-label={`select ${row.name}`}
                        />
                      </td>
                      <td className="p-2">
                        <button
                          type="button"
                          className="p-0.5 rounded hover:bg-muted"
                          onClick={() => void toggleExpand(row)}
                          aria-expanded={isOpen}
                        >
                          {isOpen ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </td>
                      <td className="p-2 max-w-[7rem] truncate" title={row.store}>
                        {row.store}
                      </td>
                      <td className="p-2 max-w-[6rem] truncate font-medium" title={row.name}>
                        {row.name}
                      </td>
                      <td
                        className={cn(
                          "p-2 hidden sm:table-cell max-w-[5rem] truncate",
                          isExcluded ? "opacity-90" : "text-muted-foreground"
                        )}
                        title={row.job}
                      >
                        {row.job}
                      </td>
                      <td
                        className={cn(
                          "p-2 text-right tabular-nums",
                          isExcluded ? "opacity-90" : "text-muted-foreground"
                        )}
                      >
                        {row.targeted}
                      </td>
                      <td className="p-2 text-right tabular-nums text-[hsl(152,60%,42%)]">
                        {row.confirmed}
                      </td>
                      <td className="p-2 text-right tabular-nums text-[hsl(38,92%,50%)]">
                        {row.missed}
                      </td>
                      <td className="p-2 text-right tabular-nums w-16">{row.missRate}%</td>
                      <td className="p-2">
                        {isExcluded ? (
                          <span className="inline-flex rounded bg-destructive text-destructive-foreground px-1.5 py-0.5 text-[10px] font-semibold">
                            {t("noticeUnreadExcludedBadge")}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                    {isOpen ? (
                      <tr
                        className={cn(
                          "border-b border-border/40",
                          isExcluded
                            ? "bg-[hsl(0_72%_94%)] dark:bg-[hsl(0_40%_14%)]"
                            : "bg-muted/20"
                        )}
                      >
                        <td colSpan={10} className="p-3">
                          {detail?.loading ? (
                            <p className="text-muted-foreground">{t("loading")}</p>
                          ) : detail?.error ? (
                            <p className="text-destructive">{detail.error}</p>
                          ) : !detail?.items?.length ? (
                            <p className="text-muted-foreground">{t("noticeUnreadDetailEmpty")}</p>
                          ) : (
                            <ul className="space-y-1.5">
                              {detail.items.map((n) => (
                                <li
                                  key={n.id}
                                  className={cn(
                                    "flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] border-l-2 border-warning/60 pl-2"
                                  )}
                                >
                                  <span className="font-medium text-foreground">
                                    <TranslatedWithOriginal original={n.title} translated={trNotice(n.title)} />
                                  </span>
                                  <span className="text-muted-foreground">
                                    {n.createdAt ? n.createdAt.slice(0, 16).replace("T", " ") : ""}
                                  </span>
                                  {n.sender ? (
                                    <span className="text-muted-foreground">
                                      {t("noticeSenderLabel")}: {n.sender}
                                    </span>
                                  ) : null}
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    ) : null}
                  </React.Fragment>
                )
              })}
            </tbody>
          </table>
        )}
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {confirmMode === "apply"
                ? t("noticeUnreadPenaltyApply")
                : t("noticeUnreadPenaltyRemove")}
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {confirmMode === "apply"
              ? t("noticeUnreadPenaltyConfirmApply")
                  .replace("{n}", String(selectedRows.length))
                  .replace("{month}", payrollMonth)
              : t("noticeUnreadPenaltyConfirmRemove")
                  .replace("{n}", String(selectedRows.length))
                  .replace("{month}", payrollMonth)}
          </p>
          <ul className="max-h-40 overflow-auto text-xs space-y-1 border rounded-md p-2">
            {selectedRows.slice(0, 40).map((r) => (
              <li key={empKey(r.store, r.name)}>
                {r.store} · {r.name} ({r.missed})
              </li>
            ))}
            {selectedRows.length > 40 ? <li>… +{selectedRows.length - 40}</li> : null}
          </ul>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmOpen(false)}>
              {t("cancel")}
            </Button>
            <Button
              type="button"
              variant={confirmMode === "apply" ? "destructive" : "default"}
              disabled={applying}
              onClick={() => void runExclusion()}
            >
              {applying ? t("loading") : t("noticeUnreadPenaltyConfirmOk")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
