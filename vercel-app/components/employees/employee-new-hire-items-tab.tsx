"use client"

import * as React from "react"
import { appAlert, appConfirm } from "@/lib/app-message"
import { useLang } from "@/lib/lang-context"
import { useT } from "@/lib/i18n"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { adminTabsListRowCn, adminTabsTriggerCn } from "@/lib/admin-tab-styles"
import { ADMIN_TABLE_SCROLL_PANEL_SM_CN } from "@/lib/admin-ui-standards"
import {
  addOnboardingItemApi,
  deleteOnboardingItemApi,
  getOnboardingItems,
  saveOnboardingDueSettingsApi,
  saveOnboardingItemsApi,
  type OnboardingItemDto,
} from "@/lib/api-client"
import type { OnboardingPhase, OnboardingTrack } from "@/lib/employee-onboarding"
import { TranslatedWithOriginal, shouldShowTranslatedOriginal } from "@/components/erp/translated-with-original"
import { useTranslatedTextMap } from "@/lib/use-ui-translate"

function ItemEditor({
  track,
  readOnly,
}: {
  track: OnboardingTrack
  readOnly: boolean
}) {
  const { lang } = useLang()
  const t = useT(lang)
  const [items, setItems] = React.useState<OnboardingItemDto[]>([])
  const [loading, setLoading] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [debouncedTexts, setDebouncedTexts] = React.useState<string[]>([])

  React.useEffect(() => {
    const texts = items.flatMap((it) => [it.name, it.description])
    const id = window.setTimeout(() => setDebouncedTexts(texts), 450)
    return () => window.clearTimeout(id)
  }, [items])
  const tr = useTranslatedTextMap(debouncedTexts, lang, { force: true })

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const res = await getOnboardingItems({ track })
      setItems(res.items.filter((it) => it.track === track))
    } catch (e) {
      await appAlert(e instanceof Error ? e.message : String(e))
      setItems([])
    } finally {
      setLoading(false)
    }
  }, [track])

  React.useEffect(() => {
    void load()
  }, [load])

  const patch = (id: number, part: Partial<OnboardingItemDto>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...part } : it)))
  }

  const move = (id: number, dir: -1 | 1) => {
    setItems((prev) => {
      const idx = prev.findIndex((it) => it.id === id)
      const next = idx + dir
      if (idx < 0 || next < 0 || next >= prev.length) return prev
      const arr = [...prev]
      ;[arr[idx], arr[next]] = [arr[next], arr[idx]]
      return arr.map((it, i) => ({ ...it, sortOrder: (i + 1) * 10 }))
    })
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      await saveOnboardingItemsApi(
        items.map((it, idx) => ({
          id: it.id,
          mainCat: it.mainCat,
          name: it.name,
          description: it.description,
          required: it.required,
          useFlag: it.useFlag,
          sortOrder: (idx + 1) * 10,
        }))
      )
      await appAlert(t("msg_saved"))
      await load()
    } catch (e) {
      await appAlert(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  const handleAdd = async (phase: OnboardingPhase) => {
    setSaving(true)
    try {
      await addOnboardingItemApi({
        track,
        phase,
        mainCat: phase === "train" ? t("onboard_phase_train") : t("onboard_phase_verify"),
        name: t("onboard_new_item"),
        description: "",
        required: true,
      })
      await load()
    } catch (e) {
      await appAlert(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: number) => {
    if (!(await appConfirm(t("onboard_delete_confirm")))) return
    setSaving(true)
    try {
      await deleteOnboardingItemApi(id)
      await load()
    } catch (e) {
      await appAlert(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  const renderGroup = (phase: OnboardingPhase) => {
    const rows = items.filter((it) => it.phase === phase)
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h6 className="text-sm font-semibold">
            {phase === "train" ? t("onboard_phase_train") : t("onboard_phase_verify")}
          </h6>
          {!readOnly && (
            <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => void handleAdd(phase)}>
              {t("onboard_add_item")}
            </Button>
          )}
        </div>
        <div className={`${ADMIN_TABLE_SCROLL_PANEL_SM_CN} rounded border border-border`}>
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="p-2 text-left">{t("onboard_col_name")}</th>
                <th className="p-2 text-left">{t("onboard_col_desc")}</th>
                <th className="p-2 text-center">{t("onboard_col_required")}</th>
                <th className="p-2 text-center">{t("onboard_col_use")}</th>
                {!readOnly && <th className="p-2 text-center">{t("onboard_col_actions")}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((it) => (
                <tr key={it.id} className="border-t border-border">
                  <td className="p-2">
                    <Input
                      value={it.name}
                      disabled={readOnly}
                      onChange={(e) => patch(it.id, { name: e.target.value })}
                    />
                    {shouldShowTranslatedOriginal(it.name, tr(it.name)) ? (
                      <TranslatedWithOriginal
                        className="mt-1"
                        original={it.name}
                        translated={tr(it.name)}
                        textClassName="text-xs text-muted-foreground"
                      />
                    ) : null}
                  </td>
                  <td className="p-2">
                    <Input
                      value={it.description}
                      disabled={readOnly}
                      onChange={(e) => patch(it.id, { description: e.target.value })}
                    />
                    {shouldShowTranslatedOriginal(it.description, tr(it.description)) ? (
                      <TranslatedWithOriginal
                        className="mt-1"
                        original={it.description}
                        translated={tr(it.description)}
                        textClassName="text-xs text-muted-foreground"
                      />
                    ) : null}
                  </td>
                  <td className="p-2 text-center">
                    <Checkbox
                      checked={it.required}
                      disabled={readOnly}
                      onCheckedChange={(v) => patch(it.id, { required: v === true })}
                    />
                  </td>
                  <td className="p-2 text-center">
                    <Checkbox
                      checked={it.useFlag}
                      disabled={readOnly}
                      onCheckedChange={(v) => patch(it.id, { useFlag: v === true })}
                    />
                  </td>
                  {!readOnly && (
                    <td className="p-2">
                      <div className="flex justify-center gap-1">
                        <Button type="button" size="sm" variant="ghost" onClick={() => move(it.id, -1)}>
                          ↑
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => move(it.id, 1)}>
                          ↓
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => void handleDelete(it.id)}>
                          {t("onboard_delete")}
                        </Button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td className="p-4 text-center text-muted-foreground" colSpan={readOnly ? 4 : 5}>
                    {loading ? t("onboard_loading") : t("onboard_no_items")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {renderGroup("train")}
      {renderGroup("verify")}
      {!readOnly && (
        <Button type="button" disabled={saving || loading} onClick={() => void handleSave()}>
          {t("onboard_save_items")}
        </Button>
      )}
    </div>
  )
}

export function EmployeeNewHireItemsTab({ readOnly }: { readOnly: boolean }) {
  const { lang } = useLang()
  const t = useT(lang)
  const [trainDueDays, setTrainDueDays] = React.useState(14)
  const [verifyDueDays, setVerifyDueDays] = React.useState(30)
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    void getOnboardingItems()
      .then((res) => {
        setTrainDueDays(res.settings.trainDueDays)
        setVerifyDueDays(res.settings.verifyDueDays)
      })
      .catch(() => undefined)
  }, [])

  const saveDue = async () => {
    setSaving(true)
    try {
      const next = await saveOnboardingDueSettingsApi({ trainDueDays, verifyDueDays })
      setTrainDueDays(next.trainDueDays)
      setVerifyDueDays(next.verifyDueDays)
      await appAlert(t("msg_saved"))
    } catch (e) {
      await appAlert(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-card p-4">
        <h6 className="mb-2 border-b border-border pb-2 text-sm font-bold">{t("onboard_due_title")}</h6>
        <p className="mb-3 text-sm text-muted-foreground">{t("onboard_due_desc")}</p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            <span className="mb-1 block text-muted-foreground">{t("onboard_train_due_days")}</span>
            <Input
              type="number"
              min={1}
              max={180}
              className="w-28"
              disabled={readOnly}
              value={trainDueDays}
              onChange={(e) => setTrainDueDays(Number(e.target.value) || 14)}
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-muted-foreground">{t("onboard_verify_due_days")}</span>
            <Input
              type="number"
              min={1}
              max={180}
              className="w-28"
              disabled={readOnly}
              value={verifyDueDays}
              onChange={(e) => setVerifyDueDays(Number(e.target.value) || 30)}
            />
          </label>
          {!readOnly && (
            <Button type="button" disabled={saving} onClick={() => void saveDue()}>
              {t("onboard_save_due")}
            </Button>
          )}
        </div>
      </div>
      <div className="rounded-lg border border-border bg-card p-4">
        <h6 className="mb-2 border-b border-border pb-2 text-sm font-bold">{t("onboard_items_title")}</h6>
        <p className="mb-4 text-sm text-muted-foreground">{t("onboard_items_desc")}</p>
        <Tabs defaultValue="kitchen">
          <TabsList className={adminTabsListRowCn}>
            <TabsTrigger value="kitchen" className={adminTabsTriggerCn}>
              {t("onboard_track_kitchen")}
            </TabsTrigger>
            <TabsTrigger value="service" className={adminTabsTriggerCn}>
              {t("onboard_track_service")}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="kitchen" className="mt-4">
            <ItemEditor track="kitchen" readOnly={readOnly} />
          </TabsContent>
          <TabsContent value="service" className="mt-4">
            <ItemEditor track="service" readOnly={readOnly} />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  )
}
