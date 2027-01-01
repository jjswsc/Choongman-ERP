"use client"

import * as React from "react"
import { appAlert } from "@/lib/app-message"
import { useLang } from "@/lib/lang-context"
import { useT } from "@/lib/i18n"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  adminTabsContentCn,
  adminTabsListRowCn,
  adminTabsTriggerCn,
} from "@/lib/admin-tab-styles"
import {
  ADMIN_BADGE_DANGER_CN,
  ADMIN_BADGE_NEUTRAL_CN,
  ADMIN_BADGE_SUCCESS_CN,
  ADMIN_BADGE_WARNING_CN,
  ADMIN_PANEL_WARNING_CN,
} from "@/lib/admin-ui-standards"
import {
  getOnboardingDetail,
  getOnboardingList,
  saveOnboardingCheckApi,
  saveOnboardingMetaApi,
  type OnboardingCaseDetailDto,
  type OnboardingListRowDto,
} from "@/lib/api-client"
import type { OnboardingCaseStatus, OnboardingCheckResult } from "@/lib/employee-onboarding"
import { TranslatedWithOriginal, shouldShowTranslatedOriginal } from "@/components/erp/translated-with-original"
import { useTranslatedTextMap } from "@/lib/use-ui-translate"
import { EmployeeNewHireItemsTab } from "./employee-new-hire-items-tab"

export type EmployeeNewHireSubTab = "progress" | "hq" | "items"

export interface EmployeeNewHireTabProps {
  storesForFilter: string[]
  showHqTab: boolean
  showItemsTab: boolean
  subTab: EmployeeNewHireSubTab
  onSubTabChange: (tab: EmployeeNewHireSubTab) => void
  onOpenEval?: (row: OnboardingListRowDto) => void
}

function statusBadgeClass(status: OnboardingCaseStatus): string {
  if (status === "passed") return ADMIN_BADGE_SUCCESS_CN
  if (status === "retraining") return ADMIN_BADGE_DANGER_CN
  if (status === "pending_verify") return ADMIN_BADGE_WARNING_CN
  return ADMIN_BADGE_NEUTRAL_CN
}

function statusLabelKey(status: OnboardingCaseStatus): string {
  return `onboard_status_${status}`
}

export function EmployeeNewHireTab({
  storesForFilter,
  showHqTab,
  showItemsTab,
  subTab,
  onSubTabChange,
  onOpenEval,
}: EmployeeNewHireTabProps) {
  const { lang } = useLang()
  const t = useT(lang)
  const [store, setStore] = React.useState("All")
  const [track, setTrack] = React.useState("all")
  const [status, setStatus] = React.useState("all")
  const [list, setList] = React.useState<OnboardingListRowDto[]>([])
  const [schemaReady, setSchemaReady] = React.useState(true)
  const [loading, setLoading] = React.useState(false)
  const [selectedId, setSelectedId] = React.useState<number | null>(null)
  const [detail, setDetail] = React.useState<OnboardingCaseDetailDto | null>(null)
  const [coachName, setCoachName] = React.useState("")
  const [memo, setMemo] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const [debouncedMemo, setDebouncedMemo] = React.useState("")

  React.useEffect(() => {
    const id = window.setTimeout(() => setDebouncedMemo(memo), 450)
    return () => window.clearTimeout(id)
  }, [memo])

  const hqOnly = subTab === "hq"
  const translateTextsForUi = React.useMemo(() => {
    const texts: string[] = []
    if (detail) {
      for (const it of detail.items) {
        if (it.name.trim()) texts.push(it.name.trim())
        if (it.description.trim()) texts.push(it.description.trim())
      }
      if (detail.memo.trim()) texts.push(detail.memo.trim())
      if (debouncedMemo.trim()) texts.push(debouncedMemo.trim())
    }
    return texts
  }, [detail, debouncedMemo])
  const tr = useTranslatedTextMap(translateTextsForUi, lang, { force: true })

  const loadList = React.useCallback(async () => {
    setLoading(true)
    try {
      const res = await getOnboardingList({
        store: store !== "All" ? store : undefined,
        track: track !== "all" ? track : undefined,
        status: status !== "all" ? status : undefined,
        hq: hqOnly,
      })
      setSchemaReady(res.schemaReady)
      setList(res.list)
    } catch (e) {
      await appAlert(e instanceof Error ? e.message : String(e))
      setList([])
    } finally {
      setLoading(false)
    }
  }, [store, track, status, hqOnly])

  React.useEffect(() => {
    if (subTab === "items") return
    void loadList()
  }, [loadList, subTab])

  const openDetail = async (employeeId: number) => {
    setSelectedId(employeeId)
    try {
      const d = await getOnboardingDetail(employeeId)
      setDetail(d)
      setCoachName(d.coachName)
      setMemo(d.memo)
    } catch (e) {
      await appAlert(e instanceof Error ? e.message : String(e))
    }
  }

  const checkOf = (itemId: number): OnboardingCheckResult => {
    return detail?.checks.find((c) => c.itemId === itemId)?.result || "todo"
  }

  const applyCheck = async (itemId: number, result: OnboardingCheckResult) => {
    if (!detail || !detail.canWrite) return
    setSaving(true)
    try {
      const next = await saveOnboardingCheckApi({
        employeeId: detail.employeeId,
        itemId,
        result,
        coachName,
      })
      setDetail(next)
      await loadList()
    } catch (e) {
      await appAlert(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  const saveMeta = async () => {
    if (!detail || !detail.canWrite) return
    setSaving(true)
    try {
      const next = await saveOnboardingMetaApi({
        employeeId: detail.employeeId,
        coachName,
        memo,
      })
      setDetail(next)
      await appAlert(t("msg_saved"))
    } catch (e) {
      await appAlert(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  const progressPane = (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="space-y-3">
        {!schemaReady && <div className={ADMIN_PANEL_WARNING_CN}>{t("onboard_schema_missing")}</div>}
        <div className="flex flex-wrap gap-2">
          <Select value={store} onValueChange={setStore}>
            <SelectTrigger className="h-9 w-[10rem]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">{t("onboard_all_stores")}</SelectItem>
              {storesForFilter.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={track} onValueChange={setTrack}>
            <SelectTrigger className="h-9 w-[9rem]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("onboard_all_tracks")}</SelectItem>
              <SelectItem value="kitchen">{t("onboard_track_kitchen")}</SelectItem>
              <SelectItem value="service">{t("onboard_track_service")}</SelectItem>
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="h-9 w-[10rem]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("onboard_all_status")}</SelectItem>
              <SelectItem value="not_started">{t("onboard_status_not_started")}</SelectItem>
              <SelectItem value="in_training">{t("onboard_status_in_training")}</SelectItem>
              <SelectItem value="pending_verify">{t("onboard_status_pending_verify")}</SelectItem>
              <SelectItem value="retraining">{t("onboard_status_retraining")}</SelectItem>
              <SelectItem value="passed">{t("onboard_status_passed")}</SelectItem>
            </SelectContent>
          </Select>
          <Button type="button" variant="outline" size="sm" className="h-9" onClick={() => void loadList()}>
            {t("onboard_reload")}
          </Button>
        </div>
        <div className="overflow-hidden rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="p-2 text-left">{t("onboard_col_employee")}</th>
                <th className="p-2 text-left">{t("onboard_col_store")}</th>
                <th className="p-2 text-left">{t("onboard_col_track")}</th>
                <th className="p-2 text-left">{t("onboard_col_progress")}</th>
                <th className="p-2 text-left">{t("onboard_col_status")}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((row) => (
                <tr
                  key={row.employeeId}
                  className={`cursor-pointer border-t border-border hover:bg-muted/40 ${
                    selectedId === row.employeeId ? "bg-muted/60" : ""
                  }`}
                  onClick={() => void openDetail(row.employeeId)}
                >
                  <td className="p-2">
                    <div className="font-medium">{row.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {row.join || "—"} {row.nick ? `· ${row.nick}` : ""}
                    </div>
                  </td>
                  <td className="p-2">{row.store}</td>
                  <td className="p-2">
                    {row.track === "kitchen" ? t("onboard_track_kitchen") : t("onboard_track_service")}
                  </td>
                  <td className="p-2 tabular-nums">
                    {row.trainDone}/{row.trainTotal} ({row.trainPct}%)
                  </td>
                  <td className="p-2">
                    <span className={`rounded px-2 py-0.5 text-xs ${statusBadgeClass(row.status)}`}>
                      {t(statusLabelKey(row.status))}
                    </span>
                    {(row.trainOverdue || row.verifyOverdue) && (
                      <div className="mt-1 text-xs text-rose-600">
                        {row.trainOverdue ? t("onboard_train_overdue") : t("onboard_verify_overdue")}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {list.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-muted-foreground">
                    {loading ? t("onboard_loading") : t("onboard_empty")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-card p-4">
        {!detail ? (
          <p className="py-16 text-center text-sm text-muted-foreground">{t("onboard_pick_employee")}</p>
        ) : (
          <div className="space-y-4">
            <div>
              <h6 className="text-base font-semibold">{detail.name}</h6>
              <p className="text-sm text-muted-foreground">
                {detail.store} · {detail.track === "kitchen" ? t("onboard_track_kitchen") : t("onboard_track_service")} ·{" "}
                {t(statusLabelKey(detail.status))}
              </p>
              <p className="text-xs text-muted-foreground">
                {t("onboard_due_train")}: {detail.trainDue || "—"} · {t("onboard_due_verify")}: {detail.verifyDue || "—"}
              </p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="text-sm">
                <span className="mb-1 block text-muted-foreground">{t("onboard_coach")}</span>
                <Input value={coachName} disabled={!detail.canWrite} onChange={(e) => setCoachName(e.target.value)} />
              </label>
              <label className="text-sm sm:col-span-2">
                <span className="mb-1 block text-muted-foreground">{t("onboard_memo")}</span>
                <Input value={memo} disabled={!detail.canWrite} onChange={(e) => setMemo(e.target.value)} />
                {shouldShowTranslatedOriginal(memo, tr(memo)) ? (
                  <TranslatedWithOriginal
                    className="mt-1"
                    original={memo}
                    translated={tr(memo)}
                    textClassName="text-xs text-muted-foreground"
                  />
                ) : null}
              </label>
            </div>
            {detail.canWrite && (
              <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => void saveMeta()}>
                {t("onboard_save_meta")}
              </Button>
            )}
            {(["train", "verify"] as const).map((phase) => (
              <div key={phase} className="space-y-2">
                <h6 className="text-sm font-semibold">
                  {phase === "train" ? t("onboard_phase_train") : t("onboard_phase_verify")}
                </h6>
                {detail.items
                  .filter((it) => it.phase === phase)
                  .map((it) => {
                    const result = checkOf(it.id)
                    return (
                      <div key={it.id} className="rounded-md border border-border p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-sm font-medium">
                              <TranslatedWithOriginal
                                original={it.name}
                                translated={tr(it.name)}
                                inline
                              />
                              {it.required ? " *" : ""}
                            </div>
                            {it.description ? (
                              <TranslatedWithOriginal
                                className="mt-1"
                                original={it.description}
                                translated={tr(it.description)}
                                textClassName="text-xs text-muted-foreground"
                              />
                            ) : null}
                          </div>
                          <span className="text-xs text-muted-foreground">{t(`onboard_result_${result}`)}</span>
                        </div>
                        {detail.canWrite && detail.status !== "passed" && (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {phase === "train" ? (
                              <>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={result === "done" ? "default" : "outline"}
                                  disabled={saving}
                                  onClick={() => void applyCheck(it.id, "done")}
                                >
                                  {t("onboard_mark_taught")}
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={result === "na" ? "default" : "outline"}
                                  disabled={saving}
                                  onClick={() => void applyCheck(it.id, "na")}
                                >
                                  {t("onboard_mark_na")}
                                </Button>
                              </>
                            ) : (
                              <>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={result === "done" ? "default" : "outline"}
                                  disabled={saving}
                                  onClick={() => void applyCheck(it.id, "done")}
                                >
                                  {t("onboard_mark_pass")}
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={result === "fail" ? "destructive" : "outline"}
                                  disabled={saving}
                                  onClick={() => void applyCheck(it.id, "fail")}
                                >
                                  {t("onboard_mark_fail")}
                                </Button>
                              </>
                            )}
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={saving}
                              onClick={() => void applyCheck(it.id, "todo")}
                            >
                              {t("onboard_mark_reset")}
                            </Button>
                          </div>
                        )}
                      </div>
                    )
                  })}
              </div>
            ))}
            {detail.status === "passed" && onOpenEval && (
              <Button type="button" variant="outline" onClick={() => onOpenEval(detail)}>
                {t("onboard_open_eval")}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  )

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{t("onboard_hub_desc")}</p>
      <Tabs value={subTab} onValueChange={(v) => onSubTabChange(v as EmployeeNewHireSubTab)}>
        <TabsList className={adminTabsListRowCn}>
          <TabsTrigger value="progress" className={adminTabsTriggerCn}>
            {t("onboard_sub_progress")}
          </TabsTrigger>
          {showHqTab && (
            <TabsTrigger value="hq" className={adminTabsTriggerCn}>
              {t("onboard_sub_hq")}
            </TabsTrigger>
          )}
          {showItemsTab && (
            <TabsTrigger value="items" className={adminTabsTriggerCn}>
              {t("onboard_sub_items")}
            </TabsTrigger>
          )}
        </TabsList>
        <TabsContent value="progress" className={adminTabsContentCn}>
          {progressPane}
        </TabsContent>
        {showHqTab && (
          <TabsContent value="hq" className={adminTabsContentCn}>
            {progressPane}
          </TabsContent>
        )}
        {showItemsTab && (
          <TabsContent value="items" className={adminTabsContentCn}>
            <EmployeeNewHireItemsTab readOnly={false} />
          </TabsContent>
        )}
      </Tabs>
    </div>
  )
}
