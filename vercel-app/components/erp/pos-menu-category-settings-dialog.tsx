"use client"

import { AdminTabsBarWithHelp } from "@/components/erp/admin-tabs-bar-with-help"
import { appAlert, appConfirm } from "@/lib/app-message"

import * as React from "react"
import { useLang } from "@/lib/lang-context"
import { useT } from "@/lib/i18n"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { getPosMenuCategoriesConfig, savePosMenuCategoriesConfig, type PosMenuCategoriesConfig } from "@/lib/api-client"
import {
  removePosCategoryTabOrderLabel,
  renamePosCategoryTabOrderLabel,
  sanitizePosCategoryTabOrder,
  type PosCategoryTabOrder,
} from "@/lib/pos-category-tab-order"
import {
  orderPosMainCategoryTabs,
  PROMOTION_MAIN_CATEGORY,
  uniqueSubcategoriesForMainMenu,
} from "@/lib/pos-promo-constants"
import { Pencil, FolderTree, ArrowUp, ArrowDown, Trash2 } from "lucide-react"
import {
  adminTabsBarCn,
  adminTabsContentFlushCn,
  adminTabsListRowCn,
  adminTabsScrollCn,
  adminTabsTriggerCn,
} from "@/lib/admin-tab-styles"
import { cn } from "@/lib/utils"
import { translatePosMenuCategoryLabel } from "@/lib/pos-menu-category-label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

export interface PosMenuCategorySettingsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved?: () => void
}

export function PosMenuCategorySettingsDialog({
  open,
  onOpenChange,
  onSaved,
}: PosMenuCategorySettingsDialogProps) {
  const { lang } = useLang()
  const t = useT(lang)
  const [config, setConfig] = React.useState<PosMenuCategoriesConfig | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [editingMain, setEditingMain] = React.useState<string | null>(null)
  const [editingSub, setEditingSub] = React.useState<{ main: string; sub: string } | null>(null)
  const [formMain, setFormMain] = React.useState("")
  const [formSub, setFormSub] = React.useState({ main: "", name: "" })

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const data = await getPosMenuCategoriesConfig()
      setConfig(data || { mainCategories: [], categoriesByMain: {} })
    } catch {
      setConfig({ mainCategories: [], categoriesByMain: {} })
    } finally {
      setLoading(false)
    }
  }, [])

  /** 저장 직후 서버·병합 규칙과 동기화 (전체 로딩 스피너 없이) */
  const refreshConfigFromServer = React.useCallback(async () => {
    try {
      const data = await getPosMenuCategoriesConfig()
      setConfig(data || { mainCategories: [], categoriesByMain: {} })
    } catch {
      /* keep existing config */
    }
  }, [])

  React.useEffect(() => {
    if (open) load()
  }, [open, load])

  const notifyMenusUpdated = async (menusUpdated: number | undefined) => {
    const n = Number(menusUpdated || 0)
    if (n <= 0) return
    const msg = (t("posMenuCategoryRenameMenusUpdated") || "메뉴 {count}건의 카테고리명도 함께 바꿨습니다.")
      .replace("{count}", String(n))
    await appAlert(msg)
  }

  const handleSaveMain = async () => {
    const name = formMain.trim()
    if (!name) {
      await appAlert(t("itemsCategoryRequired") || "카테고리명을 입력하세요.")
      return
    }
    if (!config) {
      await appAlert(t("msg_save_fail_detail") || "저장에 실패했습니다.")
      return
    }
    const isRename = !!editingMain && editingMain !== name
    if (isRename) {
      const dup = config.mainCategories.some((c) => c !== editingMain && c === name)
      if (dup) {
        await appAlert(t("posMenuCategoryRenameDuplicate") || "같은 이름의 대분류가 이미 있습니다.")
        return
      }
      const msg = (t("posMenuCategoryRenameConfirm") || "「{from}」→「{to}」로 바꿀까요? 이 이름이 붙어 있는 메뉴·QR 카테고리에도 함께 반영됩니다.")
        .replace("{from}", editingMain)
        .replace("{to}", name)
      if (!(await appConfirm(msg))) return
    } else if (!editingMain) {
      if (config.mainCategories.includes(name)) {
        await appAlert(t("posMenuCategoryRenameDuplicate") || "같은 이름의 대분류가 이미 있습니다.")
        return
      }
    }
    setSaving(true)
    try {
      const newMains = editingMain
        ? config.mainCategories.map((c) => (c === editingMain ? name : c))
        : [...config.mainCategories, name]
      const newCategoriesByMain = { ...config.categoriesByMain }
      if (editingMain && editingMain !== name) {
        newCategoriesByMain[name] = newCategoriesByMain[editingMain] || []
        delete newCategoriesByMain[editingMain]
      } else if (!editingMain) {
        newCategoriesByMain[name] = []
      }
      const res = await savePosMenuCategoriesConfig({
        mainCategories: newMains,
        categoriesByMain: newCategoriesByMain,
        tabOrder: editingMain
          ? renamePosCategoryTabOrderLabel(config.tabOrder, editingMain, name, { kind: "main" })
          : config.tabOrder,
        applyToMenus: isRename,
      })
      if (res?.success) {
        if ((res as { queued?: boolean }).queued) {
          await appAlert(t("posPrinterSavedQueued"))
          setConfig({ mainCategories: newMains, categoriesByMain: newCategoriesByMain })
        } else {
          await refreshConfigFromServer()
          await notifyMenusUpdated(res.menusUpdated)
        }
        setEditingMain(null)
        setFormMain("")
        onSaved?.()
      } else {
        await appAlert((res as { message?: string })?.message || t("msg_save_fail_detail"))
      }
    } catch (e) {
      await appAlert(e instanceof Error ? e.message : t("msg_save_fail_detail"))
    } finally {
      setSaving(false)
    }
  }

  const handleSaveSub = async () => {
    const mains = config?.mainCategories || []
    const mainResolved =
      formSub.main.trim() && mains.includes(formSub.main) ? formSub.main.trim() : mains[0]?.trim() || ""
    const main = mainResolved
    const name = formSub.name.trim()
    if (!main || !name) {
      await appAlert(t("itemsCategoryRequired") || "카테고리명을 입력하세요.")
      return
    }
    if (!config) {
      await appAlert(t("msg_save_fail_detail") || "저장에 실패했습니다.")
      return
    }
    const isEditMode = !!(editingSub && editingSub.sub !== "")
    const isRename = isEditMode && editingSub!.sub !== name
    const subs = config.categoriesByMain[main] || []
    if (isRename) {
      const dup = subs.some((c) => c !== editingSub!.sub && c === name)
      if (dup) {
        await appAlert(t("posMenuCategoryRenameDuplicate") || "같은 이름의 카테고리가 이미 있습니다.")
        return
      }
      const msg = (t("posMenuCategoryRenameConfirm") || "「{from}」→「{to}」로 바꿀까요? 이 이름이 붙어 있는 메뉴·QR 카테고리에도 함께 반영됩니다.")
        .replace("{from}", editingSub!.sub)
        .replace("{to}", name)
      if (!(await appConfirm(msg))) return
    } else if (!isEditMode && subs.includes(name)) {
      await appAlert(t("posMenuCategoryRenameDuplicate") || "같은 이름의 카테고리가 이미 있습니다.")
      return
    }
    setSaving(true)
    try {
      const newSubs = isEditMode
        ? subs.map((c) => (c === editingSub!.sub ? name : c))
        : [...subs, name]
      const newCategoriesByMain = {
        ...config.categoriesByMain,
        [main]: newSubs,
      }
      const res = await savePosMenuCategoriesConfig({
        mainCategories: config.mainCategories,
        categoriesByMain: newCategoriesByMain,
        tabOrder:
          isEditMode && editingSub
            ? renamePosCategoryTabOrderLabel(config.tabOrder, editingSub.sub, name, {
                kind: "sub",
                main,
              })
            : config.tabOrder,
        applyToMenus: isRename,
      })
      if (res?.success) {
        if ((res as { queued?: boolean }).queued) {
          await appAlert(t("posPrinterSavedQueued"))
          setConfig({ ...config, categoriesByMain: newCategoriesByMain })
        } else {
          await refreshConfigFromServer()
          await notifyMenusUpdated(res.menusUpdated)
        }
        setEditingSub(null)
        setFormSub({ main: "", name: "" })
        onSaved?.()
      } else {
        await appAlert((res as { message?: string })?.message || t("msg_save_fail_detail"))
      }
    } catch (e) {
      await appAlert(e instanceof Error ? e.message : t("msg_save_fail_detail"))
    } finally {
      setSaving(false)
    }
  }

  const startEditMain = (main: string | null) => {
    setEditingMain(main)
    setFormMain(main || "")
  }

  const startEditSub = (main: string, sub: string | null) => {
    if (sub === null) {
      setEditingSub(null)
      setFormSub({ main: "", name: "" })
      return
    }
    setEditingSub({ main, sub })
    setFormSub({ main, name: sub })
  }

  const saveConfig = React.useCallback(async (nextConfig: PosMenuCategoriesConfig) => {
    const res = await savePosMenuCategoriesConfig({
      mainCategories: nextConfig.mainCategories,
      categoriesByMain: nextConfig.categoriesByMain,
      codePrefixByMain: nextConfig.codePrefixByMain,
      tabOrder: nextConfig.tabOrder,
      applyToMenus: false,
    })
    if (!res?.success) {
      throw new Error((res as { message?: string })?.message || (t("msg_save_fail_detail") || "저장에 실패했습니다."))
    }
    if ((res as { queued?: boolean }).queued) {
      await appAlert(t("posPrinterSavedQueued"))
      setConfig(nextConfig)
    } else {
      await refreshConfigFromServer()
    }
    onSaved?.()
  }, [onSaved, refreshConfigFromServer, t])

  const orderedMains = React.useMemo(
    () => orderPosMainCategoryTabs(config?.mainCategories || [], config?.tabOrder?.mains),
    [config]
  )

  const orderedSubsForMain = React.useCallback(
    (main: string) =>
      uniqueSubcategoriesForMainMenu(
        main,
        config?.categoriesByMain[main] || [],
        config?.tabOrder?.subsByMain?.[main]
      ),
    [config]
  )

  const moveMainCategory = async (main: string, direction: "up" | "down") => {
    if (!config) return
    const idx = orderedMains.indexOf(main)
    if (idx < 0) return
    const targetIdx = direction === "up" ? idx - 1 : idx + 1
    if (targetIdx < 0 || targetIdx >= orderedMains.length) return
    const newMains = [...orderedMains]
    const [picked] = newMains.splice(idx, 1)
    newMains.splice(targetIdx, 0, picked)
    const tabOrder: PosCategoryTabOrder = {
      ...sanitizePosCategoryTabOrder(config.tabOrder),
      mains: newMains,
    }
    setSaving(true)
    try {
      await saveConfig({ ...config, tabOrder })
    } catch (e) {
      await appAlert(e instanceof Error ? e.message : (t("msg_save_fail_detail") || "저장에 실패했습니다."))
    } finally {
      setSaving(false)
    }
  }

  const moveSubCategory = async (main: string, sub: string, direction: "up" | "down") => {
    if (!config) return
    const subs = orderedSubsForMain(main)
    const idx = subs.indexOf(sub)
    if (idx < 0) return
    const targetIdx = direction === "up" ? idx - 1 : idx + 1
    if (targetIdx < 0 || targetIdx >= subs.length) return
    const newSubs = [...subs]
    const [picked] = newSubs.splice(idx, 1)
    newSubs.splice(targetIdx, 0, picked)
    const current = sanitizePosCategoryTabOrder(config.tabOrder)
    const tabOrder: PosCategoryTabOrder = {
      ...current,
      subsByMain: { ...current.subsByMain, [main]: newSubs },
    }
    setSaving(true)
    try {
      await saveConfig({ ...config, tabOrder })
    } catch (e) {
      await appAlert(e instanceof Error ? e.message : (t("msg_save_fail_detail") || "저장에 실패했습니다."))
    } finally {
      setSaving(false)
    }
  }

  const deleteMainCategory = async (main: string) => {
    if (!config) return
    if (main === PROMOTION_MAIN_CATEGORY) {
      await appAlert(
        t("posMenuCategoryDeletePromotionBlocked") ||
          "Promotion 대분류는 삭제할 수 없습니다. 하위 카테고리만 삭제하세요."
      )
      return
    }
    const msg = (t("posMenuCategoryDeleteConfirm") || "「{name}」을(를) 삭제할까요? 설정 목록에서만 제거되며, 이미 이 카테고리인 메뉴는 그대로 남습니다.")
      .replace("{name}", main)
    if (!(await appConfirm(msg))) return
    const newCategoriesByMain = { ...config.categoriesByMain }
    delete newCategoriesByMain[main]
    const newPrefixes = { ...(config.codePrefixByMain || {}) }
    delete newPrefixes[main]
    setSaving(true)
    try {
      await saveConfig({
        ...config,
        mainCategories: config.mainCategories.filter((c) => c !== main),
        categoriesByMain: newCategoriesByMain,
        codePrefixByMain: newPrefixes,
        tabOrder: removePosCategoryTabOrderLabel(config.tabOrder, main, { kind: "main" }),
      })
      if (editingMain === main) {
        setEditingMain(null)
        setFormMain("")
      }
    } catch (e) {
      await appAlert(e instanceof Error ? e.message : (t("msg_save_fail_detail") || "저장에 실패했습니다."))
    } finally {
      setSaving(false)
    }
  }

  const deleteSubCategory = async (main: string, sub: string) => {
    if (!config) return
    const label = translatePosMenuCategoryLabel(sub, t)
    const msg = (t("posMenuCategoryDeleteConfirm") || "「{name}」을(를) 삭제할까요? 설정 목록에서만 제거되며, 이미 이 카테고리인 메뉴는 그대로 남습니다.")
      .replace("{name}", label)
    if (!(await appConfirm(msg))) return
    const newCategoriesByMain = {
      ...config.categoriesByMain,
      [main]: (config.categoriesByMain[main] || []).filter((c) => c !== sub),
    }
    setSaving(true)
    try {
      await saveConfig({
        ...config,
        categoriesByMain: newCategoriesByMain,
        tabOrder: removePosCategoryTabOrderLabel(config.tabOrder, sub, { kind: "sub", main }),
      })
      if (editingSub?.main === main && editingSub.sub === sub) {
        setEditingSub(null)
        setFormSub({ main: "", name: "" })
      }
    } catch (e) {
      await appAlert(e instanceof Error ? e.message : (t("msg_save_fail_detail") || "저장에 실패했습니다."))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl sm:max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FolderTree className="h-4 w-4" />
            {(t("posMenuCategorySettings") === "posMenuCategorySettings" ? "대분류·카테고리 설정" : t("posMenuCategorySettings"))}
          </DialogTitle>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {t("posMenuCategoryRenameHint") ||
              "이름을 바꾸면 메뉴·QR에도 반영됩니다. 삭제는 설정 목록에서만 사라지고 메뉴 값은 유지됩니다."}
          </p>
        </DialogHeader>

        <Tabs defaultValue="main" className="flex-1 min-h-0 flex flex-col">
          <AdminTabsBarWithHelp>
              <TabsList className={adminTabsListRowCn}>
                <TabsTrigger value="main" className={adminTabsTriggerCn}>
                  {t("posMenuCategoryMain") || "대분류"}
                </TabsTrigger>
                <TabsTrigger value="sub" className={adminTabsTriggerCn}>
                  {t("posMenuCategory") || "카테고리"}
                </TabsTrigger>
              </TabsList>
          </AdminTabsBarWithHelp>
          <TabsContent value="main" className={cn(adminTabsContentFlushCn, "mt-4 space-y-4 flex-1 min-h-0 overflow-y-auto")}>
            {editingMain !== null ? (
              <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
                <h4 className="text-sm font-semibold">{editingMain ? (t("emp_edit") || "수정") : (t("btn_add") || "추가")}</h4>
                <div className="flex gap-2">
                  <Input
                    value={formMain}
                    onChange={(e) => setFormMain(e.target.value)}
                    placeholder={t("posMenuCategoryMain") || "대분류명"}
                    className="h-9 flex-1"
                  />
                  <Button type="button" size="sm" onClick={handleSaveMain} disabled={saving}>
                    {saving ? "..." : t("btn_save") || "저장"}
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => startEditMain(null)}>
                    {t("cancel") || "취소"}
                  </Button>
                </div>
              </div>
            ) : (
              <Button type="button" size="sm" variant="outline" onClick={() => startEditMain("")}>
                + {(t("posMenuCategoryMainAdd") === "posMenuCategoryMainAdd" ? "대분류 추가" : t("posMenuCategoryMainAdd"))}
              </Button>
            )}
            <div className="rounded-lg border min-h-[120px] max-h-[40vh] overflow-y-auto">
              {loading ? (
                <div className="py-8 text-center text-sm text-muted-foreground">{t("loading")}</div>
              ) : !config?.mainCategories?.length ? (
                <div className="py-8 text-center text-sm text-muted-foreground">
                  {t("itemCategoryEmpty") || "등록된 대분류가 없습니다."}
                </div>
              ) : (
                <ul className="divide-y">
                  {orderedMains.map((m, idx) => (
                    <li key={m} className="flex items-center justify-between gap-2 px-4 py-2">
                      <span className="font-medium">{m}</span>
                      <div className="flex gap-1 shrink-0">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => moveMainCategory(m, "up")}
                          disabled={saving || idx === 0}
                          title="위로 이동"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => moveMainCategory(m, "down")}
                          disabled={saving || idx === orderedMains.length - 1}
                          title="아래로 이동"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </Button>
                        <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => startEditMain(m)}>
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-destructive hover:text-destructive"
                          onClick={() => deleteMainCategory(m)}
                          disabled={saving || m === PROMOTION_MAIN_CATEGORY}
                          title={t("delete") || "삭제"}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </TabsContent>
          <TabsContent value="sub" className={cn(adminTabsContentFlushCn, "mt-4 space-y-4 flex-1 min-h-0 overflow-y-auto")}>
            {editingSub !== null ? (
              <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
                <h4 className="text-sm font-semibold">
                  {editingSub.sub ? (t("emp_edit") || "수정") : (t("btn_add") || "추가")} — {t("posMenuCategory") || "카테고리"}
                </h4>
                <div className="grid gap-2">
                  <div>
                    <label className="text-xs font-medium">{t("posMenuCategoryMain") || "대분류"}</label>
                    <Select
                      value={
                        formSub.main && (config?.mainCategories || []).includes(formSub.main)
                          ? formSub.main
                          : (config?.mainCategories?.[0] ?? "")
                      }
                      onValueChange={(v) => setFormSub((p) => ({ ...p, main: v }))}
                      disabled={!!editingSub.sub}
                    >
                      <SelectTrigger className="h-9 mt-0.5">
                        <SelectValue placeholder={t("posMenuCategoryMain") || "대분류"} />
                      </SelectTrigger>
                      <SelectContent>
                        {(config?.mainCategories || []).map((c) => (
                          <SelectItem key={c} value={c}>{c}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <label className="text-xs font-medium">{t("itemCategoryName") || "카테고리명"}</label>
                    <Input
                      value={formSub.name}
                      onChange={(e) => setFormSub((p) => ({ ...p, name: e.target.value }))}
                      placeholder={t("itemsCategoryPh") || "예: ORIGINAL"}
                      className="h-9 mt-0.5"
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button type="button" size="sm" onClick={handleSaveSub} disabled={saving}>
                      {saving ? "..." : t("btn_save") || "저장"}
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => startEditSub("", null)}>
                      {t("cancel") || "취소"}
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => startEditSub(config?.mainCategories?.[0] || "", "")}
                disabled={!config?.mainCategories?.length}
              >
                + {t("itemCategoryAdd") || "카테고리 추가"}
              </Button>
            )}
            <div className="rounded-lg border min-h-[120px] max-h-[40vh] overflow-y-auto">
              {loading ? (
                <div className="py-8 text-center text-sm text-muted-foreground">{t("loading")}</div>
              ) : !config?.mainCategories?.length ? (
                <div className="py-8 text-center text-sm text-muted-foreground">
                  {t("posMenuCategoryMainFirst") || "먼저 대분류를 추가해 주세요."}
                </div>
              ) : (
                <ul className="divide-y">
                  {orderedMains.flatMap((main) =>
                    orderedSubsForMain(main).map((sub, idx, arr) => (
                      <li key={`${main}-${sub}`} className="flex items-center justify-between gap-2 px-4 py-2">
                        <span className="text-muted-foreground text-xs">{main}</span>
                        <span className="font-medium flex-1">{translatePosMenuCategoryLabel(sub, t)}</span>
                        <div className="flex gap-1 shrink-0">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            onClick={() => moveSubCategory(main, sub, "up")}
                            disabled={saving || idx === 0}
                            title="위로 이동"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            onClick={() => moveSubCategory(main, sub, "down")}
                            disabled={saving || idx === arr.length - 1}
                            title="아래로 이동"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            onClick={() => startEditSub(main, sub)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive hover:text-destructive"
                            onClick={() => deleteSubCategory(main, sub)}
                            disabled={saving}
                            title={t("delete") || "삭제"}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </li>
                    ))
                  )}
                </ul>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}
