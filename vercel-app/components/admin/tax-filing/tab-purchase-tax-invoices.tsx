"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent } from "@/components/ui/card"
import { AdminTableScroll } from "@/components/erp/admin-responsive-list"
import { useLang } from "@/lib/lang-context"
import { tr, useT } from "@/lib/i18n"
import { useAuth } from "@/lib/auth-context"
import { canWriteAccountingCompliance } from "@/lib/accounting-auth"
import {
  bulkSavePurchaseTaxInvoices,
  deletePurchaseTaxInvoice,
  deletePurchaseTaxInvoices,
  getAdminVendors,
  getPurchaseTaxInvoices,
  getThaiTaxFilingSummary,
  savePurchaseTaxInvoice,
  type PurchaseTaxInvoiceDto,
  apiFetch,
} from "@/lib/api-client"
import { TaxBooksFilingBridge } from "@/components/admin/tax-filing/tax-books-filing-bridge"
import {
  digitsTin13,
  formatPp30Amount2,
  formatSellerBranch,
  displaySellerBranchForUi,
  isLikelyTaxInvoiceCopy,
  findPurchaseInvoiceConflict,
  purchaseTaxDocMonthMismatch,
  partitionPurchaseTaxReviewForSave,
  purchaseTaxEffectiveClaimMonth,
  purchaseTaxReviewRowsInScanOrder,
  sortPurchaseTaxInvoicesForRegister,
  purchaseTaxInvoiceHasExtractedFields,
  purchaseTaxPp30Compare,
  purchaseTaxReviewFlags,
  purchaseTaxReviewIsProblem,
  thaiTinChecksumOk,
  type ExtractedPurchaseTaxInvoiceFields,
  type PurchaseTaxInvoiceSource,
  type PurchaseTaxReviewFlag,
} from "@/lib/purchase-tax-invoice-core"
import {
  imageFileToTaxInvoiceScan,
  openPdfFile,
  extractPdfPageText,
  releaseTaxInvoiceScanCanvas,
  renderTaxInvoicePageForScan,
  renderTaxInvoicePagePreview,
  TAX_INV_MAX_PAGES,
} from "@/lib/purchase-tax-invoice-pdf-client"
import {
  extractPurchaseTaxInvoiceFromScanText,
  pdfPageTextIsReliableForExtract,
  pdfPageTextLooksPrinted,
  purchaseTaxInvoiceHiresRegionNames,
  purchaseTaxInvoiceNeedsSparseOcr,
  purchaseTaxInvoiceScanFailI18nKey,
  purchaseTaxInvoiceTextExtractIsComplete,
  repairExtractedPurchaseTaxInvoice,
  splitScanTextIntoInvoiceBlocks,
  collapseExtractedInvoices,
  wrapTaxInvoiceQrText,
  type PurchaseTaxInvoiceScanHint,
} from "@/lib/purchase-tax-invoice-scan"
import {
  fillSellerFromProfiles,
  learnedInvoiceHistory,
  netsByTin,
  parseRdSellerList,
  profilesFromVendors,
  readLearnedSellerProfiles,
  rememberSellerProfiles,
  type PurchaseTaxSellerProfile,
} from "@/lib/purchase-tax-invoice-seller-lookup"
import {
  decodeTaxInvoiceQrsFromCanvas,
  dropSharedTaxInvoiceOcrSession,
  getSharedTaxInvoiceOcrSession,
  hasSharedTaxInvoiceOcrSession,
  prepareTaxInvoiceScanCanvas,
  recycleSharedTaxInvoiceOcrSession,
} from "@/lib/purchase-tax-invoice-ocr-client"
import { withVisibleScanTimeout } from "@/lib/purchase-tax-invoice-scan-timeout"
import {
  mergeTaxInvoiceLayouts,
  readTaxInvoicePageHires,
  readTaxInvoicePageLayout,
} from "@/lib/purchase-tax-invoice-hires-client"
import {
  applyLayoutExtract,
  buildVendorInvoiceHints,
  extractFromLayout,
  type OcrPageLayout,
} from "@/lib/purchase-tax-invoice-layout"
import {
  isPurchaseTaxScanRunning,
  releasePurchaseTaxScanKeepAliveUnlock,
  startPurchaseTaxScanKeepAlive,
  unlockPurchaseTaxScanKeepAlive,
  updatePurchaseTaxScanKeepAliveProgress,
} from "@/lib/purchase-tax-invoice-scan-keepalive"
import {
  clearPurchaseTaxScanFiles,
  documentWasDiscarded,
  isPurchaseTaxScanAbortError,
  isPurchaseTaxScanSessionActive,
  loadPurchaseTaxScanFiles,
  markPurchaseTaxScanSession,
  persistPurchaseTaxScanStorage,
  savePurchaseTaxScanFiles,
  shouldAutoResumePurchaseTaxScan,
} from "@/lib/purchase-tax-invoice-scan-persist"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"

type Props = {
  filingYearMonth: string
  filingEndMonth?: string
  filingStoreFilter: string
  filingSearchTick?: number
  storeChoices?: string[]
  onFilingYearMonthChange?: (yearMonth: string) => void
  onOpenTaxBooksVouchers?: () => void
}

type FormState = {
  id?: number
  storeName: string
  docDate: string
  invoiceNo: string
  sellerName: string
  sellerTaxId: string
  sellerBranch: string
  netAmount: string
  vatAmount: string
  /** 수기: 발행 월 ≠ 조회 월일 때 조회 월로 ยื่นข้ามเดือน */
  claimInFilingMonth?: boolean
  /** 등록함 수정 시 기존 출처(PDF 등) 유지 */
  source?: PurchaseTaxInvoiceSource
}

type ReviewRow = FormState & {
  skip?: boolean
  skipReason?: string
  page?: number
  skipDupSeq?: number
  skipDupPage?: number
  skipDupInvoiceNo?: string
  /** 스캔 검수: 발행일이 이전이어도 조회(신고) 월 PP.30에 합산 */
  claimInFilingMonth?: boolean
}

const REVIEW_DRAFT_KEY = "cm_pti_review_draft"

function readReviewDraft(): ReviewRow[] {
  if (typeof window === "undefined") return []
  try {
    const raw = sessionStorage.getItem(REVIEW_DRAFT_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? (parsed as ReviewRow[]) : []
  } catch {
    return []
  }
}

function writeReviewDraft(rows: ReviewRow[]) {
  if (typeof window === "undefined") return
  try {
    if (!rows.length) sessionStorage.removeItem(REVIEW_DRAFT_KEY)
    else sessionStorage.setItem(REVIEW_DRAFT_KEY, JSON.stringify(rows))
  } catch {
    /* quota */
  }
}

const SCAN_CHECKPOINT_KEY = "cm_pti_scan_checkpoint"
/** 잘 안 읽히는 장은 영역을 600DPI로 다시 그려 판독하므로 한 장에 30초를 넘길 수 있다 */
const SCAN_PAGE_TIMEOUT_MS = 95_000
const SCAN_CHECKPOINT_TTL_MS = 36 * 60 * 60 * 1000

type ScanCheckpoint = {
  fileName: string
  fileSize: number
  nextPage: number
  total: number
  rows: ReviewRow[]
  savedAt?: number
}

function checkpointStorage(): Storage | null {
  if (typeof window === "undefined") return null
  try {
    return window.localStorage
  } catch {
    try {
      return window.sessionStorage
    } catch {
      return null
    }
  }
}

function readScanCheckpoint(): ScanCheckpoint | null {
  const store = checkpointStorage()
  if (!store) return null
  try {
    const parsed = JSON.parse(store.getItem(SCAN_CHECKPOINT_KEY) || "null") as unknown
    if (!parsed || typeof parsed !== "object") return null
    const c = parsed as ScanCheckpoint
    if (!c.fileName || !Array.isArray(c.rows) || !(c.nextPage > 1)) return null
    if (c.savedAt && Date.now() - c.savedAt > SCAN_CHECKPOINT_TTL_MS) {
      store.removeItem(SCAN_CHECKPOINT_KEY)
      return null
    }
    return c
  } catch {
    return null
  }
}

function writeScanCheckpoint(cp: ScanCheckpoint) {
  const store = checkpointStorage()
  if (!store) return
  try {
    store.setItem(SCAN_CHECKPOINT_KEY, JSON.stringify({ ...cp, savedAt: Date.now() }))
  } catch {
    try {
      sessionStorage.setItem(SCAN_CHECKPOINT_KEY, JSON.stringify({ ...cp, savedAt: Date.now() }))
    } catch {
      /* quota */
    }
  }
}

function clearScanCheckpoint() {
  try {
    localStorage.removeItem(SCAN_CHECKPOINT_KEY)
  } catch {
    /* ignore */
  }
  try {
    sessionStorage.removeItem(SCAN_CHECKPOINT_KEY)
  } catch {
    /* ignore */
  }
}

async function readPageOrRetry(
  run: () => Promise<{ text: string; layout?: OcrPageLayout }>,
  fallbackText: string
): Promise<{ text: string; layout?: OcrPageLayout; failKey?: string }> {
  try {
    return await withVisibleScanTimeout(run(), SCAN_PAGE_TIMEOUT_MS)
  } catch (e) {
    try {
      await recycleSharedTaxInvoiceOcrSession()
      return await withVisibleScanTimeout(run(), SCAN_PAGE_TIMEOUT_MS)
    } catch (e2) {
      const timedOut =
        (e2 instanceof Error && e2.message === "ptiOcrPageTimeout") ||
        (e instanceof Error && e.message === "ptiOcrPageTimeout")
      return { text: fallbackText, failKey: timedOut ? "ptiOcrPageTimeout" : "ptiOcrFailed" }
    }
  }
}

/** rAF·숨은 탭의 1초 클램프를 피함. MessageChannel은 백그라운드에서도 다음 태스크를 줌. */
function yieldScanLoop(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof MessageChannel !== "undefined") {
      const ch = new MessageChannel()
      ch.port1.onmessage = () => resolve()
      ch.port2.postMessage(0)
      return
    }
    setTimeout(resolve, 0)
  })
}

function reviewWarnClass(base: string, on: boolean) {
  return cn(base, on && "ring-1 ring-amber-500 bg-amber-50 dark:bg-amber-950/40")
}

const PTI_SKIP_REASON_KEYS = new Set(["ptiPdfEmptyPage", "ptiPdfSkipCopy", "ptiDupError"])

type PdfBusyState = { key: string; vars?: Record<string, string | number> }

function ptiSkipReasonText(reason: string, t: (k: string) => string): string {
  const s = String(reason || "").trim()
  if (!s) return ""
  if (PTI_SKIP_REASON_KEYS.has(s) || /^pti[A-Z]/.test(s)) return t(s)
  return s
}

function isPtiEmptyPageSkip(reason: string, t: (k: string) => string): boolean {
  return reason === "ptiPdfEmptyPage" || reason === t("ptiPdfEmptyPage")
}

const emptyForm = (storeName: string, month: string): FormState => ({
  storeName,
  docDate: `${month}-01`,
  invoiceNo: "",
  sellerName: "",
  sellerTaxId: "",
  sellerBranch: "",
  netAmount: "",
  vatAmount: "",
  claimInFilingMonth: false,
})

function defaultStoreFromFilter(storeFilter: string, fallback: string): string {
  const raw = String(storeFilter || "").trim()
  if (!raw || raw === "All" || raw === "*") return fallback
  if (raw.toLowerCase().startsWith("entity:") || raw.toLowerCase().startsWith("taxid:")) return fallback
  return raw
}

export function TaxFilingPurchaseTaxInvoicesTab({
  filingYearMonth,
  filingEndMonth,
  filingStoreFilter,
  filingSearchTick = 0,
  storeChoices = [],
  onFilingYearMonthChange,
  onOpenTaxBooksVouchers,
}: Props) {
  const { lang } = useLang()
  const t = useT(lang)
  const { auth } = useAuth()
  const canWrite = canWriteAccountingCompliance(String(auth?.role || ""))
  const fallbackStore = String(auth?.store || "").trim()
  const [rows, setRows] = React.useState<PurchaseTaxInvoiceDto[]>([])
  const [selectedIds, setSelectedIds] = React.useState<Set<number>>(() => new Set())
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState("")
  const [tableMissing, setTableMissing] = React.useState(false)
  const [form, setForm] = React.useState<FormState>(() =>
    emptyForm(defaultStoreFromFilter(filingStoreFilter, fallbackStore), filingYearMonth)
  )
  const [saving, setSaving] = React.useState(false)
  const [reviewRows, setReviewRows] = React.useState<ReviewRow[]>(readReviewDraft)
  const [pdfBusy, setPdfBusy] = React.useState<PdfBusyState | null>(null)
  const [pdfProgress, setPdfProgress] = React.useState<{ n: number; total: number } | null>(null)
  const [reviewFilter, setReviewFilter] = React.useState<"all" | "problems">("all")
  const [dropHover, setDropHover] = React.useState(false)
  const fileRef = React.useRef<HTMLInputElement>(null)
  const abortRef = React.useRef<AbortController | null>(null)
  const discardScanReviewRef = React.useRef(false)
  const ingestingRef = React.useRef(false)
  const ingestFilesRef = React.useRef<(files: File[], opts?: { quietResume?: boolean; fromAutoRetry?: boolean }) => Promise<void>>(
    async () => undefined
  )
  const scanPdfRef = React.useRef<Awaited<ReturnType<typeof openPdfFile>> | null>(null)
  const scanImagePreviewRef = React.useRef("")
  const [previewPage, setPreviewPage] = React.useState<number | null>(null)
  const [previewUrl, setPreviewUrl] = React.useState("")
  const [previewBusy, setPreviewBusy] = React.useState(false)
  const [pp30Vat, setPp30Vat] = React.useState<{ outputVat: number; inputVat: number } | null>(null)
  const [saveNotice, setSaveNotice] = React.useState("")
  const formCardRef = React.useRef<HTMLDivElement>(null)
  const [formFlash, setFormFlash] = React.useState(false)
  const formFlashTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)

  const storeSelectOptions = React.useMemo(() => {
    const extra = [form.storeName, fallbackStore].map((s) => String(s || "").trim()).filter(Boolean)
    return Array.from(new Set([...storeChoices, ...extra]))
  }, [storeChoices, form.storeName, fallbackStore])

  React.useEffect(() => {
    writeReviewDraft(reviewRows)
  }, [reviewRows])

  React.useEffect(() => {
    return () => {
      if (formFlashTimerRef.current) clearTimeout(formFlashTimerRef.current)
    }
  }, [])

  React.useEffect(() => {
    if (reviewRows.length) return
    const cp = readScanCheckpoint()
    if (cp?.rows?.length) setReviewRows(cp.rows)
  }, [reviewRows.length])

  React.useEffect(() => {
    if (!canWrite) return
    let cancelled = false
    const tryResume = async () => {
      if (cancelled || ingestingRef.current || isPurchaseTaxScanRunning()) return
      const files = await loadPurchaseTaxScanFiles()
      if (cancelled || !files.length) return
      const checkpoint = readScanCheckpoint()
      if (
        !shouldAutoResumePurchaseTaxScan({
          sessionActive: isPurchaseTaxScanSessionActive(),
          wasDiscarded: documentWasDiscarded(),
          hasStoredFiles: files.length > 0,
          hasCheckpoint: Boolean(checkpoint),
        })
      ) {
        return
      }
      void ingestFilesRef.current(files, { quietResume: true })
    }
    void tryResume()
    const onShow = () => {
      if (document.visibilityState === "visible") void tryResume()
    }
    document.addEventListener("visibilitychange", onShow)
    window.addEventListener("pageshow", onShow)
    return () => {
      cancelled = true
      document.removeEventListener("visibilitychange", onShow)
      window.removeEventListener("pageshow", onShow)
    }
  }, [canWrite])

  const load = React.useCallback(async (fromMonth: string, toMonth: string) => {
    setLoading(true)
    setError("")
    try {
      const [res, summary] = await Promise.all([
        getPurchaseTaxInvoices({
          taxMonth: fromMonth,
          endMonth: toMonth,
          storeFilter: filingStoreFilter,
        }),
        getThaiTaxFilingSummary({
          userRole: String(auth?.role || ""),
          yearMonth: fromMonth,
          endMonth: toMonth,
          storeFilter: filingStoreFilter,
        }).catch(() => null),
      ])
      if (res.error) {
        const code = String(res.error)
        setError(
          code === "RANGE_ORDER" || code === "RANGE_TOO_LONG" || code === "INVALID_YEAR_MONTH"
            ? `taxBooksErr_${code}`
            : "msg_load_fail"
        )
      }
      setTableMissing(!!res.tableMissing)
      setRows(sortPurchaseTaxInvoicesForRegister(res.rows))
      setSelectedIds(new Set())
      setPp30Vat(
        summary?.vat
          ? { outputVat: Number(summary.vat.outputVat) || 0, inputVat: Number(summary.vat.inputVat) || 0 }
          : null
      )
    } catch {
      setError("msg_load_fail")
      setTableMissing(false)
      setRows([])
      setSelectedIds(new Set())
      setPp30Vat(null)
    } finally {
      setLoading(false)
    }
  }, [filingStoreFilter, auth?.role])

  const queryRef = React.useRef({ from: filingYearMonth, to: filingEndMonth || filingYearMonth })

  const reload = React.useCallback(async () => {
    const q = queryRef.current
    await load(q.from, q.to)
  }, [load])

  React.useEffect(() => {
    if (filingSearchTick < 1) return
    const from = filingYearMonth
    const to = filingEndMonth || filingYearMonth
    queryRef.current = { from, to }
    void load(from, to)
    // 검색 버튼을 누른 횟수만 본다. 월·매장 입력은 그때의 값으로 고정한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filingSearchTick])

  React.useEffect(() => {
    setForm((prev) => ({
      ...prev,
      storeName: prev.storeName || defaultStoreFromFilter(filingStoreFilter, fallbackStore),
      docDate: prev.docDate || `${filingYearMonth}-01`,
    }))
  }, [filingStoreFilter, filingYearMonth, fallbackStore])

  const totals = React.useMemo(() => {
    let net = 0
    let vat = 0
    for (const r of rows) {
      net += Number(r.netAmount) || 0
      vat += Number(r.vatAmount) || 0
    }
    return { net, vat, count: rows.length }
  }, [rows])

  const reviewStats = React.useMemo(() => {
    let skip = 0
    let problems = 0
    for (const r of reviewRows) {
      if (purchaseTaxReviewIsProblem(r, filingYearMonth)) problems += 1
      if (r.skip) skip += 1
    }
    // 지금 조회(신고) 월에 저장될 건만 합계·건수에 넣는다(ยื่นข้ามเดือน 포함).
    const { toSave } = partitionPurchaseTaxReviewForSave(reviewRows, filingYearMonth)
    let net = 0
    let vat = 0
    for (const r of toSave) {
      net += Number(r.netAmount) || 0
      vat += Number(r.vatAmount) || 0
    }
    return { keep: toSave.length, skip, problems, net, vat }
  }, [reviewRows, filingYearMonth])

  const visibleReviewRows = React.useMemo(() => {
    if (reviewFilter !== "problems") return reviewRows.map((r, idx) => ({ r, idx }))
    return reviewRows
      .map((r, idx) => ({ r, idx }))
      .filter(({ r }) => purchaseTaxReviewIsProblem(r, filingYearMonth))
  }, [reviewRows, reviewFilter, filingYearMonth])

  const flagsFor = (r: ReviewRow) => purchaseTaxReviewFlags(r, filingYearMonth)

  const flagLabel = (flag: PurchaseTaxReviewFlag) =>
    flag === "vat"
      ? t("ptiReviewVatWarn")
      : flag === "month"
        ? t("ptiReviewMonthWarn")
        : flag === "amount"
          ? t("ptiReviewAmountWarn")
          : t("ptiReviewTinWarn")

  const flagShort = (flag: PurchaseTaxReviewFlag) =>
    flag === "vat"
      ? t("ptiReviewVatShort")
      : flag === "month"
        ? t("ptiReviewMonthShort")
        : flag === "amount"
          ? t("ptiReviewAmountShort")
          : t("ptiReviewTinShort")

  const skipReasonShort = (r: ReviewRow) => {
    const key = String(r.skipReason || "").trim()
    if (key === "ptiPdfEmptyPage") return t("ptiSkipEmptyShort")
    if (key === "ptiPdfSkipCopy") return t("ptiSkipCopyShort")
    if (key === "ptiDupError") {
      if (r.skipDupSeq) return tr(t, "ptiSkipDupSeqShort", { n: String(r.skipDupSeq) })
      if (r.skipDupPage) return tr(t, "ptiSkipDupPageShort", { n: String(r.skipDupPage) })
      return t("ptiSkipDupShort")
    }
    return t("ptiSkip")
  }

  const reviewNoteChips = (r: ReviewRow) => {
    if (r.skip) {
      const full = ptiSkipReasonText(r.skipReason || "", t)
      const dupNo = String(r.skipDupInvoiceNo || "").trim()
      const title = dupNo ? `${full} (${dupNo})` : full
      return (
        <span className="whitespace-nowrap rounded bg-muted px-1 py-0.5 text-[10px] text-muted-foreground" title={title}>
          {skipReasonShort(r)}
        </span>
      )
    }
    if (!flagsFor(r).length) return null
    return (
      <span className="flex flex-nowrap items-center gap-0.5">
        {flagsFor(r).map((flag) => (
          <span
            key={flag}
            title={flagLabel(flag)}
            className="whitespace-nowrap rounded bg-amber-100 px-1 py-0.5 text-[10px] text-amber-800 dark:bg-amber-950 dark:text-amber-200"
          >
            {flagShort(flag)}
          </span>
        ))}
      </span>
    )
  }

  const pp30Compare = React.useMemo(
    () =>
      purchaseTaxPp30Compare({
        registerVat: totals.vat,
        reviewKeepVat: reviewStats.vat,
        pp30InputVat: pp30Vat?.inputVat || 0,
        pp30OutputVat: pp30Vat?.outputVat || 0,
      }),
    [totals.vat, reviewStats.vat, pp30Vat]
  )

  const fillFromRow = (r: PurchaseTaxInvoiceDto) => {
    const src = String(r.source || "").trim()
    setForm({
      id: r.id,
      storeName: r.storeName,
      docDate: r.docDate,
      invoiceNo: r.invoiceNo,
      sellerName: r.sellerName,
      sellerTaxId: r.sellerTaxId,
      sellerBranch: displaySellerBranchForUi(r.sellerBranch),
      netAmount: String(r.netAmount),
      vatAmount: String(r.vatAmount),
      claimInFilingMonth:
        purchaseTaxDocMonthMismatch(r.docDate, r.taxMonth) &&
        String(r.taxMonth || "").slice(0, 7) === String(filingYearMonth || "").slice(0, 7),
      source:
        src === "pdf" || src === "inbound_batch" || src === "manual"
          ? (src as PurchaseTaxInvoiceSource)
          : "manual",
    })
    // 검수·PP.30 카드가 폼 아래에 길면 「แก้ไข」만 누르고 반응이 없어 보임 → 상단 폼으로 이동
    if (formFlashTimerRef.current) clearTimeout(formFlashTimerRef.current)
    setFormFlash(true)
    formFlashTimerRef.current = setTimeout(() => setFormFlash(false), 1800)
    requestAnimationFrame(() => {
      formCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
    })
  }

  const onSave = async () => {
    if (!canWrite) return
    setSaving(true)
    setError("")
    try {
      const claimCross =
        !!form.claimInFilingMonth && purchaseTaxDocMonthMismatch(form.docDate, filingYearMonth)
      const res = await savePurchaseTaxInvoice({
        id: form.id,
        storeName: form.storeName,
        docDate: form.docDate,
        ...(claimCross ? { taxMonth: filingYearMonth } : {}),
        invoiceNo: form.invoiceNo,
        sellerName: form.sellerName,
        sellerTaxId: form.sellerTaxId,
        sellerBranch: formatSellerBranch(form.sellerBranch),
        netAmount: Number(form.netAmount) || 0,
        vatAmount: Number(form.vatAmount) || 0,
        // 등록함에서 고칠 때는 PDF/입고 출처를 유지. 신규 수기만 manual.
        source: form.id ? form.source || "manual" : "manual",
      })
      if (!res.success) {
        setError(
          res.error === "DUPLICATE"
            ? "ptiDupError"
            : res.error === "SUBMITTED"
              ? "ptiSubmittedLocked"
              : "msg_save_fail"
        )
        return
      }
      setForm(emptyForm(defaultStoreFromFilter(filingStoreFilter, fallbackStore), filingYearMonth))
      await reload()
    } finally {
      setSaving(false)
    }
  }

  const onDelete = async (id: number) => {
    if (!canWrite) return
    if (!window.confirm(t("ptiDeleteConfirm"))) return
    const res = await deletePurchaseTaxInvoice(id)
    if (!res.success) {
      setError(res.error === "SUBMITTED" ? "ptiSubmittedLocked" : "msg_delete_fail")
      return
    }
    if (form.id === id) {
      setForm(emptyForm(defaultStoreFromFilter(filingStoreFilter, fallbackStore), filingYearMonth))
    }
    await reload()
  }

  const toggleSelected = (id: number, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }

  const allSelected = rows.length > 0 && rows.every((r) => selectedIds.has(r.id))
  const someSelected = rows.some((r) => selectedIds.has(r.id))

  const toggleSelectAll = (checked: boolean) => {
    setSelectedIds(checked ? new Set(rows.map((r) => r.id)) : new Set())
  }

  const applyBulkDeleteResult = async (
    res: Awaited<ReturnType<typeof deletePurchaseTaxInvoices>>,
    deletedFormIds: number[]
  ) => {
    if (!res.success && !res.deleted) {
      setError(res.error === "SUBMITTED" ? "ptiSubmittedLocked" : "msg_delete_fail")
      return
    }
    if (res.failed && !res.deleted) {
      setError("msg_delete_fail")
      return
    }
    const deleted = res.deleted || 0
    const skipped = res.skippedSubmitted || 0
    if (skipped > 0) {
      setSaveNotice(tr(t, "ptiDeleteBulkPartial", { deleted: String(deleted), skipped: String(skipped) }))
    } else {
      setSaveNotice(tr(t, "ptiDeleteBulkDone", { n: String(deleted) }))
    }
    if (form.id && deletedFormIds.includes(form.id)) {
      setForm(emptyForm(defaultStoreFromFilter(filingStoreFilter, fallbackStore), filingYearMonth))
    }
    await reload()
  }

  const onDeleteSelected = async () => {
    if (!canWrite) return
    const ids = rows.filter((r) => selectedIds.has(r.id)).map((r) => r.id)
    if (!ids.length) {
      setError("ptiDeleteNoneSelected")
      return
    }
    if (!window.confirm(tr(t, "ptiDeleteSelectedConfirm", { n: String(ids.length) }))) return
    setError("")
    setSaveNotice("")
    setSaving(true)
    try {
      const res = await deletePurchaseTaxInvoices(ids)
      await applyBulkDeleteResult(res, ids)
    } finally {
      setSaving(false)
    }
  }

  const onDeleteAll = async () => {
    if (!canWrite || !rows.length) return
    const ids = rows.map((r) => r.id)
    if (!window.confirm(tr(t, "ptiDeleteAllConfirm", { n: String(ids.length) }))) return
    setError("")
    setSaveNotice("")
    setSaving(true)
    try {
      const res = await deletePurchaseTaxInvoices(ids)
      await applyBulkDeleteResult(res, ids)
    } finally {
      setSaving(false)
    }
  }

  const onExport = async () => {
    const q = new URLSearchParams({
      taxMonth: filingYearMonth,
      storeFilter: filingStoreFilter || "All",
      export: "xlsx",
    })
    const res = await apiFetch(`/api/purchaseTaxInvoices?${q}`)
    if (!res.ok) {
      setError("msg_load_fail")
      return
    }
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `รายการใบกำกับภาษีซื้อ_${filingYearMonth.replace("-", "")}.xlsx`
    a.click()
    URL.revokeObjectURL(url)
  }

  const ingestFiles = async (files: File[], opts?: { quietResume?: boolean; fromAutoRetry?: boolean }) => {
    if (!files.length || !canWrite) return
    if (opts?.quietResume && (ingestingRef.current || isPurchaseTaxScanRunning())) return
    ingestingRef.current = true
    abortRef.current?.abort()
    const ac = new AbortController()
    abortRef.current = ac
    setPdfBusy({ key: "ptiPdfReading" })
    setPdfProgress(null)
    setError("")
    setSaveNotice("")
    const extracted: ReviewRow[] = []
    const storeName = defaultStoreFromFilter(filingStoreFilter, form.storeName || fallbackStore)

    const pushFromParsed = (f: ExtractedPurchaseTaxInvoiceFields, page: number, failReason?: string) => {
      const invoiceNo = String(f.invoiceNo || "").trim()
      const sellerTaxId = String(f.sellerTaxId || "").replace(/\D/g, "")
      const isCopy = f.isCopy === true || isLikelyTaxInvoiceCopy(String(f.sellerName || ""))
      let skip = false
      let skipReason = ""
      let skipDupSeq: number | undefined
      let skipDupPage: number | undefined
      let skipDupInvoiceNo: string | undefined
      if (failReason || !purchaseTaxInvoiceHasExtractedFields(f)) {
        skip = true
        skipReason = failReason || "ptiPdfEmptyPage"
      } else if (isCopy) {
        skip = true
        skipReason = "ptiPdfSkipCopy"
      } else {
        const registerHitIdx = rows.findIndex((p) => findPurchaseInvoiceConflict(invoiceNo, sellerTaxId, [p]))
        const scanHit = findPurchaseInvoiceConflict(invoiceNo, sellerTaxId, extracted)
        if (registerHitIdx >= 0 || scanHit) {
          skip = true
          skipReason = "ptiDupError"
          if (registerHitIdx >= 0) {
            skipDupSeq = registerHitIdx + 1
            skipDupInvoiceNo = rows[registerHitIdx]?.invoiceNo
          } else if (scanHit) {
            skipDupPage = scanHit.page
            skipDupInvoiceNo = scanHit.invoiceNo
          }
        }
      }
      extracted.push({
        storeName,
        docDate: String(f.docDate || "").slice(0, 10),
        invoiceNo,
        sellerName: String(f.sellerName || "").trim(),
        sellerTaxId,
        sellerBranch: displaySellerBranchForUi(formatSellerBranch(f.sellerBranch)),
        netAmount: f.netAmount != null ? String(f.netAmount) : "",
        vatAmount: f.vatAmount != null ? String(f.vatAmount) : "",
        skip,
        skipReason,
        skipDupSeq,
        skipDupPage,
        skipDupInvoiceNo,
        page,
      })
    }

    const hint: PurchaseTaxInvoiceScanHint = {
      buyerTaxId: rows[0]?.buyerTaxId || "",
      buyerName: storeName,
      taxMonth: filingYearMonth,
    }

    let vendorProfiles: PurchaseTaxSellerProfile[] = []
    try {
      vendorProfiles = profilesFromVendors(await getAdminVendors())
    } catch {
      vendorProfiles = []
    }
    const learnedProfiles = readLearnedSellerProfiles()
    /** 스캔 시작 시 고정. 이번 배치 extracted를 넣으면 앞 페이지 OCR이 뒤 페이지를 오염시킨다. */
    const frozenVendorHints = buildVendorInvoiceHints([
      ...learnedInvoiceHistory(learnedProfiles),
      ...rows,
    ])
    const frozenLearnedNets = netsByTin(learnedProfiles)
    const sellerKnown = (): Array<{ sellerTaxId?: string; sellerName?: string; sellerBranch?: string }> => [
      ...learnedProfiles,
      ...vendorProfiles,
      ...rows,
    ]
    const scanHint = (pageText: string): PurchaseTaxInvoiceScanHint => ({
      ...hint,
      pageText,
      vendorHints: frozenVendorHints,
      learnedNetsByTin: frozenLearnedNets,
    })

    const ingestLocalPage = (page: number, pageText: string, layout?: OcrPageLayout) => {
      const known = sellerKnown()
      const withHint = scanHint(pageText)
      const blocks = splitScanTextIntoInvoiceBlocks(pageText)
      if (blocks.length >= 2) {
        const locals = blocks.map((block) =>
          fillSellerFromProfiles(
            repairExtractedPurchaseTaxInvoice(
              extractPurchaseTaxInvoiceFromScanText(block, scanHint(block)) || {},
              withHint
            ),
            known
          )
        )
        const collapsed = collapseExtractedInvoices(locals).map((row) =>
          fillSellerFromProfiles(repairExtractedPurchaseTaxInvoice(row, withHint), known)
        )
        for (const local of collapsed) {
          pushFromParsed(local, page, purchaseTaxInvoiceHasExtractedFields(local) ? undefined : "ptiPdfEmptyPage")
        }
        return
      }
      const textOnly = extractPurchaseTaxInvoiceFromScanText(pageText, withHint) || {}
      const layoutFields = layout
        ? applyLayoutExtract(textOnly, extractFromLayout(layout, hint.buyerTaxId, frozenVendorHints)).fields
        : textOnly
      const local = fillSellerFromProfiles(
        repairExtractedPurchaseTaxInvoice(layoutFields, withHint),
        known
      )
      if (local && purchaseTaxInvoiceHasExtractedFields(local)) {
        pushFromParsed(local, page)
        return
      }
      pushFromParsed(local || {}, page, "ptiPdfEmptyPage")
    }

    const extractIsComplete = (pageText: string) =>
      purchaseTaxInvoiceTextExtractIsComplete(
        extractPurchaseTaxInvoiceFromScanText(pageText, scanHint(pageText)),
        scanHint(pageText)
      )

    const ensureOcrSession = async () => {
      if (!hasSharedTaxInvoiceOcrSession()) setPdfBusy({ key: "ptiOcrLoading" })
      return getSharedTaxInvoiceOcrSession()
    }
    /**
     * 좌표·텍스트 병합. 힌트는 스캔 시작 스냅샷만 쓴다.
     * 스캔본 고배율은 필드가 비면 항상 같은 3영역을 돌려 OCR confidence 분기를 없앤다.
     */
    const mergePageExtract = (pageText: string, layout?: OcrPageLayout) => {
      const withHint = scanHint(pageText)
      const textOnly = extractPurchaseTaxInvoiceFromScanText(pageText, withHint)
      if (!layout) {
        return {
          row: textOnly ? repairExtractedPurchaseTaxInvoice(textOnly, withHint) : textOnly,
          layoutExtract: undefined,
        }
      }
      const layoutExtract = extractFromLayout(layout, hint.buyerTaxId, frozenVendorHints)
      return {
        row: repairExtractedPurchaseTaxInvoice(
          applyLayoutExtract(textOnly || {}, layoutExtract).fields,
          withHint
        ),
        layoutExtract,
      }
    }

    const textForPage = async (
      canvas: HTMLCanvasElement,
      printedText: string,
      source?: { pdf: Awaited<ReturnType<typeof openPdfFile>>; pageNumber: number; total: number }
    ): Promise<{ text: string; layout?: OcrPageLayout }> => {
      const work = pdfPageTextLooksPrinted(printedText) ? canvas : prepareTaxInvoiceScanCanvas(canvas)
      const qrs = await decodeTaxInvoiceQrsFromCanvas(work)
      const withQr = [printedText, wrapTaxInvoiceQrText(qrs)].filter((s) => String(s || "").trim()).join("\n")
      if (extractIsComplete(withQr)) return { text: withQr }
      const ocr = await ensureOcrSession()

      const page = await readTaxInvoicePageLayout(work, ocr)
      const layouts = [page.layout]
      let pageText = [withQr, page.text].filter((s) => String(s || "").trim()).join("\n")
      let { row: extractedRow, layoutExtract } = mergePageExtract(pageText, page.layout)
      const withHint = () => scanHint(pageText)
      if (source && purchaseTaxInvoiceNeedsSparseOcr(extractedRow, withHint(), layoutExtract)) {
        const regionNames = purchaseTaxInvoiceHiresRegionNames(extractedRow, withHint(), layoutExtract)
        if (regionNames.length) {
          setPdfBusy({
            key: "ptiOcrPageHires",
            vars: { n: String(source.pageNumber), total: String(source.total) },
          })
          const hires = await readTaxInvoicePageHires(source.pdf, source.pageNumber, ocr, {
            signal: ac.signal,
            regionNames,
          })
          layouts.push(hires.layout)
          pageText = [pageText, hires.text].filter((s) => String(s || "").trim()).join("\n")
          ;({ row: extractedRow, layoutExtract } = mergePageExtract(pageText, mergeTaxInvoiceLayouts(layouts)))
        }
      }
      const layout = mergeTaxInvoiceLayouts(layouts)
      if (purchaseTaxInvoiceNeedsSparseOcr(extractedRow, withHint(), layoutExtract)) {
        const extra = await ocr.recognizeSparseCrops(work)
        pageText = [pageText, extra].filter((s) => String(s || "").trim()).join("\n")
      }
      return { text: pageText, layout }
    }

    const yieldUi = () => yieldScanLoop()
    const pageTitleBase = typeof document !== "undefined" ? document.title.replace(/^\(\d+\/\d+\)\s*/, "") : ""
    const markScanTitle = (n: number, total: number) => {
      if (typeof document === "undefined") return
      document.title = `(${n}/${total}) ${pageTitleBase}`
      updatePurchaseTaxScanKeepAliveProgress(n, total)
    }
    const keepAlive = startPurchaseTaxScanKeepAlive()
    discardScanReviewRef.current = false
    markPurchaseTaxScanSession(true)
    void persistPurchaseTaxScanStorage()
    void savePurchaseTaxScanFiles(files)

    try {
      if (!opts?.quietResume) setReviewRows([])
      for (const file of files) {
        const lower = file.name.toLowerCase()
        const isPdf = lower.endsWith(".pdf") || file.type === "application/pdf"
        if (isPdf) {
          let pdf = await openPdfFile(file)
          scanPdfRef.current = pdf
          scanImagePreviewRef.current = ""
          const total = Math.min(pdf.numPages, TAX_INV_MAX_PAGES)
          if (total >= 40 && !opts?.quietResume) {
            const ok = window.confirm(tr(t, "ptiPdfManyPages", { n: String(pdf.numPages) }))
            if (!ok) {
              markPurchaseTaxScanSession(false)
              void clearPurchaseTaxScanFiles()
              setPdfBusy(null)
              return
            }
          }
          let startPage = 1
          const checkpoint = readScanCheckpoint()
          if (
            checkpoint &&
            checkpoint.fileName === file.name &&
            checkpoint.fileSize === file.size &&
            checkpoint.nextPage > 1 &&
            checkpoint.nextPage <= total + 1
          ) {
            const resume =
              opts?.quietResume ||
              window.confirm(
                tr(t, "ptiScanResume", { n: String(checkpoint.nextPage - 1), total: String(checkpoint.total || total) })
              )
              if (resume) {
                startPage = Math.min(checkpoint.nextPage, total)
                extracted.push(...checkpoint.rows)
                setReviewRows([...extracted])
              setPdfBusy({
                key: "ptiScanResuming",
                vars: { n: String(startPage), total: String(total) },
              })
            } else {
              clearScanCheckpoint()
            }
          }
          let prefetch:
            | { page: number; work: Promise<{ canvas: HTMLCanvasElement; images: string[] }> }
            | null = null
          const dropPrefetch = () => {
            if (!prefetch) return
            const stale = prefetch
            prefetch = null
            stale.work
              .then((r) => releaseTaxInvoiceScanCanvas(r.canvas))
              .catch(() => undefined)
          }
          const takeRenderedPage = (pageNumber: number) => {
            if (prefetch?.page === pageNumber) {
              const work = prefetch.work
              prefetch = null
              return work
            }
            dropPrefetch()
            return renderTaxInvoicePageForScan(pdf, pageNumber)
          }
          const armPrefetch = (pageNumber: number, printedText: string) => {
            if (pageNumber > total || ac.signal.aborted) return
            if (pdfPageTextIsReliableForExtract(printedText, hint)) return
            if (prefetch?.page === pageNumber) return
            dropPrefetch()
            prefetch = { page: pageNumber, work: renderTaxInvoicePageForScan(pdf, pageNumber) }
          }

          for (let i = startPage; i <= total; i += 1) {
            if (ac.signal.aborted) break
            setPdfProgress({ n: i, total })
            setPdfBusy({ key: "ptiPdfPage", vars: { n: String(i), total: String(total) } })
            markScanTitle(i, total)
            let pageAttempt = 0
            while (pageAttempt < 2) {
              try {
                const printed = await extractPdfPageText(pdf, i)
                if (i < total) {
                  void extractPdfPageText(pdf, i + 1)
                    .then((nextPrinted) => armPrefetch(i + 1, nextPrinted))
                    .catch(() => undefined)
                }
                let pageText = printed
                if (pdfPageTextIsReliableForExtract(printed, hint)) {
                  ingestLocalPage(i, pageText)
                } else {
                  if (!pdfPageTextLooksPrinted(printed)) {
                    setPdfBusy({ key: "ptiOcrPage", vars: { n: String(i), total: String(total) } })
                  }
                  const [{ canvas }] = await Promise.all([takeRenderedPage(i), ensureOcrSession()])
                  if (ac.signal.aborted) {
                    releaseTaxInvoiceScanCanvas(canvas)
                    dropPrefetch()
                    break
                  }
                  let pageLayout: OcrPageLayout | undefined
                  try {
                    const read = await readPageOrRetry(
                      () => textForPage(canvas, printed, { pdf, pageNumber: i, total }),
                      printed
                    )
                    pageText = read.text
                    pageLayout = read.layout
                    const failKey = read.failKey
                    if (failKey) setError((prev) => prev || failKey)
                  } finally {
                    releaseTaxInvoiceScanCanvas(canvas)
                  }
                  if (ac.signal.aborted) break
                  ingestLocalPage(i, pageText, pageLayout)
                }
                break
              } catch (pageErr) {
                if (isPurchaseTaxScanAbortError(pageErr) || ac.signal.aborted) break
                dropPrefetch()
                pageAttempt += 1
                if (pageAttempt >= 2) {
                  ingestLocalPage(i, "", undefined)
                  break
                }
                try {
                  pdf = await openPdfFile(file)
                  scanPdfRef.current = pdf
                } catch {
                  /* reopen is best-effort */
                }
                try {
                  await recycleSharedTaxInvoiceOcrSession()
                } catch {
                  /* ignore */
                }
              }
            }
            if (ac.signal.aborted) break
            setReviewRows([...extracted])
            writeReviewDraft(extracted)
            writeScanCheckpoint({
              fileName: file.name,
              fileSize: file.size,
              nextPage: i + 1,
              total,
              rows: extracted,
            })
            await yieldUi()
          }
          dropPrefetch()
        } else {
          scanPdfRef.current = null
          setPdfBusy({ key: "ptiPdfPage", vars: { n: "1", total: "1" } })
          const { canvas, images } = await imageFileToTaxInvoiceScan(file)
          scanImagePreviewRef.current = images[0] || ""
          setPdfBusy({ key: "ptiOcrPage", vars: { n: "1", total: "1" } })
          let pageText = ""
          let pageLayout: OcrPageLayout | undefined
          try {
            const read = await readPageOrRetry(() => textForPage(canvas, ""), "")
            pageText = read.text
            pageLayout = read.layout
            const failKey = read.failKey
            if (failKey) setError((prev) => prev || failKey)
          } finally {
            releaseTaxInvoiceScanCanvas(canvas)
          }
          if (ac.signal.aborted) break
          ingestLocalPage(1, pageText, pageLayout)
        }
      }
      if (!ac.signal.aborted) {
        const tins = [
          ...new Set(
            extracted
              .filter((r) => !String(r.sellerName || "").trim())
              .map((r) => digitsTin13(r.sellerTaxId))
              .filter((tin) => tin.length === 13 && thaiTinChecksumOk(tin))
          ),
        ].slice(0, 15)
        if (tins.length) {
          setPdfBusy({ key: "ptiRdLookup" })
          const rdProfiles: PurchaseTaxSellerProfile[] = []
          const queue = [...tins]
          const workerCount = Math.min(4, queue.length)
          await Promise.all(
            Array.from({ length: workerCount }, async () => {
              while (queue.length) {
                if (ac.signal.aborted) return
                const tin = queue.shift()
                if (!tin) return
                try {
                  const res = await apiFetch(`/api/searchRdVatCompany?tin=${encodeURIComponent(tin)}`)
                  const json: unknown = await res.json()
                  const profile = parseRdSellerList(json, tin)
                  if (profile) rdProfiles.push(profile)
                } catch {
                  /* lookup is best-effort */
                }
              }
            })
          )
          if (rdProfiles.length) {
            rememberSellerProfiles(rdProfiles)
            for (let i = 0; i < extracted.length; i += 1) {
              const row = extracted[i]
              const filled = fillSellerFromProfiles(
                {
                  sellerTaxId: row.sellerTaxId,
                  sellerName: row.sellerName,
                  sellerBranch: row.sellerBranch,
                },
                rdProfiles
              )
              extracted[i] = {
                ...row,
                sellerName: String(filled.sellerName || row.sellerName).trim(),
                sellerBranch: filled.sellerBranch
                  ? displaySellerBranchForUi(formatSellerBranch(filled.sellerBranch))
                  : row.sellerBranch,
              }
            }
          }
        }
      }
      setReviewRows(extracted)
      if (!ac.signal.aborted) {
        clearScanCheckpoint()
        markPurchaseTaxScanSession(false)
        void clearPurchaseTaxScanFiles()
      }
    } catch (e) {
      if (isPurchaseTaxScanAbortError(e) || ac.signal.aborted) {
        markPurchaseTaxScanSession(false)
        if (!discardScanReviewRef.current && extracted.length) setReviewRows(extracted)
        return
      }
      setError(purchaseTaxInvoiceScanFailI18nKey(e instanceof Error ? e.message : String(e), "ptiOcrFailed"))
      if (extracted.length) setReviewRows(extracted)
      if (!opts?.fromAutoRetry) {
        window.setTimeout(() => {
          void ingestFilesRef.current(files, { quietResume: true, fromAutoRetry: true })
        }, 800)
      }
    } finally {
      ingestingRef.current = false
      try {
        await dropSharedTaxInvoiceOcrSession()
      } catch {
        /* ignore */
      }
      try {
        keepAlive.stop()
      } catch {
        /* ignore */
      }
      if (typeof document !== "undefined" && pageTitleBase) document.title = pageTitleBase
      if (abortRef.current === ac) abortRef.current = null
      setPdfBusy(null)
      setPdfProgress(null)
    }
  }
  ingestFilesRef.current = ingestFiles

  const cancelScan = () => {
    markPurchaseTaxScanSession(false)
    abortRef.current?.abort()
  }

  const discardScanReview = () => {
    if (!reviewRows.length) return
    if (!window.confirm(t("ptiPdfDiscardConfirm"))) return
    discardScanReviewRef.current = true
    clearScanCheckpoint()
    writeReviewDraft([])
    markPurchaseTaxScanSession(false)
    abortRef.current?.abort()
    scanPdfRef.current = null
    scanImagePreviewRef.current = ""
    setPreviewPage(null)
    setPreviewUrl("")
    setReviewRows([])
    void clearPurchaseTaxScanFiles()
    setSaveNotice("")
  }

  const saveReview = async () => {
    const { viewMonth, toSave, leftover } = partitionPurchaseTaxReviewForSave(reviewRows, filingYearMonth)
    const payload = purchaseTaxReviewRowsInScanOrder(toSave).map((r) => {
      const claimMonth = purchaseTaxEffectiveClaimMonth(r, filingYearMonth)
      const docMonthMismatch = purchaseTaxDocMonthMismatch(r.docDate, claimMonth)
      return {
        storeName: r.storeName,
        docDate: r.docDate,
        ...(docMonthMismatch || r.claimInFilingMonth ? { taxMonth: claimMonth } : {}),
        invoiceNo: r.invoiceNo,
        sellerName: r.sellerName,
        sellerTaxId: r.sellerTaxId,
        sellerBranch: formatSellerBranch(r.sellerBranch),
        netAmount: Number(r.netAmount) || 0,
        vatAmount: Number(r.vatAmount) || 0,
        source: "pdf",
      }
    })
    if (!payload.length) return
    setSaving(true)
    setSaveNotice("")
    try {
      rememberSellerProfiles(payload)
      const res = await bulkSavePurchaseTaxInvoices(payload)
      if (!res.success) {
        setError(res.error === "SUBMITTED" ? "ptiSubmittedLocked" : "msg_save_fail")
        return
      }
      const savedCount = Array.isArray(res.saved) ? res.saved.length : payload.length
      const skippedCount = Array.isArray(res.skipped) ? res.skipped.length : 0
      if (savedCount <= 0) {
        setError("ptiSaveNone")
        return
      }
      const parts = [tr(t, "ptiSaveOk", { n: String(savedCount) })]
      if (skippedCount) parts.push(tr(t, "ptiSaveSkipped", { n: String(skippedCount) }))
      if (leftover.length) parts.push(tr(t, "ptiSaveKeptOtherMonths", { n: String(leftover.length) }))
      setReviewRows(leftover)
      writeReviewDraft(leftover)
      if (viewMonth && viewMonth !== filingYearMonth) {
        parts.push(tr(t, "ptiSaveSwitchedMonth", { month: viewMonth }))
        setSaveNotice(parts.join(" "))
        onFilingYearMonthChange?.(viewMonth)
        queryRef.current = { from: viewMonth, to: viewMonth }
        await load(viewMonth, viewMonth)
        return
      }
      setSaveNotice(parts.join(" "))
      await reload()
    } finally {
      setSaving(false)
    }
  }

  const patchReview = (idx: number, patch: Partial<ReviewRow>) => {
    setReviewRows((prev) => {
      const cur = prev[idx]
      if (!cur) return prev
      const next = [...prev]
      const merged: ReviewRow = { ...cur, ...patch }
      if (patch.docDate != null && !purchaseTaxDocMonthMismatch(merged.docDate, filingYearMonth)) {
        merged.claimInFilingMonth = false
      }
      if (patch.skip === true) merged.claimInFilingMonth = false
      next[idx] = merged
      return next
    })
  }

  const openPreview = async (page: number) => {
    setPreviewPage(page)
    setPreviewUrl("")
    setPreviewBusy(true)
    try {
      if (scanPdfRef.current) {
        setPreviewUrl(await renderTaxInvoicePagePreview(scanPdfRef.current, page))
      } else if (scanImagePreviewRef.current) {
        setPreviewUrl(scanImagePreviewRef.current)
      }
    } catch (e) {
      setError(purchaseTaxInvoiceScanFailI18nKey(e instanceof Error ? e.message : String(e), "ptiOcrFailed"))
    } finally {
      setPreviewBusy(false)
    }
  }

  const storeField = (value: string, onChange: (v: string) => void, className = "h-8 w-full") =>
    storeSelectOptions.length ? (
      <select
        className={cn("rounded-md border border-input bg-background px-2 text-sm", className)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {storeSelectOptions.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
    ) : (
      <Input className={className} value={value} onChange={(e) => onChange(e.target.value)} />
    )

  return (
    <div
      className={cn("space-y-3 rounded-md", dropHover && "ring-2 ring-primary/40 bg-primary/5")}
      onDragOver={(e) => {
        if (!canWrite || pdfBusy) return
        e.preventDefault()
        setDropHover(true)
      }}
      onDragLeave={() => setDropHover(false)}
      onDrop={(e) => {
        if (!canWrite || pdfBusy) return
        e.preventDefault()
        setDropHover(false)
        const dropped = Array.from(e.dataTransfer.files || []).filter(
          (f) => /pdf/i.test(f.type) || f.type.startsWith("image/") || /\.(pdf|png|jpe?g|webp)$/i.test(f.name)
        )
        if (dropped.length) {
          unlockPurchaseTaxScanKeepAlive()
          void ingestFiles(dropped)
        }
      }}
    >
      <TaxBooksFilingBridge
        yearMonth={filingYearMonth}
        scopeFilter={filingStoreFilter}
        mode="purchase"
        onOpenVouchers={onOpenTaxBooksVouchers}
      />
      <Card className="border-border/80">
        <CardContent className="pt-4 pb-4 space-y-2 text-sm">
          <p>{t("ptiHint")}</p>
          <p className="text-xs text-muted-foreground">{t("ptiDateBeHint")}</p>
          {filingSearchTick < 1 ? <p className="text-sm text-muted-foreground">{t("taxBooksSearchFirst")}</p> : null}
          {tableMissing ? <p className="text-sm text-destructive">{t("ptiTableMissing")}</p> : null}
        </CardContent>
      </Card>

      {pp30Vat ? (
        <Card className="border-border/80">
          <CardContent className="pt-4 pb-4 space-y-1 text-sm">
            <div className="font-medium">{t("ptiPp30Compare")}</div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-muted-foreground">
              <span>{t("ptiPp30OutputVat")} {formatPp30Amount2(pp30Compare.pp30OutputVat)}</span>
              <span>{t("ptiPp30InputVat")} {formatPp30Amount2(pp30Compare.pp30InputVat)}</span>
              <span>{t("ptiPp30RegisterVat")} {formatPp30Amount2(pp30Compare.registerVat)}</span>
              <span className={cn(!pp30Compare.inSync && "text-amber-700 dark:text-amber-400")}>
                {t("ptiPp30Gap")} {formatPp30Amount2(pp30Compare.ledgerGap)}
                {pp30Compare.inSync ? ` · ${t("ptiPp30Match")}` : ""}
              </span>
              <span>{t("ptiPp30Payable")} {formatPp30Amount2(pp30Compare.payableNow)}</span>
              {reviewStats.keep > 0 ? (
                <span>
                  {t("ptiPp30AfterReview")} {formatPp30Amount2(pp30Compare.afterSaveVat)} → {t("ptiPp30Payable")} {formatPp30Amount2(pp30Compare.payableAfterReview)}
                </span>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-wrap gap-2 items-center">
        <Button type="button" variant="outline" size="sm" onClick={() => void reload()} disabled={loading}>
          {t("search")}
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={onExport} disabled={!rows.length}>
          {t("ptiExportExcel")}
        </Button>
        {canWrite && rows.length ? (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="text-destructive"
              onClick={() => void onDeleteSelected()}
              disabled={saving || !someSelected}
            >
              {t("ptiDeleteSelected")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="text-destructive"
              onClick={() => void onDeleteAll()}
              disabled={saving}
            >
              {t("ptiDeleteAll")}
            </Button>
          </>
        ) : null}
        {canWrite ? (
          <>
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf,image/*"
              multiple
              className="sr-only"
              onClick={() => unlockPurchaseTaxScanKeepAlive()}
              onChange={(e) => {
                const picked = Array.from(e.target.files || [])
                e.target.value = ""
                if (!picked.length) {
                  releasePurchaseTaxScanKeepAliveUnlock()
                  return
                }
                void ingestFiles(picked)
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                unlockPurchaseTaxScanKeepAlive()
                fileRef.current?.click()
              }}
              disabled={!!pdfBusy}
            >
              {t("ptiPdfUpload")}
            </Button>
          </>
        ) : null}
        {pdfBusy ? (
          <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>{tr(t, pdfBusy.key, pdfBusy.vars)}</span>
            {pdfProgress ? (
              <span className="inline-block h-1.5 w-28 overflow-hidden rounded bg-muted">
                <span
                  className="block h-full bg-primary transition-all"
                  style={{ width: `${Math.round((pdfProgress.n / Math.max(1, pdfProgress.total)) * 100)}%` }}
                />
              </span>
            ) : null}
            <span className="max-w-[14rem] text-[11px] leading-snug text-muted-foreground">{t("ptiScanBgHint")}</span>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              className="h-8 shrink-0 px-3 font-semibold shadow-sm"
              onClick={cancelScan}
            >
              {t("ptiPdfCancel")}
            </Button>
          </span>
        ) : canWrite ? (
          <span className="text-xs text-muted-foreground">{t("ptiPdfDropHint")}</span>
        ) : null}
        <span className="text-xs tabular-nums text-muted-foreground ml-auto">
          {totals.count} · {t("ptiColNet")} {formatPp30Amount2(totals.net)} · {t("ptiColVat")} {formatPp30Amount2(totals.vat)}
        </span>
      </div>
      {error ? <div className="text-sm text-destructive">{t(error)}</div> : null}
      {saveNotice ? <div className="text-sm text-emerald-700 dark:text-emerald-400">{saveNotice}</div> : null}

      {canWrite ? (
        <Card
          ref={formCardRef}
          id="pti-edit-form"
          className={cn(
            "scroll-mt-24 transition-[box-shadow,ring-color] duration-300",
            formFlash && "ring-2 ring-primary shadow-md"
          )}
        >
          <CardContent className="pt-4 pb-4 space-y-3">
            <div className="text-sm font-medium">{form.id ? t("ptiEdit") : t("ptiAdd")}</div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <div>
                <Label className="text-xs">{t("accCompStore")}</Label>
                {storeField(form.storeName, (storeName) => setForm({ ...form, storeName }))}
              </div>
              <div>
                <Label className="text-xs">{t("ptiColDate")}</Label>
                <Input
                  className="h-8"
                  type="date"
                  value={form.docDate}
                  onChange={(e) => {
                    const docDate = e.target.value
                    const stillMismatch = purchaseTaxDocMonthMismatch(docDate, filingYearMonth)
                    setForm({
                      ...form,
                      docDate,
                      claimInFilingMonth: stillMismatch ? form.claimInFilingMonth : false,
                    })
                  }}
                />
              </div>
              <div>
                <Label className="text-xs">{t("ptiColInvoiceNo")}</Label>
                <Input className="h-8" value={form.invoiceNo} onChange={(e) => setForm({ ...form, invoiceNo: e.target.value })} />
              </div>
              <div>
                <Label className="text-xs">{t("ptiColSeller")}</Label>
                <Input className="h-8" value={form.sellerName} onChange={(e) => setForm({ ...form, sellerName: e.target.value })} />
              </div>
              <div>
                <Label className="text-xs">{t("ptiColSellerTaxId")}</Label>
                <Input className="h-8" value={form.sellerTaxId} onChange={(e) => setForm({ ...form, sellerTaxId: e.target.value.replace(/\D/g, "").slice(0, 13) })} />
              </div>
              <div>
                <Label className="text-xs">{t("ptiColBranch")}</Label>
                <Input className="h-8" value={form.sellerBranch} onChange={(e) => setForm({ ...form, sellerBranch: e.target.value })} placeholder={t("ptiBranchBlankHq")} />
              </div>
              <div>
                <Label className="text-xs">{t("ptiColNet")}</Label>
                <Input className="h-8" inputMode="decimal" value={form.netAmount} onChange={(e) => setForm({ ...form, netAmount: e.target.value })} />
              </div>
              <div>
                <Label className="text-xs">{t("ptiColVat")}</Label>
                <Input className="h-8" inputMode="decimal" value={form.vatAmount} onChange={(e) => setForm({ ...form, vatAmount: e.target.value })} />
              </div>
            </div>
            {purchaseTaxDocMonthMismatch(form.docDate, filingYearMonth) ? (
              <label className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={!!form.claimInFilingMonth}
                  onChange={(e) => setForm({ ...form, claimInFilingMonth: e.target.checked })}
                />
                <span>
                  <span className="font-medium">{t("ptiCrossMonth")}</span>
                  {" — "}
                  {t("ptiCrossMonthHint")}
                </span>
              </label>
            ) : null}
            <div className="flex gap-2">
              <Button type="button" size="sm" onClick={() => void onSave()} disabled={saving}>
                {t("ptiSave")}
              </Button>
              {form.id ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setForm(emptyForm(defaultStoreFromFilter(filingStoreFilter, fallbackStore), filingYearMonth))}
                >
                  {t("ptiAdd")}
                </Button>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {reviewRows.length ? (
        <Card>
          <CardContent className="space-y-2 pt-4 pb-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="text-sm font-medium">{t("ptiPdfReview")}</div>
              <span className="text-xs tabular-nums text-muted-foreground">
                {tr(t, "ptiReviewKeep", { n: String(reviewStats.keep) })} · {tr(t, "ptiReviewSkip", { n: String(reviewStats.skip) })} · {t("ptiColNet")} {formatPp30Amount2(reviewStats.net)} · {t("ptiColVat")} {formatPp30Amount2(reviewStats.vat)}
              </span>
              {reviewRows.some(
                (r) =>
                  !r.skip &&
                  !r.claimInFilingMonth &&
                  purchaseTaxDocMonthMismatch(r.docDate, filingYearMonth)
              ) ? (
                <span className="text-xs text-amber-700 dark:text-amber-400">{t("ptiCrossMonthReviewHint")}</span>
              ) : null}
              <div className="ml-auto flex flex-wrap items-center gap-1">
                {storeSelectOptions.length ? (
                  <select
                    className="h-7 min-w-[150px] rounded-md border border-input bg-background px-2 text-xs"
                    defaultValue=""
                    onChange={(e) => {
                      const storeName = e.target.value
                      if (!storeName) return
                      setReviewRows((prev) => prev.map((row) => (row.skip ? row : { ...row, storeName })))
                      e.currentTarget.value = ""
                    }}
                  >
                    <option value="">{t("ptiStoreApplyReview")}</option>
                    {storeSelectOptions.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                ) : null}
                <Button type="button" size="sm" variant={reviewFilter === "all" ? "secondary" : "ghost"} className="h-7" onClick={() => setReviewFilter("all")}>
                  {t("ptiFilterAll")}
                </Button>
                <Button type="button" size="sm" variant={reviewFilter === "problems" ? "secondary" : "ghost"} className="h-7" onClick={() => setReviewFilter("problems")}>
                  {tr(t, "ptiFilterProblems", { n: String(reviewStats.problems) })}
                </Button>
              </div>
            </div>
            <AdminTableScroll lockViewport={false}>
            <table className="w-full min-w-[960px] text-xs">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="p-1 w-[4.5rem]">{t("ptiColPage")}</th>
                  <th className="p-1 w-[8.5rem]">{t("ptiColDate")}</th>
                  <th className="p-1 min-w-[16rem]">{t("ptiColInvoiceNo")}</th>
                  <th className="p-1 min-w-[12rem]">{t("ptiColSeller")}</th>
                  <th className="p-1 min-w-[9rem]">{t("ptiColSellerTaxId")}</th>
                  <th className="p-1 w-[3.5rem]" title={t("ptiBranchBlankHq")}>{t("ptiColBranch")}</th>
                  <th className="p-1 w-[6rem] text-right">{t("ptiColNet")}</th>
                  <th className="p-1 w-[5.5rem] text-right">{t("ptiColVat")}</th>
                  <th className="p-1 min-w-[5.5rem] whitespace-nowrap" title={t("ptiSkipHint")}>
                    {t("ptiSkip")}
                  </th>
                  <th className="p-1 min-w-[5.5rem] whitespace-nowrap" title={t("ptiCrossMonthHint")}>
                    {t("ptiCrossMonthShort")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleReviewRows.map(({ r, idx }) => {
                  const flags = purchaseTaxReviewFlags(r, filingYearMonth)
                  const monthMismatch = purchaseTaxDocMonthMismatch(r.docDate, filingYearMonth)
                  return (
                  <tr key={`${r.page}-${idx}`} className={cn(r.skip && "opacity-50", !r.skip && flags.length > 0 && "bg-amber-50 dark:bg-amber-950/20")}>
                    <td className="p-1">
                      <button
                        type="button"
                        className="tabular-nums text-primary underline-offset-2 hover:underline disabled:text-muted-foreground disabled:no-underline"
                        disabled={!r.page}
                        onClick={() => r.page && void openPreview(r.page)}
                      >
                        {r.page || ""}
                      </button>
                    </td>
                    <td className="p-1">
                      <Input className={reviewWarnClass("h-7 w-[130px]", flags.includes("month"))} type="date" value={r.docDate} onChange={(e) => patchReview(idx, { docDate: e.target.value })} />
                    </td>
                    <td className="p-1">
                      <Input className={reviewWarnClass("h-7 w-full min-w-[16rem]", !r.skip && !String(r.invoiceNo || "").trim())} title={r.invoiceNo} value={r.invoiceNo} onChange={(e) => {
                        const invoiceNo = e.target.value
                        const unskipEmpty = r.skip && isPtiEmptyPageSkip(r.skipReason || "", t) && invoiceNo.trim()
                        patchReview(idx, { invoiceNo, skip: unskipEmpty ? false : r.skip, skipReason: unskipEmpty ? "" : r.skipReason })
                      }} />
                    </td>
                    <td className="p-1">
                      <Input className="h-7 w-full min-w-[12rem]" value={r.sellerName} onChange={(e) => patchReview(idx, { sellerName: e.target.value })} />
                    </td>
                    <td className="p-1">
                      <Input className={reviewWarnClass("h-7 w-full min-w-[9rem] tabular-nums", flags.includes("tin"))} value={r.sellerTaxId} onChange={(e) => patchReview(idx, { sellerTaxId: e.target.value.replace(/\D/g, "").slice(0, 13) })} />
                    </td>
                    <td className="p-1">
                      <Input className="h-7 w-[3.25rem] px-1 text-center tabular-nums" value={r.sellerBranch} onChange={(e) => patchReview(idx, { sellerBranch: e.target.value })} placeholder="" title={t("ptiBranchBlankHq")} />
                    </td>
                    <td className="p-1">
                      <Input className={reviewWarnClass("h-7 w-[5.75rem] text-right", flags.includes("vat"))} value={r.netAmount} onChange={(e) => patchReview(idx, { netAmount: e.target.value })} />
                    </td>
                    <td className="p-1">
                      <Input className={reviewWarnClass("h-7 w-[5.25rem] text-right", flags.includes("vat"))} value={r.vatAmount} onChange={(e) => patchReview(idx, { vatAmount: e.target.value })} />
                    </td>
                    <td className="p-1 align-middle">
                      <label className="flex items-center gap-1 whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={!!r.skip}
                          onChange={(e) => patchReview(idx, { skip: e.target.checked })}
                        />
                        {reviewNoteChips(r)}
                      </label>
                    </td>
                    <td className="p-1 align-middle">
                      {monthMismatch && !r.skip ? (
                        <label className="flex items-center gap-1 whitespace-nowrap" title={t("ptiCrossMonthHint")}>
                          <input
                            type="checkbox"
                            checked={!!r.claimInFilingMonth}
                            onChange={(e) => patchReview(idx, { claimInFilingMonth: e.target.checked })}
                            aria-label={t("ptiCrossMonth")}
                          />
                          <span
                            className={cn(
                              "rounded px-1 py-0.5 text-[10px] font-medium",
                              r.claimInFilingMonth
                                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                                : "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                            )}
                          >
                            {t("ptiCrossMonthShort")}
                          </span>
                        </label>
                      ) : null}
                    </td>
                  </tr>
                  )
                })}
              </tbody>
            </table>
            </AdminTableScroll>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" onClick={() => void saveReview()} disabled={saving || !reviewStats.keep}>
                {t("ptiPdfSave")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="text-destructive"
                onClick={discardScanReview}
                disabled={saving}
              >
                {t("ptiPdfDiscard")}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardContent className="p-2">
          <AdminTableScroll lockViewport={false}>
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-muted/30">
              <tr>
                {canWrite ? (
                  <th className="p-2 w-8">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = someSelected && !allSelected
                      }}
                      onChange={(e) => toggleSelectAll(e.target.checked)}
                      aria-label={t("ptiSelectAll")}
                    />
                  </th>
                ) : null}
                <th className="p-2 text-left">{t("ptiColSeq")}</th>
                <th className="p-2 text-left">{t("ptiColDate")}</th>
                <th className="p-2 text-left">{t("ptiColInvoiceNo")}</th>
                <th className="p-2 text-left">{t("ptiColSeller")}</th>
                <th className="p-2 text-left">{t("ptiColSellerTaxId")}</th>
                <th className="p-2 text-left">{t("ptiColBranch")}</th>
                <th className="p-2 text-right">{t("ptiColNet")}</th>
                <th className="p-2 text-right">{t("ptiColVat")}</th>
                <th className="p-2 text-left">{t("ptiSource")}</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id} className="border-t border-border/60">
                  {canWrite ? (
                    <td className="p-2">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(r.id)}
                        onChange={(e) => toggleSelected(r.id, e.target.checked)}
                        aria-label={t("ptiSelectRow")}
                      />
                    </td>
                  ) : null}
                  <td className="p-2 tabular-nums">{i + 1}</td>
                  <td className="p-2 tabular-nums">
                    <span className="inline-flex flex-wrap items-center gap-1">
                      {r.docDate}
                      {purchaseTaxDocMonthMismatch(r.docDate, r.taxMonth) ? (
                        <span
                          className="rounded bg-emerald-100 px-1 py-0.5 text-[10px] font-medium text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                          title={tr(t, "ptiCrossMonthBadgeTitle", { month: r.taxMonth })}
                        >
                          {t("ptiCrossMonthShort")}
                        </span>
                      ) : null}
                    </span>
                  </td>
                  <td className="p-2">{r.invoiceNo}</td>
                  <td className="p-2">{r.sellerName}</td>
                  <td className="p-2 tabular-nums">{r.sellerTaxId}</td>
                  <td className="p-2 tabular-nums">{displaySellerBranchForUi(r.sellerBranch)}</td>
                  <td className="p-2 text-right tabular-nums">{formatPp30Amount2(r.netAmount)}</td>
                  <td className="p-2 text-right tabular-nums">{formatPp30Amount2(r.vatAmount)}</td>
                  <td className="p-2 text-xs text-muted-foreground">
                    {r.source === "inbound_batch" ? t("ptiSourceInbound") : r.source === "pdf" ? t("ptiSourcePdf") : t("ptiSourceManual")}
                  </td>
                  <td className="relative z-10 p-2 whitespace-nowrap">
                    {canWrite ? (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="relative z-10 h-7 px-2"
                          onClick={(e) => {
                            e.preventDefault()
                            e.stopPropagation()
                            fillFromRow(r)
                          }}
                        >
                          {t("ptiEdit")}
                        </Button>
                        <Button type="button" variant="ghost" size="sm" className="relative z-10 h-7 px-2 text-destructive" onClick={() => void onDelete(r.id)}>
                          {t("ptiDelete")}
                        </Button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
              {!rows.length && !loading ? (
                <tr>
                  <td className="p-6 text-center text-muted-foreground" colSpan={canWrite ? 11 : 10}>
                    {tableMissing ? t("ptiTableMissing") : t("ptiEmpty")}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
          </AdminTableScroll>
        </CardContent>
      </Card>

      <Dialog open={previewPage != null} onOpenChange={(open) => { if (!open) setPreviewPage(null) }}>
        <DialogContent className="max-w-4xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{tr(t, "ptiPreviewTitle", { n: String(previewPage || "") })}</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">{t("ptiPreviewHint")}</p>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="min-h-[200px] rounded border bg-muted/20 p-1">
              {previewBusy ? (
                <p className="p-4 text-sm text-muted-foreground">{t("ptiPdfReading")}</p>
              ) : previewUrl ? (
                <img src={previewUrl} alt="" className="w-full h-auto" />
              ) : (
                <p className="p-4 text-sm text-muted-foreground">{t("ptiPreviewMissing")}</p>
              )}
            </div>
            <div className="space-y-2 text-xs">
              {reviewRows.map((r, idx) => ({ r, idx })).filter(({ r }) => r.page === previewPage).map(({ r, idx }) => {
                const flags = purchaseTaxReviewFlags(r, filingYearMonth)
                return (
                <div key={`${r.page}-${idx}`} className="rounded border p-2 space-y-2">
                  <div>
                    <Label className="text-[10px]">{t("ptiColInvoiceNo")}</Label>
                    <Input className={reviewWarnClass("h-7", !r.skip && !String(r.invoiceNo || "").trim())} value={r.invoiceNo} onChange={(e) => {
                      const invoiceNo = e.target.value
                      const unskipEmpty = r.skip && isPtiEmptyPageSkip(r.skipReason || "", t) && invoiceNo.trim()
                      patchReview(idx, { invoiceNo, skip: unskipEmpty ? false : r.skip, skipReason: unskipEmpty ? "" : r.skipReason })
                    }} />
                  </div>
                  <div>
                    <Label className="text-[10px]">{t("ptiColSeller")}</Label>
                    <Input className="h-7" value={r.sellerName} onChange={(e) => patchReview(idx, { sellerName: e.target.value })} />
                  </div>
                  <div>
                    <Label className="text-[10px]">{t("ptiColSellerTaxId")}</Label>
                    <Input className={reviewWarnClass("h-7", flags.includes("tin"))} value={r.sellerTaxId} onChange={(e) => patchReview(idx, { sellerTaxId: e.target.value.replace(/\D/g, "").slice(0, 13) })} />
                  </div>
                  <div>
                    <Label className="text-[10px]">{t("ptiColDate")}</Label>
                    <Input className={reviewWarnClass("h-7", flags.includes("month"))} type="date" value={r.docDate} onChange={(e) => patchReview(idx, { docDate: e.target.value })} />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-[10px]">{t("ptiColNet")}</Label>
                      <Input className={reviewWarnClass("h-7", flags.includes("vat"))} value={r.netAmount} onChange={(e) => patchReview(idx, { netAmount: e.target.value })} />
                    </div>
                    <div>
                      <Label className="text-[10px]">{t("ptiColVat")}</Label>
                      <Input className={reviewWarnClass("h-7", flags.includes("vat"))} value={r.vatAmount} onChange={(e) => patchReview(idx, { vatAmount: e.target.value })} />
                    </div>
                  </div>
                  {r.skip || flags.length ? <div>{reviewNoteChips(r)}</div> : null}
                </div>
                )
              })}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
