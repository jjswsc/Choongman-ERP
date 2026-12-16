"use client"

import * as React from "react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { formatPosMenuImageUploadSpecHint } from "@/lib/pos-menu-image-upload-spec"
import { translatePosMenuCategoryLabel } from "@/lib/pos-menu-category-label"
import { Checkbox } from "@/components/ui/checkbox"
import { ADMIN_BTN_XS_CN } from "@/lib/admin-ui-standards"
import type { PosMenu, PosDeliveryMenuPolicy, DeliveryAppCode } from "@/lib/api-client"
import {
  DELIVERY_OPS_UNCATEGORIZED,
  deliveryOpsMainCategories,
  deliveryOpsSubcategories,
  filterDeliveryOpsMenusByCategory,
  groupDeliveryOpsMenus,
} from "@/lib/pos-delivery-ops-menu-groups"
import { cn } from "@/lib/utils"

export interface PosDeliveryOpsMenuPoliciesProps {
  t: (k: string) => string
  deliveryOpsSearch: string
  setDeliveryOpsSearch: React.Dispatch<React.SetStateAction<string>>
  deliveryOpsBulkSellStart: string
  setDeliveryOpsBulkSellStart: React.Dispatch<React.SetStateAction<string>>
  deliveryOpsBulkSellEnd: string
  setDeliveryOpsBulkSellEnd: React.Dispatch<React.SetStateAction<string>>
  handleApplyBulkSellTimes: () => Promise<void>
  deliveryOpsVisibleMenus: PosMenu[]
  deliveryOpsMenuPolicyMap: Record<string, PosDeliveryMenuPolicy>
  deliveryOpsStoreCode: string
  deliveryOpsAppCode: DeliveryAppCode
  deliveryOpsCategoryOrderMap?: Record<string, number>
  upsertDeliveryMenuPolicy: (menuId: string, patch: Partial<PosDeliveryMenuPolicy>) => void
  deliveryOpsImageInputRefs: React.RefObject<Record<string, HTMLInputElement | null>>
  handleUploadDeliveryMenuImage: (menu: PosMenu, file: File) => Promise<void>
  deliveryOpsImageUploadingMenuId: string | null
}

function categoryChipLabel(key: string, t: (k: string) => string): string {
  if (key === DELIVERY_OPS_UNCATEGORIZED) return t("posMenuSoldOutUncategorized") || "미분류"
  return translatePosMenuCategoryLabel(key, t) || key
}

export function PosDeliveryOpsMenuPolicies({
  t,
  deliveryOpsSearch,
  setDeliveryOpsSearch,
  deliveryOpsBulkSellStart,
  setDeliveryOpsBulkSellStart,
  deliveryOpsBulkSellEnd,
  setDeliveryOpsBulkSellEnd,
  handleApplyBulkSellTimes,
  deliveryOpsVisibleMenus,
  deliveryOpsMenuPolicyMap,
  deliveryOpsStoreCode,
  deliveryOpsAppCode,
  deliveryOpsCategoryOrderMap,
  upsertDeliveryMenuPolicy,
  deliveryOpsImageInputRefs,
  handleUploadDeliveryMenuImage,
  deliveryOpsImageUploadingMenuId,
}: PosDeliveryOpsMenuPoliciesProps) {
  const [selectedMain, setSelectedMain] = React.useState("")
  const [selectedSub, setSelectedSub] = React.useState("")

  const mainCategories = React.useMemo(
    () => deliveryOpsMainCategories(deliveryOpsVisibleMenus),
    [deliveryOpsVisibleMenus]
  )
  const subCategories = React.useMemo(
    () => deliveryOpsSubcategories(deliveryOpsVisibleMenus, selectedMain),
    [deliveryOpsVisibleMenus, selectedMain]
  )

  React.useEffect(() => {
    if (selectedMain && !mainCategories.includes(selectedMain)) {
      setSelectedMain("")
      setSelectedSub("")
      return
    }
    if (selectedSub && !subCategories.includes(selectedSub)) setSelectedSub("")
  }, [mainCategories, selectedMain, selectedSub, subCategories])

  const filteredMenus = React.useMemo(
    () => filterDeliveryOpsMenusByCategory(deliveryOpsVisibleMenus, selectedMain, selectedSub),
    [deliveryOpsVisibleMenus, selectedMain, selectedSub]
  )
  const menuGroups = React.useMemo(() => {
    if (selectedMain && selectedSub) {
      return [{ key: "", main: selectedMain, sub: selectedSub, menus: filteredMenus }]
    }
    return groupDeliveryOpsMenus(filteredMenus, deliveryOpsCategoryOrderMap)
  }, [deliveryOpsCategoryOrderMap, filteredMenus, selectedMain, selectedSub])

  const renderMenuRow = (m: PosMenu) => {
    const policy = deliveryOpsMenuPolicyMap[String(m.id)] || {
      storeCode: deliveryOpsStoreCode,
      appCode: deliveryOpsAppCode,
      menuId: Number(m.id),
      enabled: true,
      sortOrder: m.sortOrder ?? 0,
      sellStartTime: null,
      sellEndTime: null,
      stockQty: null,
      soldOut: false,
      autoStopOnZero: true,
      imageUrl: null,
    }
    const fallbackImageUrl = String(m.imageUrl || "").trim()
    const overrideImageUrl = String(policy.imageUrl || "").trim()
    const effectiveImageUrl = overrideImageUrl || fallbackImageUrl
    return (
      <tr key={m.id} className="border-b last:border-b-0">
        <td className="p-2">
          <div className="font-medium">{m.code} - {m.name}</div>
          <div className="text-muted-foreground">{m.categoryMain || "-"} / {translatePosMenuCategoryLabel(m.category || "-", t)}</div>
        </td>
        <td className="p-2 text-center">
          <Checkbox
            checked={policy.enabled}
            onCheckedChange={(v) => upsertDeliveryMenuPolicy(String(m.id), { enabled: Boolean(v) })}
          />
        </td>
        <td className="p-2">
          <Input
            type="number"
            className="h-7 text-right"
            value={String(policy.sortOrder ?? 0)}
            onChange={(e) => upsertDeliveryMenuPolicy(String(m.id), { sortOrder: Number(e.target.value) || 0 })}
          />
        </td>
        <td className="p-2">
          <Input
            type="time"
            className="h-7"
            value={String(policy.sellStartTime ?? "")}
            onChange={(e) => upsertDeliveryMenuPolicy(String(m.id), { sellStartTime: e.target.value || null })}
          />
        </td>
        <td className="p-2">
          <Input
            type="time"
            className="h-7"
            value={String(policy.sellEndTime ?? "")}
            onChange={(e) => upsertDeliveryMenuPolicy(String(m.id), { sellEndTime: e.target.value || null })}
          />
        </td>
        <td className="p-2">
          <Input
            type="number"
            className="h-7 text-right"
            value={policy.stockQty == null ? "" : String(policy.stockQty)}
            onChange={(e) => upsertDeliveryMenuPolicy(String(m.id), { stockQty: e.target.value === "" ? null : Number(e.target.value) })}
          />
        </td>
        <td className="p-2 text-center">
          <Checkbox
            checked={policy.soldOut}
            onCheckedChange={(v) => upsertDeliveryMenuPolicy(String(m.id), { soldOut: Boolean(v) })}
          />
        </td>
        <td className="p-2">
          <input
            ref={(el) => {
              deliveryOpsImageInputRefs.current[String(m.id)] = el
            }}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              if (file) {
                await handleUploadDeliveryMenuImage(m, file)
              }
              e.currentTarget.value = ""
            }}
          />
          <div className="flex items-center justify-center gap-1.5">
            {effectiveImageUrl ? (
              <img
                src={effectiveImageUrl}
                alt={`${m.name} delivery`}
                className="h-8 w-8 rounded border object-cover"
              />
            ) : (
              <div className="h-8 w-8 rounded border bg-muted" />
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={`${ADMIN_BTN_XS_CN} text-[11px]`}
              disabled={deliveryOpsImageUploadingMenuId === String(m.id)}
              onClick={() => deliveryOpsImageInputRefs.current[String(m.id)]?.click()}
            >
              {deliveryOpsImageUploadingMenuId === String(m.id)
                ? (t("loading") || "업로드중")
                : (t("upload") || "업로드")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={`${ADMIN_BTN_XS_CN} text-[11px]`}
              disabled={!overrideImageUrl}
              onClick={() => upsertDeliveryMenuPolicy(String(m.id), { imageUrl: null })}
            >
              {t("reset") || "기본"}
            </Button>
          </div>
        </td>
      </tr>
    )
  }

  return (
    <div className="rounded-lg border p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold">{t("posDeliveryOpsVisibleMenus") || "배달앱 노출 메뉴"}</h4>
        <Input
          className="h-8 w-60 text-xs"
          value={deliveryOpsSearch}
          onChange={(e) => setDeliveryOpsSearch(e.target.value)}
          placeholder={t("itemsSearchPh") || "검색"}
        />
      </div>
      <div className="space-y-2">
        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          <button
            type="button"
            className={cn(
              "h-8 shrink-0 rounded-full px-3 text-xs font-semibold",
              !selectedMain ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-700"
            )}
            onClick={() => {
              setSelectedMain("")
              setSelectedSub("")
            }}
          >
            {t("posMenuSoldOutFilterAll") || "전체"}
          </button>
          {mainCategories.map((main) => (
            <button
              key={main}
              type="button"
              className={cn(
                "h-8 shrink-0 rounded-full px-3 text-xs font-semibold",
                selectedMain === main ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-700"
              )}
              onClick={() => {
                setSelectedMain(main)
                setSelectedSub("")
              }}
            >
              {categoryChipLabel(main, t)}
            </button>
          ))}
        </div>
        {selectedMain && subCategories.length > 1 ? (
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              className={cn(
                "h-7 shrink-0 rounded-full px-2.5 text-[11px] font-semibold",
                !selectedSub ? "bg-slate-700 text-white" : "border border-slate-200 bg-white text-slate-700"
              )}
              onClick={() => setSelectedSub("")}
            >
              {t("posMenuSoldOutFilterAll") || "전체"}
            </button>
            {subCategories.map((sub) => (
              <button
                key={sub}
                type="button"
                className={cn(
                  "h-7 shrink-0 rounded-full px-2.5 text-[11px] font-semibold",
                  selectedSub === sub ? "bg-slate-700 text-white" : "border border-slate-200 bg-white text-slate-700"
                )}
                onClick={() => setSelectedSub(sub)}
              >
                {categoryChipLabel(sub, t)}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="rounded-md border bg-muted/30 p-2.5 space-y-2">
        <div className="flex flex-wrap items-end gap-2">
          <span className="text-xs font-semibold shrink-0">
            {t("posDeliveryOpsBulkSellTimes") || "판매 시간 일괄"}
          </span>
          <div className="flex items-center gap-1.5">
            <label className="text-[11px] text-muted-foreground">
              {t("posDeliveryOpsSellStart") || "판매 시작"}
            </label>
            <Input
              type="time"
              className="h-8 w-32 text-xs"
              value={deliveryOpsBulkSellStart}
              onChange={(e) => setDeliveryOpsBulkSellStart(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-1.5">
            <label className="text-[11px] text-muted-foreground">
              {t("posDeliveryOpsSellEnd") || "판매 종료"}
            </label>
            <Input
              type="time"
              className="h-8 w-32 text-xs"
              value={deliveryOpsBulkSellEnd}
              onChange={(e) => setDeliveryOpsBulkSellEnd(e.target.value)}
            />
          </div>
          <Button type="button" variant="outline" className="h-8 text-xs" onClick={() => void handleApplyBulkSellTimes()}>
            {t("posDeliveryOpsBulkSellApply") || "전체 메뉴에 적용"}
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground leading-snug">
          {t("posDeliveryOpsBulkSellHint") ||
            "하루 판매 시간(HH:mm, 방콕)입니다. 시작·종료를 둘 다 비우면 시간 제한이 없습니다. 이 시간은 해당 메뉴만 적용되며, 저장 직후와 5분마다 Grab 품목을 열거나 닫습니다. 같은 분류의 다른 메뉴는 바꾸지 않습니다."}
        </p>
        <p className="text-[11px] text-muted-foreground leading-snug">
          {formatPosMenuImageUploadSpecHint(t)}
        </p>
      </div>
      <div className="max-h-[520px] overflow-auto border rounded">
        <table className="w-full text-xs">
          <thead className="sticky top-0 z-[1] bg-muted/80">
            <tr className="border-b">
              <th className="p-2 text-left">{t("posMenuName") || "메뉴"}</th>
              <th className="p-2 text-center w-16">{t("use") || "사용"}</th>
              <th className="p-2 text-center w-20">{t("sortOrder") || "순서"}</th>
              <th className="p-2 text-center w-24">{t("posDeliveryOpsSellStart") || "판매 시작"}</th>
              <th className="p-2 text-center w-24">{t("posDeliveryOpsSellEnd") || "판매 종료"}</th>
              <th className="p-2 text-center w-24">{t("posDeliveryOpsStockQty") || "재고수량"}</th>
              <th className="p-2 text-center w-20">{t("posSoldOut") || "품절"}</th>
              <th className="p-2 text-center w-44">{t("image") || "이미지"}</th>
            </tr>
          </thead>
          <tbody>
            {menuGroups.length === 0 ? (
              <tr>
                <td colSpan={8} className="p-6 text-center text-muted-foreground">
                  {t("posDeliveryOpsCategoryEmpty") || "이 카테고리에 메뉴가 없습니다."}
                </td>
              </tr>
            ) : (
              menuGroups.map((group) => (
                <React.Fragment key={group.key || "selected"}>
                  {group.key ? (
                    <tr className="border-b bg-muted/50">
                      <td colSpan={8} className="px-2 py-1.5 text-[11px] font-bold text-slate-700">
                        {group.sub && group.sub !== group.main
                          ? `${categoryChipLabel(group.main, t)} / ${categoryChipLabel(group.sub, t)}`
                          : categoryChipLabel(group.main, t)}
                        <span className="ml-1.5 font-medium text-muted-foreground">{group.menus.length}</span>
                      </td>
                    </tr>
                  ) : null}
                  {group.menus.map((m) => renderMenuRow(m))}
                </React.Fragment>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
