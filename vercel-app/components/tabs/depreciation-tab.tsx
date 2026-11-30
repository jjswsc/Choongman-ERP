"use client"

import { AdminTabsBarWithHelp } from "@/components/erp/admin-tabs-bar-with-help"
import { appAlert, appConfirm } from "@/lib/app-message"

import * as React from "react"
import { Card, CardContent } from "@/components/ui/card"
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
  adminTabsBarCn,
  adminTabsContentFlushCn,
  adminTabsListRowCn,
  adminTabsScrollCn,
  adminTabsTriggerCn,
} from "@/lib/admin-tab-styles"
import { cn } from "@/lib/utils"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import Link from "next/link"
import {
  Search,
  Plus,
  Pencil,
  Calculator,
  Trash2,
  RotateCcw,
  ExternalLink,
  Link2,
  FileSpreadsheet,
  CalendarRange,
} from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  FIXED_ASSET_TYPES,
  buildDepreciationSchedule,
  getFixedAssetType,
  resolveFixedAssetTypeByAssetAccount,
  straightLineDepreciationRatePct,
  usefulLifeMonthsToYears,
  usefulLifeYearsToMonths,
  type FixedAssetTypeCode,
} from "@/lib/fixed-asset-types"
import { useStoreList } from "@/lib/api-client"
import { useAuth } from "@/lib/auth-context"
import { useLang } from "@/lib/lang-context"
import { useT } from "@/lib/i18n"
import { hasOfficeStaffScope, isOfficeRole } from "@/lib/permissions"
import {
  getFixedAssets,
  saveFixedAsset,
  deleteFixedAsset,
  setFixedAssetStatus,
  createFixedAssetPaymentPlan,
  getDepreciationEntries,
  runDepreciation,
  getAccountSubjects,
  type AccountSubjectItem,
} from "@/lib/api-client"
import { translateApiMessage } from "@/lib/translate-api-message"
import {
  getBangkokMonthRange,
  getBangkokMonthRangeWithOffset,
  getBangkokRecentYearMonths,
  getBangkokTodayDateString,
} from "@/lib/bangkok-time"
import { CHART_OF_ACCOUNTS_BY_CODE } from "@/lib/chart-of-accounts-mapping"
import { AdminTableScroll } from "@/components/erp/admin-responsive-list"
import {
  buildErpExcelHtmlDocument,
  erpExcelSimpleTableStyle,
  triggerErpExcelHtmlDownload,
} from "@/lib/erp-excel-export"

const OFFICE_STORES = ["본사", "Office", "오피스", "본점"]

const EMPTY_ASSET_FORM = {
  assetCode: "",
  name: "",
  storeName: "All",
  acquisitionDate: "",
  acquisitionCost: "",
  residualRate: "0",
  usefulLifeMonths: "60",
  usefulLifeYears: "5",
  assetType: "office_equipment" as FixedAssetTypeCode,
  readyToUseDate: "",
  assetAccountCode: "1461",
  accumulatedDepreciationAccountCode: "1470",
  depreciationExpenseAccountCode: "5500",
  memo: "",
  openingBalanceOnly: false,
}

type FixedAssetRow = {
  id?: number
  asset_code?: string
  name?: string
  store_name?: string
  acquisition_date?: string
  acquisition_cost?: number
  residual_rate?: number
  useful_life_months?: number
  status?: string
  disposed_at?: string | null
  memo?: string | null
  asset_account_code?: string | null
  accumulated_depreciation_account_code?: string | null
  depreciation_expense_account_code?: string | null
  asset_type?: string | null
  ready_to_use_date?: string | null
  disposed_proceeds?: number | null
  disposal_gain_loss_amount?: number | null
  disposal_journal_entry_id?: number | null
  expense_accrual_id?: number | null
  /** 감가상각 누계 (API 집계) */
  accumulated_depreciation?: number
  /** 장부가액 = 취득가 − 누계 */
  book_value?: number
}

type DepreciationEntryRow = {
  assetName?: string
  storeName?: string
  accounting_date?: string
  amount?: number
  journal_entry_id?: number
}

export function DepreciationTab() {
  const { auth } = useAuth()
  const { lang } = useLang()
  const t = useT(lang)
  const tt = React.useCallback((key: string, fallback: string) => {
    const v = t(key)
    if (!v || v === key) return fallback
    return v
  }, [t])
  const storeOptionLabel = React.useCallback(
    (s: string) => (s === "All" ? t("all") : s),
    [t],
  )
  const { stores: storeList } = useStoreList()
  const isOffice = isOfficeRole(auth?.role || "")
  const canLegacyCreate = hasOfficeStaffScope(auth?.role || "", auth?.store)

  const [storeFilter, setStoreFilter] = React.useState("All")
  const [assetStatusFilter, setAssetStatusFilter] = React.useState<"active" | "disposed" | "all">("active")
  /** 입력란 (검색 클릭 전) */
  const [acqDateFrom, setAcqDateFrom] = React.useState("")
  const [acqDateTo, setAcqDateTo] = React.useState("")
  /** 검색 적용된 취득일 기간 — 목록·취득가 합계 기준 */
  const [appliedAcqDateFrom, setAppliedAcqDateFrom] = React.useState("")
  const [appliedAcqDateTo, setAppliedAcqDateTo] = React.useState("")
  const [searchQuery, setSearchQuery] = React.useState("")
  const [showLegacyCreateForm, setShowLegacyCreateForm] = React.useState(false)
  const [yearMonth, setYearMonth] = React.useState(() => getBangkokRecentYearMonths(1)[0])
  const [disposeDate, setDisposeDate] = React.useState(() => new Date().toISOString().slice(0, 10))
  const [disposalProceeds, setDisposalProceeds] = React.useState("")
  const [disposalGainAccountCode, setDisposalGainAccountCode] = React.useState("4110")
  const [disposalLossAccountCode, setDisposalLossAccountCode] = React.useState("5520")
  const [disposalMemo, setDisposalMemo] = React.useState("")

  const [assets, setAssets] = React.useState<FixedAssetRow[]>([])
  const [disposedAssets, setDisposedAssets] = React.useState<FixedAssetRow[]>([])
  const [entries, setEntries] = React.useState<DepreciationEntryRow[]>([])
  const [entriesTotal, setEntriesTotal] = React.useState(0)
  const [loading, setLoading] = React.useState(false)
  const [running, setRunning] = React.useState(false)
  const [statusUpdating, setStatusUpdating] = React.useState(false)
  const [accountSubjects, setAccountSubjects] = React.useState<AccountSubjectItem[]>([])

  const [editingId, setEditingId] = React.useState<number | null>(null)
  const [form, setForm] = React.useState({ ...EMPTY_ASSET_FORM })
  const [saving, setSaving] = React.useState(false)
  const [scheduleAsset, setScheduleAsset] = React.useState<FixedAssetRow | null>(null)

  const assetTypeLabel = React.useCallback(
    (code: string | null | undefined) => {
      const def = getFixedAssetType(code)
      if (lang === "th") return def.nameTh
      if (lang === "en") return def.nameEn
      return def.nameKo
    },
    [lang]
  )

  const applyAssetTypeToForm = React.useCallback((typeCode: FixedAssetTypeCode) => {
    const def = getFixedAssetType(typeCode)
    setForm((f) => ({
      ...f,
      assetType: def.code,
      usefulLifeYears: String(def.defaultUsefulLifeYears),
      usefulLifeMonths: String(usefulLifeYearsToMonths(def.defaultUsefulLifeYears)),
      assetAccountCode: def.assetAccountCode,
      accumulatedDepreciationAccountCode: def.accumDepAccountCode,
      depreciationExpenseAccountCode: def.expenseAccountCode,
    }))
  }, [])

  const resetAssetForm = React.useCallback(() => {
    setEditingId(null)
    setForm({ ...EMPTY_ASSET_FORM })
    setShowLegacyCreateForm(false)
  }, [])

  const fillFormFromAsset = React.useCallback((a: FixedAssetRow) => {
    setEditingId(a.id ?? null)
    setShowLegacyCreateForm(false)
    const months = Number(a.useful_life_months) || 60
    const typeDef = a.asset_type
      ? getFixedAssetType(a.asset_type)
      : resolveFixedAssetTypeByAssetAccount(a.asset_account_code)
    setForm({
      assetCode: a.asset_code || "",
      name: a.name || "",
      storeName: a.store_name || "All",
      acquisitionDate: a.acquisition_date || "",
      acquisitionCost: String(a.acquisition_cost ?? ""),
      residualRate: String(a.residual_rate ?? 0),
      usefulLifeMonths: String(months),
      usefulLifeYears: String(usefulLifeMonthsToYears(months)),
      assetType: typeDef.code,
      readyToUseDate: String(a.ready_to_use_date || a.acquisition_date || "").slice(0, 10),
      assetAccountCode: String(a.asset_account_code || typeDef.assetAccountCode),
      accumulatedDepreciationAccountCode: String(
        a.accumulated_depreciation_account_code || typeDef.accumDepAccountCode
      ),
      depreciationExpenseAccountCode: String(
        a.depreciation_expense_account_code || typeDef.expenseAccountCode
      ),
      memo: a.memo || "",
      openingBalanceOnly: false,
    })
  }, [])

  const normalizeAcqPeriod = React.useCallback((fromRaw: string, toRaw: string) => {
    let from = fromRaw.trim().slice(0, 10)
    let to = toRaw.trim().slice(0, 10)
    if (from && to && from > to) {
      const swap = from
      from = to
      to = swap
    }
    return { from, to }
  }, [])

  const displayAssets = React.useMemo(() => {
    const activeRows = assets.map((a) => ({ ...a, listStatus: "active" as const }))
    const disposedRows = disposedAssets.map((a) => ({ ...a, listStatus: "disposed" as const }))
    let rows =
      assetStatusFilter === "active"
        ? activeRows
        : assetStatusFilter === "disposed"
          ? disposedRows
          : [...activeRows, ...disposedRows]
    const { from, to } = normalizeAcqPeriod(appliedAcqDateFrom, appliedAcqDateTo)
    if (from || to) {
      rows = rows.filter((a) => {
        const d = String(a.acquisition_date || "").slice(0, 10)
        if (!d) return false
        if (from && d < from) return false
        if (to && d > to) return false
        return true
      })
    }
    const q = searchQuery.trim().toLowerCase()
    if (q) {
      rows = rows.filter((a) => {
        const code = String(a.asset_code || "").toLowerCase()
        const name = String(a.name || "").toLowerCase()
        return code.includes(q) || name.includes(q)
      })
    }
    return rows.sort((a, b) =>
      String(b.acquisition_date || "").localeCompare(String(a.acquisition_date || ""))
    )
  }, [
    assets,
    disposedAssets,
    assetStatusFilter,
    appliedAcqDateFrom,
    appliedAcqDateTo,
    searchQuery,
    normalizeAcqPeriod,
  ])

  const listSummary = React.useMemo(() => {
    const { from, to } = normalizeAcqPeriod(appliedAcqDateFrom, appliedAcqDateTo)
    let totalCost = 0
    let totalAccum = 0
    let totalBook = 0
    for (const a of displayAssets) {
      const cost = Number(a.acquisition_cost) || 0
      const accum = Number(a.accumulated_depreciation) || 0
      const book =
        a.book_value != null && Number.isFinite(Number(a.book_value))
          ? Number(a.book_value)
          : cost - accum
      totalCost += cost
      totalAccum += accum
      totalBook += book
    }
    return {
      count: displayAssets.length,
      totalCost,
      totalAccum,
      totalBook,
      periodFrom: from,
      periodTo: to,
    }
  }, [displayAssets, appliedAcqDateFrom, appliedAcqDateTo, normalizeAcqPeriod])

  const showAssetForm = editingId != null || showLegacyCreateForm

  const storeOptions = React.useMemo(() => {
    if (!isOffice) return [auth?.store || "All"]
    const uniq = Array.from(
      new Set(
        ["본사", ...((storeList || []).filter((s) => !OFFICE_STORES.includes(s) && !s.toLowerCase().includes("office")) || [])]
          .map((s) => String(s || "").trim())
          .filter(Boolean)
      )
    )
    return ["All", ...uniq]
  }, [isOffice, auth?.store, storeList])

  const yearMonthOptions = getBangkokRecentYearMonths(24)

  const accountSubjectDisplayName = React.useCallback(
    (s: AccountSubjectItem) => {
      const code = String(s.code || "").trim().toUpperCase()
      const meta = code ? CHART_OF_ACCOUNTS_BY_CODE[code] : undefined
      if (lang === "en") {
        return (s.nameEn || meta?.nameEn || s.name || meta?.nameKo || code).trim()
      }
      if (lang === "th") {
        return (s.nameTh || s.nameEn || meta?.nameEn || s.name || meta?.nameKo || code).trim()
      }
      return (meta?.nameKo || s.name || s.nameEn || meta?.nameEn || code).trim()
    },
    [lang]
  )

  const accountOptions = React.useMemo(() => {
    const uniq = new Map<string, AccountSubjectItem>()
    const defaultCodes: { code: string; type: string }[] = [
      { code: "1461", type: "asset" },
      { code: "1462", type: "asset" },
      { code: "1463", type: "asset" },
      { code: "1490", type: "asset" },
      { code: "1470", type: "asset" },
      { code: "1471", type: "asset" },
      { code: "1473", type: "asset" },
      { code: "5500", type: "expense" },
      { code: "4110", type: "revenue" },
      { code: "5520", type: "expense" },
    ]
    for (const { code, type } of defaultCodes) {
      const meta = CHART_OF_ACCOUNTS_BY_CODE[code]
      uniq.set(code, {
        code,
        name: meta?.nameKo ?? code,
        nameEn: meta?.nameEn ?? null,
        type,
        sortOrder: 0,
      })
    }
    for (const s of accountSubjects || []) {
      const code = String(s.code || "").trim().toUpperCase()
      if (!code) continue
      if (!uniq.has(code)) uniq.set(code, s)
    }
    return Array.from(uniq.values()).sort((a, b) => String(a.code).localeCompare(String(b.code)))
  }, [accountSubjects])

  const labelByCode = React.useCallback(
    (code: string, fallback: string) => {
      const c = String(code || "").trim().toUpperCase()
      if (!c) return fallback
      const hit = accountOptions.find((x) => String(x.code || "").trim().toUpperCase() === c)
      return hit ? `${c} · ${accountSubjectDisplayName(hit)}` : c
    },
    [accountOptions, accountSubjectDisplayName]
  )

  const appliedAcqPeriodRef = React.useRef({ from: "", to: "" })
  appliedAcqPeriodRef.current = {
    from: appliedAcqDateFrom,
    to: appliedAcqDateTo,
  }

  const loadAssets = React.useCallback(
    (period?: { from?: string; to?: string }) => {
      const { from, to } = normalizeAcqPeriod(
        period?.from ?? appliedAcqPeriodRef.current.from,
        period?.to ?? appliedAcqPeriodRef.current.to
      )
      setLoading(true)
      getFixedAssets({
        storeFilter: storeFilter !== "All" ? storeFilter : undefined,
        status: "active",
        dateFrom: from || undefined,
        dateTo: to || undefined,
      })
        .then((r) => setAssets((r.list || []) as FixedAssetRow[]))
        .catch(() => setAssets([]))
        .finally(() => setLoading(false))
    },
    [storeFilter, normalizeAcqPeriod]
  )

  const loadDisposedAssets = React.useCallback(
    (period?: { from?: string; to?: string }) => {
      const { from, to } = normalizeAcqPeriod(
        period?.from ?? appliedAcqPeriodRef.current.from,
        period?.to ?? appliedAcqPeriodRef.current.to
      )
      setLoading(true)
      getFixedAssets({
        storeFilter: storeFilter !== "All" ? storeFilter : undefined,
        status: "disposed",
        dateFrom: from || undefined,
        dateTo: to || undefined,
      })
        .then((r) => setDisposedAssets((r.list || []) as FixedAssetRow[]))
        .catch(() => setDisposedAssets([]))
        .finally(() => setLoading(false))
    },
    [storeFilter, normalizeAcqPeriod]
  )

  const applyAcqPeriodAndSearch = React.useCallback(
    (fromRaw: string, toRaw: string) => {
      const { from, to } = normalizeAcqPeriod(fromRaw, toRaw)
      setAcqDateFrom(from)
      setAcqDateTo(to)
      setAppliedAcqDateFrom(from)
      setAppliedAcqDateTo(to)
      loadAssets({ from, to })
      loadDisposedAssets({ from, to })
    },
    [normalizeAcqPeriod, loadAssets, loadDisposedAssets]
  )

  const runAssetListSearch = React.useCallback(() => {
    applyAcqPeriodAndSearch(acqDateFrom, acqDateTo)
  }, [acqDateFrom, acqDateTo, applyAcqPeriodAndSearch])

  const applyAcqPeriodPreset = React.useCallback(
    (preset: "thisMonth" | "lastMonth" | "thisYear") => {
      if (preset === "thisMonth") {
        const r = getBangkokMonthRange()
        applyAcqPeriodAndSearch(r.startStr, r.endStr)
        return
      }
      if (preset === "lastMonth") {
        const r = getBangkokMonthRangeWithOffset(-1)
        applyAcqPeriodAndSearch(r.start, r.end)
        return
      }
      const today = getBangkokTodayDateString()
      const year = today.slice(0, 4)
      applyAcqPeriodAndSearch(`${year}-01-01`, today)
    },
    [applyAcqPeriodAndSearch]
  )

  const exportAssetListExcel = React.useCallback(async () => {
    if (displayAssets.length === 0) {
      await appAlert(tt("pettyNoData", "No data to export."))
      return
    }
    const escapeXml = (s: string) =>
      String(s)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
    const headers = [
      tt("dep_code", "Code"),
      tt("dep_assetName", "Asset name"),
      t("pL_store"),
      tt("dep_listStatus", "Status"),
      tt("dep_assetType", "Asset type"),
      tt("dep_acquisitionDate", "Acquisition date"),
      tt("dep_readyToUseDate", "Ready-to-use date"),
      tt("dep_acquisitionCost", "Acquisition cost"),
      tt("dep_accumDepreciation", "Accum. depreciation"),
      tt("dep_bookValue", "Book value"),
      tt("dep_usefulLifeYears", "Useful life (years)"),
      tt("dep_paymentPlanCol", "Payment plan"),
    ]
    const rows: (string | number)[][] = [headers]
    for (const a of displayAssets) {
      const cost = Number(a.acquisition_cost) || 0
      const accum = Number(a.accumulated_depreciation) || 0
      const book =
        a.book_value != null && Number.isFinite(Number(a.book_value))
          ? Number(a.book_value)
          : cost - accum
      const linked = Number(a.expense_accrual_id || 0) > 0
      rows.push([
        a.asset_code || "",
        a.name || "",
        a.store_name || "",
        a.listStatus === "active"
          ? tt("dep_statusActive", "Active")
          : tt("dep_statusDisposed", "Disposed"),
        assetTypeLabel(a.asset_type || a.asset_account_code),
        a.acquisition_date || "",
        String(a.ready_to_use_date || a.acquisition_date || "").slice(0, 10),
        cost,
        accum,
        book,
        usefulLifeMonthsToYears(Number(a.useful_life_months) || 0),
        linked
          ? tt("dep_paymentPlanLinked", "Linked")
          : tt("dep_paymentPlanUnlinked", "Unlinked"),
      ])
    }
    const tableBody = `<table>
<tr class="head">${rows[0].map((c) => `<th>${escapeXml(String(c))}</th>`).join("")}</tr>
${rows
  .slice(1)
  .map((row) => `<tr>${row.map((c) => `<td>${escapeXml(String(c))}</td>`).join("")}</tr>`)
  .join("")}
</table>`
    const html = buildErpExcelHtmlDocument(
      tableBody,
      erpExcelSimpleTableStyle({ includeTh: true, withHead: true })
    )
    const { from, to } = normalizeAcqPeriod(appliedAcqDateFrom, appliedAcqDateTo)
    const suffix = from || to ? `_${from || "from"}_${to || "to"}` : ""
    triggerErpExcelHtmlDownload(html, `fixed-assets${suffix}.xls`)
  }, [
    displayAssets,
    appliedAcqDateFrom,
    appliedAcqDateTo,
    normalizeAcqPeriod,
    assetTypeLabel,
    t,
    tt,
  ])

  const loadEntries = React.useCallback(() => {
    setLoading(true)
    getDepreciationEntries({
      yearMonth,
      storeFilter: storeFilter !== "All" ? storeFilter : undefined,
    })
      .then((r) => {
        setEntries((r.list || []) as DepreciationEntryRow[])
        setEntriesTotal(r.totalAmount || 0)
      })
      .catch(() => {
        setEntries([])
        setEntriesTotal(0)
      })
      .finally(() => setLoading(false))
  }, [yearMonth, storeFilter])

  React.useEffect(() => {
    loadAssets()
    loadDisposedAssets()
  }, [loadAssets, loadDisposedAssets])

  React.useEffect(() => {
    getAccountSubjects({ excludeHeaders: true })
      .then((rows) => setAccountSubjects(rows || []))
      .catch(() => setAccountSubjects([]))
  }, [])

  const handleRunDepreciation = async (dryRun: boolean) => {
    setRunning(true)
    try {
      const res = await runDepreciation({
        yearMonth,
        storeFilter: storeFilter !== "All" ? storeFilter : undefined,
        dryRun,
      })
      if (res.success) {
        await appAlert(translateApiMessage(res.message, t) || res.message || (dryRun ? tt("deprPreviewDone", "Preview completed") : tt("deprPostingDone", "Journal posting completed")))
        if (!dryRun) {
          loadEntries()
          loadAssets()
        }
      } else {
        await appAlert(`${tt("msg_error_prefix", "Error: ")}${(res as { error?: string }).error || ""}`)
      }
    } catch (e) {
      await appAlert(String(e))
    } finally {
      setRunning(false)
    }
  }

  const handleSaveAsset = async () => {
    if (!editingId && !canLegacyCreate) {
      await appAlert(
        tt(
          "dep_createBlockedUseExpense",
          "New fixed assets must be registered in Expense Management → Expense Register (type: Fixed Asset)."
        )
      )
      return
    }
    if (!form.name.trim()) {
      await appAlert(tt("deprAssetNameRequired", "Please enter asset name."))
      return
    }
    if (!form.acquisitionDate || !/^\d{4}-\d{2}-\d{2}$/.test(form.acquisitionDate)) {
      await appAlert(tt("deprAcquisitionDateRequired", "Please enter acquisition date (YYYY-MM-DD)."))
      return
    }
    const cost = Number(String(form.acquisitionCost).replace(/,/g, ""))
    if (isNaN(cost) || cost < 0) {
      await appAlert(tt("deprAcquisitionCostRequired", "Please enter acquisition cost."))
      return
    }
    if (!editingId && !form.openingBalanceOnly) {
      const store = String(form.storeName || "").trim()
      if (!store || store.toLowerCase() === "all") {
        await appAlert(
          tt(
            "dep_paymentPlanNeedsStore",
            "To create a payment plan, select a store (not All). Or check Opening balance only."
          )
        )
        return
      }
    }
    setSaving(true)
    try {
      const res = await saveFixedAsset({
        id: editingId ?? undefined,
        assetCode: form.assetCode.trim() || undefined,
        name: form.name.trim(),
        storeName: form.storeName || "All",
        acquisitionDate: form.acquisitionDate,
        acquisitionCost: cost,
        residualRate: Number(form.residualRate) || 0,
        usefulLifeMonths: Number(form.usefulLifeMonths) || usefulLifeYearsToMonths(Number(form.usefulLifeYears) || 5),
        assetAccountCode: form.assetAccountCode,
        accumulatedDepreciationAccountCode: form.accumulatedDepreciationAccountCode,
        depreciationExpenseAccountCode: form.depreciationExpenseAccountCode,
        assetType: form.assetType,
        readyToUseDate: form.readyToUseDate || form.acquisitionDate,
        memo: form.memo.trim() || undefined,
        openingBalanceOnly: !editingId ? !!form.openingBalanceOnly : undefined,
      })
      if (res.success) {
        if (res.message) {
          await appAlert(translateApiMessage(res.message, t) || res.message)
        }
        resetAssetForm()
        loadAssets()
        loadDisposedAssets()
      } else {
        await appAlert(translateApiMessage(res.message, t) || res.message || tt("msg_save_fail", "Save failed"))
      }
    } catch (e) {
      await appAlert(String(e))
    } finally {
      setSaving(false)
    }
  }

  const handleCreatePaymentPlan = async (asset: FixedAssetRow) => {
    const id = Number(asset.id || 0)
    if (!id || !canLegacyCreate) return
    const store = String(asset.store_name || "").trim()
    if (!store || store.toLowerCase() === "all") {
      await appAlert(
        tt(
          "dep_paymentPlanNeedsStoreEdit",
          "Set the asset store first (edit), then create the payment plan. Store must match the bank account store."
        )
      )
      return
    }
    const ok = await appConfirm({
      title: tt("dep_createPaymentPlanTitle", "Create payment plan"),
      description: tt(
        "dep_createPaymentPlanConfirm",
        "Create an expense payment plan for this asset so you can link the bank withdrawal? Amount and store must match."
      ),
      confirmText: tt("dep_createPaymentPlan", "Create payment plan"),
      cancelText: t("cancel"),
    })
    if (!ok) return
    setStatusUpdating(true)
    try {
      const res = await createFixedAssetPaymentPlan({ id })
      await appAlert(translateApiMessage(res.message, t) || res.message || (res.success ? "OK" : tt("msg_error_prefix", "Error")))
      if (res.success) {
        loadAssets()
        loadDisposedAssets()
      }
    } catch (e) {
      await appAlert(String(e))
    } finally {
      setStatusUpdating(false)
    }
  }

  const handleDisposeAsset = async (asset: FixedAssetRow) => {
    const id = Number(asset.id || 0)
    if (!id) return
    const ok = await appConfirm({
      title: tt("dep_disposeConfirmTitle", "Dispose Asset"),
      description: `${asset.name || tt("dep_thisAsset", "this asset")}${tt("dep_disposeConfirmQuestion", " - proceed with disposal?")}`,
      confirmText: tt("dep_dispose", "Dispose"),
      cancelText: t("cancel"),
    })
    if (!ok) return
    setStatusUpdating(true)
    try {
      const proceeds = Math.max(0, Number(String(disposalProceeds).replace(/,/g, "")) || 0)
      const res = await setFixedAssetStatus({
        id,
        action: "dispose",
        disposedAt: disposeDate,
        disposalProceeds: proceeds,
        disposalGainAccountCode,
        disposalLossAccountCode,
        memo: disposalMemo.trim() || asset.memo || undefined,
      })
      if (!res.success) {
        await appAlert(translateApiMessage(res.message, t) || res.message || tt("dep_disposeFailed", "Failed to process disposal."))
      }
      loadAssets()
      loadDisposedAssets()
    } catch (e) {
      await appAlert(String(e))
    } finally {
      setStatusUpdating(false)
    }
  }

  const handleRestoreAsset = async (asset: FixedAssetRow) => {
    const id = Number(asset.id || 0)
    if (!id) return
    const ok = await appConfirm({
      title: tt("dep_restoreConfirmTitle", "Restore Asset"),
      description: `${asset.name || tt("dep_thisAsset", "this asset")}${tt("dep_restoreConfirmQuestion", " - restore to active assets?")}`,
      confirmText: tt("dep_restore", "Restore"),
      cancelText: t("cancel"),
    })
    if (!ok) return
    setStatusUpdating(true)
    try {
      const res = await setFixedAssetStatus({ id, action: "restore", memo: asset.memo || undefined })
      if (!res.success) {
        await appAlert(translateApiMessage(res.message, t) || res.message || tt("dep_restoreFailed", "Failed to restore asset."))
      }
      loadAssets()
      loadDisposedAssets()
    } catch (e) {
      await appAlert(String(e))
    } finally {
      setStatusUpdating(false)
    }
  }

  const handleDeleteAsset = async (asset: FixedAssetRow) => {
    const id = Number(asset.id || 0)
    if (!id) return
    if (!canLegacyCreate) {
      await appAlert(tt("dep_deleteDenied", "Only HQ/Accounting can delete assets."))
      return
    }
    const ok = await appConfirm({
      title: tt("dep_deleteConfirmTitle", "Delete asset"),
      description: tt(
        "dep_deleteConfirmDesc",
        "Delete this duplicate or mistaken register? Depreciation posted assets cannot be deleted (use Dispose). Bank payments are not reversed."
      ) + `\n${asset.asset_code || ""} ${asset.name || ""}`,
      confirmText: tt("dep_delete", "Delete"),
      cancelText: t("cancel"),
    })
    if (!ok) return
    setStatusUpdating(true)
    try {
      const res = await deleteFixedAsset({ id })
      if (!res.success) {
        await appAlert(translateApiMessage(res.message, t) || res.message || tt("dep_deleteFailed", "Failed to delete asset."))
        return
      }
      if (editingId === id) resetAssetForm()
      loadAssets()
      loadDisposedAssets()
    } catch (e) {
      await appAlert(String(e))
    } finally {
      setStatusUpdating(false)
    }
  }

  const formatBaht = (n: number) => `฿${(n ?? 0).toLocaleString()}`

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="pt-4">
          <Tabs defaultValue="assets">
            <AdminTabsBarWithHelp>
              <TabsList className={adminTabsListRowCn}>
                  <TabsTrigger value="assets" className={adminTabsTriggerCn}>
                    {tt("dep_assetLedgerTab", "Asset Ledger")}
                  </TabsTrigger>
                  <TabsTrigger value="depreciation" className={adminTabsTriggerCn}>
                    {t("dep_runDepreciation")}
                  </TabsTrigger>
                  <TabsTrigger value="disposal" className={adminTabsTriggerCn}>
                    {tt("dep_disposalTab", "Asset Disposal")}
                  </TabsTrigger>
                </TabsList>
          </AdminTabsBarWithHelp>

            <TabsContent value="assets" className={cn(adminTabsContentFlushCn, "space-y-4 pt-4")}>
              <div className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-sm text-muted-foreground">
                {tt(
                  "dep_acquireViaExpenseHint",
                  "Register new acquisitions in Expense Management → Expense Register (type: Fixed Asset). This screen is for list, edit, depreciation, and disposal."
                )}
              </div>

              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">{t("pL_store")}</div>
                  <Select value={storeFilter} onValueChange={setStoreFilter}>
                    <SelectTrigger className="w-[140px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {storeOptions.map((s) => (
                        <SelectItem key={s} value={s}>{storeOptionLabel(s)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">{tt("dep_listStatus", "Status")}</div>
                  <Select
                    value={assetStatusFilter}
                    onValueChange={(v) => setAssetStatusFilter(v as "active" | "disposed" | "all")}
                  >
                    <SelectTrigger className="w-[140px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">{tt("dep_statusActive", "Active")}</SelectItem>
                      <SelectItem value="disposed">{tt("dep_statusDisposed", "Disposed")}</SelectItem>
                      <SelectItem value="all">{t("all")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">
                    {tt("dep_listAcqPeriod", "Acquisition period")}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Input
                      type="date"
                      className="w-[140px]"
                      value={acqDateFrom}
                      onChange={(e) => setAcqDateFrom(e.target.value)}
                      aria-label={t("dateFrom")}
                    />
                    <span className="text-xs text-muted-foreground shrink-0">~</span>
                    <Input
                      type="date"
                      className="w-[140px]"
                      value={acqDateTo}
                      onChange={(e) => setAcqDateTo(e.target.value)}
                      aria-label={t("dateTo")}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-9"
                      disabled={loading}
                      onClick={() => applyAcqPeriodPreset("thisMonth")}
                    >
                      {tt("dep_presetThisMonth", "This month")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-9"
                      disabled={loading}
                      onClick={() => applyAcqPeriodPreset("lastMonth")}
                    >
                      {tt("dep_presetLastMonth", "Last month")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-9"
                      disabled={loading}
                      onClick={() => applyAcqPeriodPreset("thisYear")}
                    >
                      {tt("dep_presetThisYear", "This year")}
                    </Button>
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">{tt("dep_listSearch", "Search")}</div>
                  <Input
                    className="w-[200px]"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={tt("dep_listSearchPh", "Code or asset name")}
                  />
                </div>
                <Button size="sm" onClick={runAssetListSearch} disabled={loading}>
                  <Search className="h-4 w-4 mr-1" />
                  {t("btn_query")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={loading || displayAssets.length === 0}
                  onClick={() => void exportAssetListExcel()}
                >
                  <FileSpreadsheet className="h-4 w-4 mr-1" />
                  {tt("excelBtn", "Excel")}
                </Button>
                <Button size="sm" variant="outline" asChild>
                  <Link href="/admin/expense-management?tab=expenseRegister&category=fixed_asset">
                    <ExternalLink className="h-4 w-4 mr-1" />
                    {tt("dep_goExpenseRegister", "Expense Register")}
                  </Link>
                </Button>
                {canLegacyCreate ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      resetAssetForm()
                      setShowLegacyCreateForm(true)
                    }}
                  >
                    <Plus className="h-4 w-4 mr-1" />
                    {tt("dep_legacyCreateBtn", "Exception register (HQ/Accounting)")}
                  </Button>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-4 text-sm">
                {(listSummary.periodFrom || listSummary.periodTo) && (
                  <span className="text-muted-foreground">
                    {tt("dep_listAcqPeriod", "Acquisition period")}:{" "}
                    <span className="font-medium text-foreground">
                      {listSummary.periodFrom || "…"} ~ {listSummary.periodTo || "…"}
                    </span>
                  </span>
                )}
                <span>
                  {tt("dep_listCount", "Count")}:{" "}
                  <span className="font-medium">{listSummary.count.toLocaleString()}</span>
                </span>
                <span>
                  {tt("dep_listTotalCost", "Total acquisition cost")}:{" "}
                  <span className="font-mono font-medium">{formatBaht(listSummary.totalCost)}</span>
                </span>
                <span>
                  {tt("dep_listTotalAccum", "Accum. depreciation")}:{" "}
                  <span className="font-mono font-medium">{formatBaht(listSummary.totalAccum)}</span>
                </span>
                <span>
                  {tt("dep_listTotalBook", "Total book value")}:{" "}
                  <span className="font-mono font-medium">{formatBaht(listSummary.totalBook)}</span>
                </span>
              </div>

              <AdminTableScroll className="rounded-lg border" hint={false}>
                <table className="w-full text-sm">
                  <thead className="bg-muted/40">
                    <tr className="border-b">
                      <th className="py-2 px-2 text-left">{t("dep_code")}</th>
                      <th className="py-2 px-2 text-left">{t("dep_assetName")}</th>
                      <th className="py-2 px-2 text-left">{t("pL_store")}</th>
                      <th className="py-2 px-2 text-center">{tt("dep_listStatus", "Status")}</th>
                      <th className="py-2 px-2 text-left">{tt("dep_assetType", "Asset type")}</th>
                      <th className="py-2 px-2 text-right">{t("dep_acquisitionDate")}</th>
                      <th className="py-2 px-2 text-right">{tt("dep_readyToUseDate", "Ready-to-use date")}</th>
                      <th className="py-2 px-2 text-right">{t("dep_acquisitionCost")}</th>
                      <th className="py-2 px-2 text-right">{tt("dep_accumDepreciation", "Accum. depreciation")}</th>
                      <th className="py-2 px-2 text-right">{tt("dep_bookValue", "Book value")}</th>
                      <th className="py-2 px-2 text-right">{tt("dep_usefulLifeYears", "Useful life (years)")}</th>
                      <th className="py-2 px-2 text-center">{tt("dep_paymentPlanCol", "Payment plan")}</th>
                      <th className="py-2 px-2 text-left">{tt("dep_accountMapping", "Account Mapping")}</th>
                      <th className="py-2 px-2 text-center">{t("actions")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayAssets.map((a) => {
                      const cost = Number(a.acquisition_cost) || 0
                      const accum = Number(a.accumulated_depreciation) || 0
                      const book =
                        a.book_value != null && Number.isFinite(Number(a.book_value))
                          ? Number(a.book_value)
                          : cost - accum
                      const paymentLinked = Number(a.expense_accrual_id || 0) > 0
                      return (
                      <tr key={`${a.listStatus}-${a.id}`} className="border-b hover:bg-muted/20">
                        <td className="py-2 px-2 font-mono text-sm">{a.asset_code || "-"}</td>
                        <td className="py-2 px-2">{a.name}</td>
                        <td className="py-2 px-2">{a.store_name}</td>
                        <td className="py-2 px-2 text-center">
                          <span
                            className={cn(
                              "inline-flex rounded px-2 py-0.5 text-sm",
                              a.listStatus === "active"
                                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                                : "bg-muted text-muted-foreground"
                            )}
                          >
                            {a.listStatus === "active"
                              ? tt("dep_statusActive", "Active")
                              : tt("dep_statusDisposed", "Disposed")}
                          </span>
                        </td>
                        <td className="py-2 px-2 whitespace-nowrap text-sm">
                          {assetTypeLabel(a.asset_type || a.asset_account_code)}
                        </td>
                        <td className="py-2 px-2 text-right whitespace-nowrap">{a.acquisition_date || "-"}</td>
                        <td className="py-2 px-2 text-right whitespace-nowrap">
                          {String(a.ready_to_use_date || a.acquisition_date || "-").slice(0, 10)}
                        </td>
                        <td className="py-2 px-2 text-right font-mono whitespace-nowrap">
                          {formatBaht(cost)}
                        </td>
                        <td className="py-2 px-2 text-right font-mono whitespace-nowrap">
                          {formatBaht(accum)}
                        </td>
                        <td className="py-2 px-2 text-right font-mono whitespace-nowrap">
                          {formatBaht(book)}
                        </td>
                        <td className="py-2 px-2 text-right whitespace-nowrap">
                          {usefulLifeMonthsToYears(Number(a.useful_life_months) || 0)}
                          <span className="ml-1 text-xs text-muted-foreground">
                            ({a.useful_life_months} {t("dep_months")})
                          </span>
                        </td>
                        <td className="py-2 px-2 text-center">
                          {a.listStatus === "active" && !paymentLinked ? (
                            <span className="inline-flex rounded px-2 py-0.5 text-xs bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                              {tt("dep_paymentPlanUnlinked", "Unlinked")}
                            </span>
                          ) : a.listStatus === "active" && paymentLinked ? (
                            <span className="inline-flex rounded px-2 py-0.5 text-xs bg-muted text-muted-foreground">
                              {tt("dep_paymentPlanLinked", "Linked")}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="py-2 px-2 text-sm min-w-[180px]">
                          <div>{labelByCode(String(a.asset_account_code || ""), "1460")}</div>
                          <div className="text-muted-foreground">
                            {labelByCode(String(a.accumulated_depreciation_account_code || ""), "1470")}
                          </div>
                          <div className="text-muted-foreground">
                            {labelByCode(String(a.depreciation_expense_account_code || ""), "5500")}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-center">
                          <div className="inline-flex items-center justify-center gap-0.5">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setScheduleAsset(a)}
                              title={tt("dep_viewSchedule", "Depreciation schedule")}
                            >
                              <CalendarRange className="h-4 w-4" />
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => fillFormFromAsset(a)}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                            {canLegacyCreate && a.listStatus === "active" && !paymentLinked ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={statusUpdating}
                                onClick={() => void handleCreatePaymentPlan(a)}
                                title={tt("dep_createPaymentPlan", "Create payment plan")}
                              >
                                <Link2 className="h-4 w-4" />
                              </Button>
                            ) : null}
                            {canLegacyCreate && a.listStatus === "active" ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-destructive hover:text-destructive"
                                disabled={statusUpdating}
                                onClick={() => void handleDeleteAsset(a)}
                                title={tt("dep_delete", "Delete")}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                      )
                    })}
                  </tbody>
                </table>
                {!loading && displayAssets.length === 0 && (
                  <p className="py-8 text-center text-muted-foreground text-sm">{t("dep_noAssets")}</p>
                )}
              </AdminTableScroll>

              {showAssetForm ? (
                <div className="border rounded-lg p-4 space-y-3 bg-muted/10">
                  <div className="text-sm font-medium">
                    {editingId
                      ? tt("dep_editFormTitle", "Edit asset")
                      : tt("dep_legacyCreateFormTitle", "Exception register (opening balance / legacy)")}
                  </div>
                  {!editingId && canLegacyCreate ? (
                    <p className="text-xs text-amber-700 dark:text-amber-300">
                      {tt(
                        "dep_legacyCreateHint",
                        "HQ/Accounting: registers the asset and creates a payment plan for bank link by default. Check Opening balance only to skip the payment plan."
                      )}
                    </p>
                  ) : null}
                  {!editingId && canLegacyCreate ? (
                    <label className="flex items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={!!form.openingBalanceOnly}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, openingBalanceOnly: e.target.checked }))
                        }
                      />
                      <span>
                        {tt(
                          "dep_openingBalanceOnly",
                          "Opening balance only (no payment plan / acquisition journal)"
                        )}
                      </span>
                    </label>
                  ) : null}
                  <div className="grid gap-2 grid-cols-2 md:grid-cols-4">
                    <Input
                      placeholder={t("dep_assetCode")}
                      value={form.assetCode}
                      onChange={(e) => setForm((f) => ({ ...f, assetCode: e.target.value }))}
                    />
                    <Input
                      placeholder={`${t("dep_assetName")} *`}
                      value={form.name}
                      onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    />
                    <Select value={form.storeName} onValueChange={(v) => setForm((f) => ({ ...f, storeName: v }))}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {storeOptions.map((s) => (
                          <SelectItem key={s} value={s}>{storeOptionLabel(s)}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select
                      value={form.assetType}
                      onValueChange={(v) => applyAssetTypeToForm(v as FixedAssetTypeCode)}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={tt("dep_assetType", "Asset type")} />
                      </SelectTrigger>
                      <SelectContent>
                        {FIXED_ASSET_TYPES.map((type) => (
                          <SelectItem key={type.code} value={type.code}>
                            {assetTypeLabel(type.code)} ({type.assetAccountCode})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      type="date"
                      placeholder={t("dep_acquisitionDate")}
                      value={form.acquisitionDate}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          acquisitionDate: e.target.value,
                          readyToUseDate: f.readyToUseDate || e.target.value,
                        }))
                      }
                    />
                    <Input
                      type="date"
                      placeholder={tt("dep_readyToUseDate", "Ready-to-use date")}
                      value={form.readyToUseDate}
                      onChange={(e) => setForm((f) => ({ ...f, readyToUseDate: e.target.value }))}
                    />
                    <Input
                      placeholder={t("dep_acquisitionCost")}
                      value={form.acquisitionCost}
                      onChange={(e) => setForm((f) => ({ ...f, acquisitionCost: e.target.value }))}
                    />
                    <Input
                      placeholder={t("dep_residualRate")}
                      value={form.residualRate}
                      onChange={(e) => setForm((f) => ({ ...f, residualRate: e.target.value }))}
                    />
                    <Input
                      placeholder={tt("dep_usefulLifeYears", "Useful life (years)")}
                      value={form.usefulLifeYears}
                      onChange={(e) => {
                        const years = e.target.value
                        const months = usefulLifeYearsToMonths(Number(years) || 0)
                        setForm((f) => ({
                          ...f,
                          usefulLifeYears: years,
                          usefulLifeMonths: String(months),
                        }))
                      }}
                    />
                    <div className="rounded-md border px-2 py-1.5 text-xs text-muted-foreground">
                      {tt("dep_depRatePct", "Depreciation rate %")}:{" "}
                      <span className="font-mono text-foreground">
                        {straightLineDepreciationRatePct(Number(form.usefulLifeYears) || 5)}%
                      </span>
                      <span className="ml-2">
                        ({form.usefulLifeMonths} {t("dep_months")})
                      </span>
                    </div>
                    <Select
                      value={form.assetAccountCode}
                      onValueChange={(v) => setForm((f) => ({ ...f, assetAccountCode: v }))}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={tt("dep_assetAccountCode", "Asset account code")} />
                      </SelectTrigger>
                      <SelectContent>
                        {accountOptions.map((a) => (
                          <SelectItem key={`asset-${a.code}`} value={String(a.code)}>
                            {String(a.code)} · {accountSubjectDisplayName(a)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select
                      value={form.accumulatedDepreciationAccountCode}
                      onValueChange={(v) => setForm((f) => ({ ...f, accumulatedDepreciationAccountCode: v }))}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={tt("dep_accumDepAccountCode", "Accumulated depreciation account code")} />
                      </SelectTrigger>
                      <SelectContent>
                        {accountOptions.map((a) => (
                          <SelectItem key={`accum-${a.code}`} value={String(a.code)}>
                            {String(a.code)} · {accountSubjectDisplayName(a)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select
                      value={form.depreciationExpenseAccountCode}
                      onValueChange={(v) => setForm((f) => ({ ...f, depreciationExpenseAccountCode: v }))}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={tt("dep_expenseAccountCode", "Depreciation expense account code")} />
                      </SelectTrigger>
                      <SelectContent>
                        {accountOptions.map((a) => (
                          <SelectItem key={`exp-${a.code}`} value={String(a.code)}>
                            {String(a.code)} · {accountSubjectDisplayName(a)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={handleSaveAsset} disabled={saving}>
                      {editingId ? t("dep_edit") : t("dep_register")}
                    </Button>
                    <Button size="sm" variant="outline" onClick={resetAssetForm}>
                      {t("cancel")}
                    </Button>
                  </div>
                </div>
              ) : null}
            </TabsContent>

            <TabsContent value="depreciation" className={cn(adminTabsContentFlushCn, "space-y-4 pt-4")}>
              <div className="flex flex-wrap items-center gap-3">
                <Select value={yearMonth} onValueChange={setYearMonth}>
                  <SelectTrigger className="w-[140px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {yearMonthOptions.map((ym) => (
                      <SelectItem key={ym} value={ym}>{ym}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={storeFilter} onValueChange={setStoreFilter}>
                  <SelectTrigger className="w-[140px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {storeOptions.map((s) => (
                      <SelectItem key={s} value={s}>{storeOptionLabel(s)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button size="sm" onClick={loadEntries} disabled={loading}>
                  <Search className="h-4 w-4 mr-1" />
                  {t("dep_queryEntries")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleRunDepreciation(true)}
                  disabled={running}
                >
                  <Calculator className="h-4 w-4 mr-1" />
                  {t("dep_preview")}
                </Button>
                <Button
                  size="sm"
                  onClick={() => handleRunDepreciation(false)}
                  disabled={running}
                >
                  {t("dep_runWithPosting")}
                </Button>
              </div>

              <div className="text-sm text-muted-foreground">
                {yearMonth} {t("dep_entriesTotal")}: <span className="font-mono font-medium">{formatBaht(entriesTotal)}</span>
              </div>

              <AdminTableScroll hint={false}>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b">
                      <th className="py-2 text-left">{t("dep_assetCol")}</th>
                      <th className="py-2 text-left">{t("pL_store")}</th>
                      <th className="py-2 text-right">{t("dep_depreciationDate")}</th>
                      <th className="py-2 text-right">{t("dep_amount")}</th>
                      <th className="py-2 text-center">{t("dep_journalEntry")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((e, i) => (
                      <tr key={i} className="border-b">
                        <td className="py-2">{e.assetName}</td>
                        <td className="py-2">{e.storeName}</td>
                        <td className="py-2 text-right">{e.accounting_date}</td>
                        <td className="py-2 text-right font-mono">{formatBaht(e.amount ?? 0)}</td>
                        <td className="py-2 text-center">{e.journal_entry_id ? "O" : "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!loading && entries.length === 0 && (
                  <p className="py-4 text-center text-muted-foreground text-sm">{t("dep_noEntries")}</p>
                )}
              </AdminTableScroll>
            </TabsContent>

            <TabsContent value="disposal" className={cn(adminTabsContentFlushCn, "space-y-4 pt-4")}>
              <div className="flex flex-wrap items-end gap-3">
                <Select value={storeFilter} onValueChange={setStoreFilter}>
                  <SelectTrigger className="w-[160px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {storeOptions.map((s) => (
                      <SelectItem key={s} value={s}>
                        {storeOptionLabel(s)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">{tt("dep_disposalDate", "Disposal Date")}</div>
                  <Input type="date" value={disposeDate} onChange={(e) => setDisposeDate(e.target.value)} className="w-[170px]" />
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">{tt("dep_disposalProceeds", "Disposal Proceeds")}</div>
                  <Input
                    className="w-[160px]"
                    placeholder="0"
                    value={disposalProceeds}
                    onChange={(e) => setDisposalProceeds(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">{tt("dep_disposalGainAccount", "Disposal Gain Account")}</div>
                  <Select value={disposalGainAccountCode} onValueChange={setDisposalGainAccountCode}>
                    <SelectTrigger className="w-[210px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {accountOptions.map((a) => (
                        <SelectItem key={`gain-${a.code}`} value={String(a.code)}>
                          {String(a.code)} · {accountSubjectDisplayName(a)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">{tt("dep_disposalLossAccount", "Disposal Loss Account")}</div>
                  <Select value={disposalLossAccountCode} onValueChange={setDisposalLossAccountCode}>
                    <SelectTrigger className="w-[210px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {accountOptions.map((a) => (
                        <SelectItem key={`loss-${a.code}`} value={String(a.code)}>
                          {String(a.code)} · {accountSubjectDisplayName(a)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">{tt("dep_disposalMemoOptional", "Disposal Memo (Optional)")}</div>
                  <Input
                    className="w-[240px]"
                    value={disposalMemo}
                    onChange={(e) => setDisposalMemo(e.target.value)}
                    placeholder={tt("dep_autoPostingMemo", "Auto-posting memo")}
                  />
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    loadAssets()
                    loadDisposedAssets()
                  }}
                  disabled={loading}
                >
                  <Search className="h-4 w-4 mr-1" />
                  {tt("dep_refreshList", "Refresh List")}
                </Button>
              </div>

              <Card>
                <CardContent className="pt-4 space-y-2">
                  <div className="text-sm font-medium">{tt("dep_activeAssetsDisposable", "Active Assets (Disposal Available)")}</div>
                  <AdminTableScroll hint={false}>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b">
                          <th className="py-2 text-left">{t("dep_code")}</th>
                          <th className="py-2 text-left">{t("dep_assetName")}</th>
                          <th className="py-2 text-left">{t("pL_store")}</th>
                          <th className="py-2 text-right">{t("dep_acquisitionCost")}</th>
                          <th className="py-2 text-left">{tt("dep_mappingAccount", "Mapped Account")}</th>
                          <th className="py-2 text-right">{t("actions")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {assets.map((a) => (
                          <tr key={`active-${a.id}`} className="border-b">
                            <td className="py-2">{a.asset_code}</td>
                            <td className="py-2">{a.name}</td>
                            <td className="py-2">{a.store_name}</td>
                            <td className="py-2 text-right font-mono">{formatBaht(Number(a.acquisition_cost || 0))}</td>
                            <td className="py-2 text-sm">
                              <div>{labelByCode(String(a.asset_account_code || ""), "1460")}</div>
                              <div className="text-muted-foreground">{labelByCode(String(a.accumulated_depreciation_account_code || ""), "1470")}</div>
                            </td>
                            <td className="py-2 text-right">
                              <Button
                                size="sm"
                                variant="destructive"
                                onClick={() => void handleDisposeAsset(a)}
                                disabled={statusUpdating}
                              >
                                <Trash2 className="h-4 w-4 mr-1" />
                                {tt("dep_dispose", "Dispose")}
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!loading && assets.length === 0 ? (
                      <div className="py-4 text-center text-muted-foreground text-sm">{tt("dep_noDisposableAssets", "No active assets available for disposal.")}</div>
                    ) : null}
                  </AdminTableScroll>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-4 space-y-2">
                  <div className="text-sm font-medium">{tt("dep_disposedAssetsRestorable", "Disposed Assets (Restorable)")}</div>
                  <AdminTableScroll hint={false}>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b">
                          <th className="py-2 text-left">{t("dep_code")}</th>
                          <th className="py-2 text-left">{t("dep_assetName")}</th>
                          <th className="py-2 text-left">{t("pL_store")}</th>
                          <th className="py-2 text-right">{tt("dep_disposedDate", "Disposed Date")}</th>
                          <th className="py-2 text-right">{tt("dep_disposalPrice", "Disposal Price")}</th>
                          <th className="py-2 text-right">{tt("dep_disposalGainLoss", "Disposal Gain/Loss")}</th>
                          <th className="py-2 text-center">{t("dep_journalEntry")}</th>
                          <th className="py-2 text-right">{t("actions")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {disposedAssets.map((a) => (
                          <tr key={`disposed-${a.id}`} className="border-b">
                            <td className="py-2">{a.asset_code}</td>
                            <td className="py-2">{a.name}</td>
                            <td className="py-2">{a.store_name}</td>
                            <td className="py-2 text-right">{String(a.disposed_at || "-")}</td>
                            <td className="py-2 text-right font-mono">{formatBaht(Number(a.disposed_proceeds || 0))}</td>
                            <td className="py-2 text-right font-mono">{formatBaht(Number(a.disposal_gain_loss_amount || 0))}</td>
                            <td className="py-2 text-center">{a.disposal_journal_entry_id ? "O" : "-"}</td>
                            <td className="py-2 text-right">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => void handleRestoreAsset(a)}
                                disabled={statusUpdating}
                              >
                                <RotateCcw className="h-4 w-4 mr-1" />
                                {tt("dep_restore", "Restore")}
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!loading && disposedAssets.length === 0 ? (
                      <div className="py-4 text-center text-muted-foreground text-sm">{tt("dep_noDisposedAssets", "No disposed assets.")}</div>
                    ) : null}
                  </AdminTableScroll>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      <Dialog open={scheduleAsset != null} onOpenChange={(open) => !open && setScheduleAsset(null)}>
        <DialogContent className="max-h-[min(85vh,720px)] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {tt("dep_scheduleTitle", "Full-life depreciation schedule")}
              {scheduleAsset?.name ? ` · ${scheduleAsset.name}` : ""}
            </DialogTitle>
          </DialogHeader>
          {scheduleAsset ? (
            (() => {
              const ready = String(
                scheduleAsset.ready_to_use_date || scheduleAsset.acquisition_date || ""
              ).slice(0, 10)
              const schedule = buildDepreciationSchedule({
                acquisitionCost: Number(scheduleAsset.acquisition_cost) || 0,
                residualRate: Number(scheduleAsset.residual_rate) || 0,
                usefulLifeMonths: Number(scheduleAsset.useful_life_months) || 60,
                readyToUseDate: ready,
              })
              return (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-3 text-sm">
                    <span>
                      {tt("dep_readyToUseDate", "Ready-to-use date")}:{" "}
                      <span className="font-medium">{ready || "-"}</span>
                    </span>
                    <span>
                      {tt("dep_scheduleEnd", "Depreciation end date")}:{" "}
                      <span className="font-medium">{schedule.endDate}</span>
                    </span>
                    <span>
                      {tt("dep_monthlyDep", "Monthly depreciation")}:{" "}
                      <span className="font-mono font-medium">{formatBaht(schedule.monthlyFull)}</span>
                    </span>
                    <span>
                      {tt("dep_yearlyDep", "Yearly depreciation")}:{" "}
                      <span className="font-mono font-medium">{formatBaht(schedule.yearlyFull)}</span>
                    </span>
                  </div>
                  <AdminTableScroll hint={false} className="max-h-[50vh] rounded-md border">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-background">
                        <tr className="border-b text-muted-foreground">
                          <th className="px-2 py-1.5 text-left">{tt("dep_scheduleMonth", "Year-month")}</th>
                          <th className="px-2 py-1.5 text-right">{tt("dep_scheduleAmount", "Month amount")}</th>
                          <th className="px-2 py-1.5 text-right">{tt("dep_scheduleAccum", "Accumulated")}</th>
                          <th className="px-2 py-1.5 text-right">{tt("dep_scheduleNbv", "Book value")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {schedule.rows.map((row) => (
                          <tr key={row.yearMonth} className="border-b">
                            <td className="px-2 py-1.5 tabular-nums">{row.yearMonth}</td>
                            <td className="px-2 py-1.5 text-right font-mono">{formatBaht(row.amount)}</td>
                            <td className="px-2 py-1.5 text-right font-mono">{formatBaht(row.accum)}</td>
                            <td className="px-2 py-1.5 text-right font-mono">{formatBaht(row.nbv)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </AdminTableScroll>
                </div>
              )
            })()
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
