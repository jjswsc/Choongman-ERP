"use client"
import { appAlert } from "@/lib/app-message"

import * as React from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { AlertCircle } from "lucide-react"
import { useLang } from "@/lib/lang-context"
import { useT } from "@/lib/i18n"
import { useErpPageActive, useErpTabActive } from "@/lib/erp-page-visibility"
import { useAuth } from "@/lib/auth-context"
import { useStoreList } from "@/lib/api-client"
import {
  addExpenseAccrual,
  approveExpenseAccrual,
  executeExpensePayment,
  executeWithdrawal,
  registerExpenseFromBankTransaction,
  updateExpenseRegisterItem,
  updateExpenseAccrual,
  getAccountSubjects,
  getBankAccounts,
  getCardAccounts,
  getVendorsForPurchase,
  getVendorsForRelated,
  getInboundBatchesForLink,
  saveBankTransactionInboundLinks,
  markBankTransactionForCardBill,
  markBankTransactionForPettyCash,
  getBankWithdrawalsForCardBillQueueMark,
  registerCardExpenseFromBankTransaction,
  translateTexts,
  getHeadOfficeInfo,
  getStoreTaxFilingProfile,
  type AccountSubjectItem,
  type BankAccount,
  type CardAccount,
  type InboundBatchForLink,
  type UnlinkedBankWithdrawalForCard,
} from "@/lib/api-client"
import {
  EXPENSE_WITHDRAW_SUBJECT_FETCH,
  FIXED_ASSET_WITHDRAW_SUBJECT_FETCH,
  PURCHASE_WITHDRAW_SUBJECT_FETCH,
  TRANSFER_WITHDRAW_SUBJECT_FETCH,
  filterExpenseWithdrawAccountSubjects,
  filterFixedAssetAccountSubjects,
  filterPurchaseWithdrawAccountSubjects,
} from "@/lib/account-subject-withdraw-options"
import { translateApiMessage } from "@/lib/translate-api-message"
import { bankNoteUserDisplayText, defaultTaxRemittancePayeeName } from "@/lib/bank-transaction-note-meta"
import { expenseSearchViewCache } from "@/lib/expense-search-view-cache"
import { PURCHASE_PAYMENT_VIA_EXPENSE_ONLY_MESSAGE } from "@/lib/bank-purchase-payment-via-expense"
import { storesMatchForGradeLookup } from "@/lib/grade-store-key-variants"
import { useSearchParams, useRouter } from "next/navigation"
import { canonicalOfficeStore } from "@/lib/office-store-canonical"
import { moneyInputStringFromAmount, normalizeMoneyInputString, parseMoneyAmount } from "@/lib/money-amount"
import { getBangkokMonthRange } from "@/lib/bangkok-time"
import { encodeCardPayeeCode, parseCardAccountIdFromPayeeCode } from "@/lib/prepayment-accrual-categories"
import { memoLooksLikeCardBill } from "@/lib/card-bill-memo"
import { readLastCardAccountId, writeLastCardAccountId } from "@/lib/card-last-account"
import {
  QuickAddVendorDialog,
  type QuickAddVendorResult,
} from "@/components/erp/quick-add-vendor-dialog"
import { canManageVendorMaster } from "@/lib/permissions"
import { isSaasBrand } from "@/lib/app-brand"
import {
  resolveExpenseFeeAmounts,
  type ExpenseFeeVatMode,
} from "@/lib/expense-fee-vat"
import {
  expenseWhtAmountFromRate,
  expenseWhtBaseExVat,
} from "@/lib/expense-accrual-net"
import {
  normalizeExpenseWhtItems,
  primaryExpenseWhtRate,
  sumExpenseWhtTax,
  type ExpenseWhtItem,
} from "@/lib/expense-wht-items"
import {
  draftsFromExpenseWhtItems,
  expenseWhtItemsFromDrafts,
  type ExpenseWhtItemDraft,
} from "@/components/erp/expense-wht-items-editor"
import { openWhtCertificatePrintWindow } from "@/lib/open-wht-certificate-print"
import {
  resolveVendorPayeeForWht,
  resolveWhtWithholdingAgentCompany,
  whtCertificateFromExpenseRegister,
} from "@/lib/wht-certificate-data"
import {
  ExpenseDocumentAttachPanel,
  type ExpenseOcrFieldPayload,
} from "@/components/erp/expense-document-attach-panel"
import { ExpenseRecurringTemplatesBar } from "@/components/erp/expense-recurring-templates-bar"
import { resolveTemplateAccountSubjectId } from "@/lib/expense-recurring-templates"
import { ExpenseRegisterField } from "@/components/erp/expense-register-form-field"
import { suggestAccountSubjectId, suggestVendorFromHint } from "@/lib/expense-ocr-suggestions"
import {
  type ExpenseDocumentType,
  documentTypeFromInvoiceReceived,
  invoiceReceivedFromDocumentType,
} from "@/lib/expense-document-type"
import {
  todayStrBkk,
  processExpenseAttachmentFiles,
  isSelectableStoreOption,
  withdrawalCategoryFromTransferKind,
  transferKindFromWithdrawalCategory,
  categoryUsesAccountSubjectPicker,
  CATEGORY_MAIN_OPTIONS,
  DELIVERY_APP_FEE_PRESETS,
  CARD_FEE_PRESETS,
  resolveMonthEndDate,
  mapCategoryToMainSub,
  resolveWithdrawalCategory,
  pickOfficeStore,
  resolveStoreInList,
  type QuickAddVendorSeed,
  type TransferKind,
  type WithdrawalManagementTabProps,
  type WithdrawalVendorOption,
} from "./withdrawal-management-tab-utils"
import { WithdrawalSubTypeFields } from "./withdrawal-management-sub-type-fields"
import { WithdrawalPurchaseExpenseFields } from "./withdrawal-management-purchase-expense-fields"
import { WithdrawalTransferFields } from "./withdrawal-management-transfer-fields"
import { WithdrawalFixedAssetFields } from "./withdrawal-management-fixed-asset-fields"
import {
  getFixedAssetType,
  straightLineDepreciationRatePct,
  usefulLifeYearsToMonths,
} from "@/lib/fixed-asset-types"
import { WithdrawalAmountFields } from "./withdrawal-management-amount-fields"
import { WithdrawalSubmitActions } from "./withdrawal-management-submit-actions"
import { WithdrawalCardBillPickDialog } from "./withdrawal-management-card-bill-pick-dialog"
import { WithdrawalDeliveryFeeDialog } from "./withdrawal-management-delivery-fee-dialog"
import { WithdrawalCardFeeDialog } from "./withdrawal-management-card-fee-dialog"

export function WithdrawalManagementTab({ onAccrualSaved, onBatchWithdrawalSaved }: WithdrawalManagementTabProps = {}) {
  const { lang } = useLang()
  const t = useT(lang)
  const tt = React.useCallback((key: string, fallback: string) => {
    const v = t(key)
    if (!v || v === key) return fallback
    return v
  }, [t])
  const { auth } = useAuth()
  /** 법인 공용(bank_only) 포함 — Asia Commerce 등 통장·지출 매장 */
  const { bankAccountStores: stores } = useStoreList()

  const [transferKind, setTransferKind] = React.useState<TransferKind>("bank_to_petty")
  const [transferToCardAccountId, setTransferToCardAccountId] = React.useState<string>("")
  const [cardBillPickOpen, setCardBillPickOpen] = React.useState(false)
  const [cardBillPickLoading, setCardBillPickLoading] = React.useState(false)
  const [cardBillPickRows, setCardBillPickRows] = React.useState<UnlinkedBankWithdrawalForCard[]>([])
  const [cardBillPickSavingId, setCardBillPickSavingId] = React.useState<number | null>(null)
  const [cardBillPickQuery, setCardBillPickQuery] = React.useState("")
  const [cardBillPickRangeText, setCardBillPickRangeText] = React.useState("")
  const [transferBankAccountNo, setTransferBankAccountNo] = React.useState("")
  const [transferBankRecipientName, setTransferBankRecipientName] = React.useState("")
  const [transferToPettyStore, setTransferToPettyStore] = React.useState("")
  const [amount, setAmount] = React.useState("")
  const [transDate, setTransDate] = React.useState(todayStrBkk)
  const [memo, setMemo] = React.useState("")
  const [bankMemo, setBankMemo] = React.useState("")
  const [storeName, setStoreName] = React.useState("")
  const [categoryMain, setCategoryMain] = React.useState<string>("")
  const [categorySub, setCategorySub] = React.useState<string>("normal")
  const [vendorCode, setVendorCode] = React.useState("")
  const [accountSubjectId, setAccountSubjectId] = React.useState<string>("")
  const [accountId, setAccountId] = React.useState<string>("")
  const [assetName, setAssetName] = React.useState("")
  const [assetCode, setAssetCode] = React.useState("")
  const [usefulLifeMonths, setUsefulLifeMonths] = React.useState("60")
  const [assetType, setAssetType] = React.useState("office_equipment")
  const [readyToUseDate, setReadyToUseDate] = React.useState("")
  const [usefulLifeYears, setUsefulLifeYears] = React.useState("5")
  const [invoiceReceived, setInvoiceReceived] = React.useState(false)
  const [documentType, setDocumentType] = React.useState<ExpenseDocumentType | "">("")
  const [invoiceNo, setInvoiceNo] = React.useState("")
  /** 경비·매입 — 인보이스·영수증 첨부 (이미지/PDF, 최대 3개) */
  const [expenseAttachmentFiles, setExpenseAttachmentFiles] = React.useState<File[]>([])

  const applyDocumentType = React.useCallback((next: ExpenseDocumentType | "") => {
    setDocumentType(next)
    setInvoiceReceived(invoiceReceivedFromDocumentType(next || null))
  }, [])
  const [accrualVatAmount, setAccrualVatAmount] = React.useState("")
  const [accrualWhtItems, setAccrualWhtItems] = React.useState<ExpenseWhtItemDraft[]>([])
  /** ออกใบ50ทวิ — 브라우저에 기억해 수정·재진입 후에도 유지 */
  const [autoCreateWhtCert, setAutoCreateWhtCertState] = React.useState(false)
  React.useEffect(() => {
    try {
      setAutoCreateWhtCertState(window.localStorage.getItem("cm_erp_expense_auto_wht_cert") === "1")
    } catch {
      /* ignore */
    }
  }, [])
  const setAutoCreateWhtCert = React.useCallback((next: boolean) => {
    setAutoCreateWhtCertState(next)
    try {
      window.localStorage.setItem("cm_erp_expense_auto_wht_cert", next ? "1" : "0")
    } catch {
      /* ignore */
    }
  }, [])
  const [saving, setSaving] = React.useState(false)
  const [deliveryFeeSaving, setDeliveryFeeSaving] = React.useState(false)
  const [deliveryFeeMonth, setDeliveryFeeMonth] = React.useState(() => todayStrBkk().slice(0, 7))
  const [deliveryFeeAmounts, setDeliveryFeeAmounts] = React.useState<Record<string, string>>(() =>
    Object.fromEntries(DELIVERY_APP_FEE_PRESETS.map((preset) => [preset.id, ""]))
  )
  const [cardFeeSaving, setCardFeeSaving] = React.useState(false)
  const [cardFeeMonth, setCardFeeMonth] = React.useState(() => todayStrBkk().slice(0, 7))
  const [cardFeeAmounts, setCardFeeAmounts] = React.useState<Record<string, string>>(() =>
    Object.fromEntries(CARD_FEE_PRESETS.map((preset) => [preset.id, ""]))
  )
  const [deliveryFeeDialogOpen, setDeliveryFeeDialogOpen] = React.useState(false)
  const [cardFeeDialogOpen, setCardFeeDialogOpen] = React.useState(false)
  const [deliveryFeeVatMode, setDeliveryFeeVatMode] = React.useState<ExpenseFeeVatMode>("included")
  const [cardFeeVatMode, setCardFeeVatMode] = React.useState<ExpenseFeeVatMode>("included")
  /** 수수료 빠른 입력 시 메인 폼 금액·VAT 해석 기준 */
  const [activeFeeVatMode, setActiveFeeVatMode] = React.useState<ExpenseFeeVatMode | null>(null)
  const [expensePayMode, setExpensePayMode] = React.useState<"immediate" | "later">("later")
  const [payeeCode, setPayeeCode] = React.useState("")
  const [payeeName, setPayeeName] = React.useState("")
  const [payeeManual, setPayeeManual] = React.useState(false)
  const [quickAddVendorOpen, setQuickAddVendorOpen] = React.useState(false)
  const [quickAddVendorSeed, setQuickAddVendorSeed] = React.useState<QuickAddVendorSeed>({
    name: "",
    taxId: "",
    bankName: "",
    bankAccountNo: "",
  })
  const [payeeAccountHolder, setPayeeAccountHolder] = React.useState("")
  const [payeeBankName, setPayeeBankName] = React.useState("")
  const [payeeBankAccountNo, setPayeeBankAccountNo] = React.useState("")
  const lastBankAutofillCodeRef = React.useRef("")
  const [advanceInstallments, setAdvanceInstallments] = React.useState("1")
  const [advanceInstallmentCurrent, setAdvanceInstallmentCurrent] = React.useState("1")

  const [inboundBatchesForLink, setInboundBatchesForLink] = React.useState<InboundBatchForLink[]>([])
  const [inboundLinkAmounts, setInboundLinkAmounts] = React.useState<Record<number, string>>({})
  const [inboundLinkLoading, setInboundLinkLoading] = React.useState(false)

  const [vendors, setVendors] = React.useState<WithdrawalVendorOption[]>([])
  const [relatedVendors, setRelatedVendors] = React.useState<
    { code: string; name: string; bankAccountNo?: string | null; bankName?: string | null }[]
  >([])
  const [bankAccounts, setBankAccounts] = React.useState<BankAccount[]>([])
  const [cardAccounts, setCardAccounts] = React.useState<CardAccount[]>([])
  const [subjects, setSubjects] = React.useState<AccountSubjectItem[]>([])
  const [purchaseSubjects, setPurchaseSubjects] = React.useState<AccountSubjectItem[]>([])
  const [transferSubjects, setTransferSubjects] = React.useState<AccountSubjectItem[]>([])
  const [assetSubjects, setAssetSubjects] = React.useState<AccountSubjectItem[]>([])
  const [subjectEnglishNames, setSubjectEnglishNames] = React.useState<Record<number, string>>({})

  const searchParams = useSearchParams()
  const router = useRouter()
  const hasAppliedParams = React.useRef(false)
  const bankLinkStorePinned = React.useRef(false)
  const bankTransactionIdParam = searchParams.get("bankTransactionId")
  const editAccrualIdParam = searchParams.get("editAccrualId")
  const isEditAccrualMode = !!editAccrualIdParam && !!Number(editAccrualIdParam)
  const isAccrualAmountsLocked = isEditAccrualMode && searchParams.get("lockAmounts") === "1"
  const isEditMode = searchParams.get("editMode") === "1" && !!bankTransactionIdParam && !!Number(bankTransactionIdParam)
  const isBankLinkMode = !isEditMode && !!bankTransactionIdParam && !!Number(bankTransactionIdParam)
  /** 기존 통장 출금 건 수정·연동 — 지급예정(나중 지급) UI와 분리 */
  const isExistingBankTxMode = isEditMode || isBankLinkMode
  const updateExistingParam = searchParams.get("updateExisting") === "1"
  const startStrParam = searchParams.get("startStr")
  const endStrParam = searchParams.get("endStr")
  const returnTabParam = searchParams.get("returnTab")
  const returnOpenRegisterTxIdParam = searchParams.get("openRegisterTxId")

  const effectivePaymentMethod = "bank" as const
  const showBankAccountOutsideTransfer = categoryMain !== "transfer"

  React.useEffect(() => {
    if (isExistingBankTxMode) return
    if (categoryMain === "purchase") setExpensePayMode("later")
    if (categoryMain === "fixed_asset") setExpensePayMode("later")
  }, [categoryMain, isExistingBankTxMode])

  React.useEffect(() => {
    if (hasAppliedParams.current) return
    const amountParam = searchParams.get("amount")
    const bankMemoParam = searchParams.get("bankMemo")
    const transDateParam = searchParams.get("transDate")
    const accountIdParam = searchParams.get("accountId")
    const btIdParam = searchParams.get("bankTransactionId")
    const vendorCodeParam = searchParams.get("vendorCode")
    const payeeCodeParam = searchParams.get("payeeCode")
    const payeeNameParam = searchParams.get("payeeName")
    const accountSubjectIdParam = searchParams.get("accountSubjectId")
    const bankNoteParam = searchParams.get("bankNote")
    const memoParam = searchParams.get("memo")
    const categoryParam = searchParams.get("category")
    const storeNameParam = searchParams.get("storeName")
    const editAccrualId = searchParams.get("editAccrualId")
    const accrualVatParam = searchParams.get("accrualVat")
    const accrualWhtParam = searchParams.get("accrualWht")
    const accrualWhtItemsParam = searchParams.get("accrualWhtItems")
    const invoiceReceivedParam = searchParams.get("invoiceReceived")
    const invoiceNoParam = searchParams.get("invoiceNo")
    const payeeAccountHolderParam = searchParams.get("payeeAccountHolder")
    const payeeBankNameParam = searchParams.get("payeeBankName")
    const payeeBankAccountNoParam = searchParams.get("payeeBankAccountNo")
    const hasAnyParam =
      amountParam ||
      bankMemoParam ||
      transDateParam ||
      accountIdParam ||
      btIdParam ||
      vendorCodeParam ||
      payeeCodeParam ||
      payeeNameParam ||
      accountSubjectIdParam ||
      bankNoteParam ||
      memoParam ||
      categoryParam ||
      storeNameParam ||
      editAccrualId ||
      accrualVatParam ||
      accrualWhtParam ||
      accrualWhtItemsParam ||
      invoiceReceivedParam ||
      invoiceNoParam ||
      payeeAccountHolderParam ||
      payeeBankNameParam ||
      payeeBankAccountNoParam
    if (hasAnyParam) {
      hasAppliedParams.current = true
      if (amountParam && parseMoneyAmount(amountParam) > 0) setAmount(moneyInputStringFromAmount(amountParam))
      if (bankMemoParam) setBankMemo(bankMemoParam)
      if (bankNoteParam || memoParam) {
        setMemo(memoParam || bankNoteUserDisplayText(bankNoteParam || "") || "")
      }
      if (transDateParam && /^\d{4}-\d{2}-\d{2}$/.test(transDateParam)) setTransDate(transDateParam)
      if (accountIdParam) setAccountId(accountIdParam)
      if (btIdParam) {
        const mapped = mapCategoryToMainSub(categoryParam || "")
        setCategoryMain(mapped.main)
        if (mapped.sub) setCategorySub(mapped.sub)
        if (mapped.main === "transfer") {
          const fromCat = transferKindFromWithdrawalCategory(categoryParam || "")
          if (fromCat !== "bank_general") {
            setTransferKind(fromCat)
          } else if (memoLooksLikeCardBill(bankMemoParam || memoParam || "")) {
            setTransferKind("bank_to_card")
          } else {
            setTransferKind(fromCat)
          }
        }
        setExpensePayMode("immediate")
      }
      if (vendorCodeParam) {
        const vc = vendorCodeParam.trim()
        setVendorCode(vc)
        setPayeeCode(vc)
        setPayeeName(vc)
        setPayeeManual(true)
      }
      if (payeeCodeParam || payeeNameParam) {
        setPayeeCode(payeeCodeParam || payeeNameParam || "")
        setPayeeName(payeeNameParam || payeeCodeParam || "")
        setPayeeManual(true)
      }
      if (accountSubjectIdParam) setAccountSubjectId(accountSubjectIdParam)
      if (categoryParam) {
        const mapped = mapCategoryToMainSub(categoryParam)
        setCategoryMain(mapped.main)
        if (mapped.sub) setCategorySub(mapped.sub)
        if (mapped.main === "transfer") {
          const fromCat = transferKindFromWithdrawalCategory(categoryParam)
          if (fromCat !== "bank_general") {
            setTransferKind(fromCat)
          } else if (memoLooksLikeCardBill(bankMemoParam || memoParam || "")) {
            setTransferKind("bank_to_card")
          } else {
            setTransferKind(fromCat)
          }
        }
      }
      if (payeeCodeParam) {
        const cardId = parseCardAccountIdFromPayeeCode(payeeCodeParam)
        if (cardId) setTransferToCardAccountId(String(cardId))
      }
      if (storeNameParam) {
        setStoreName(storeNameParam)
        bankLinkStorePinned.current = true
      }
      if (accrualVatParam != null && accrualVatParam !== "") {
        const v = Math.max(0, Number(accrualVatParam) || 0)
        setAccrualVatAmount(v > 0 ? String(v) : "")
      }
      if (accrualWhtItemsParam) {
        try {
          const parsed = JSON.parse(accrualWhtItemsParam) as unknown
          const items = draftsFromExpenseWhtItems(normalizeExpenseWhtItems(parsed))
          if (items.length > 0) setAccrualWhtItems(items)
        } catch {
          /* ignore */
        }
      } else if (accrualWhtParam != null && accrualWhtParam !== "") {
        const w = Math.max(0, Number(accrualWhtParam) || 0)
        if (w > 0) {
          setAccrualWhtItems(
            draftsFromExpenseWhtItems([
              { incomeType: "ค่าบริการ", rate: 0, baseAmount: 0, taxAmount: w },
            ])
          )
        }
      }
      if (invoiceReceivedParam === "1" || invoiceReceivedParam === "true") {
        applyDocumentType(documentTypeFromInvoiceReceived(true) || "tax_invoice")
      }
      if (invoiceNoParam) setInvoiceNo(invoiceNoParam)
      if (editAccrualId) {
        setExpensePayMode("later")
        // 수정 진입 시 계좌 파라미터는 항상 반영(빈 문자열 포함)
        setPayeeAccountHolder(payeeAccountHolderParam ?? "")
        setPayeeBankName(payeeBankNameParam ?? "")
        setPayeeBankAccountNo(payeeBankAccountNoParam ?? "")
        const bankCode = (vendorCodeParam || payeeCodeParam || "").trim()
        if (bankCode) lastBankAutofillCodeRef.current = bankCode
      } else {
        if (payeeAccountHolderParam != null) setPayeeAccountHolder(payeeAccountHolderParam)
        if (payeeBankNameParam != null) setPayeeBankName(payeeBankNameParam)
        if (payeeBankAccountNoParam != null) setPayeeBankAccountNo(payeeBankAccountNoParam)
      }
    }
  }, [searchParams, applyDocumentType])

  React.useEffect(() => {
    if (!isBankLinkMode || bankLinkStorePinned.current) return
    const accountIdParam = searchParams.get("accountId")
    if (!accountIdParam) return
    const acc = bankAccounts.find((a) => String(a.id) === accountIdParam)
    const accStore = String(acc?.store || "").trim()
    if (accStore) {
      setStoreName(accStore)
      bankLinkStorePinned.current = true
    }
  }, [isBankLinkMode, bankAccounts, searchParams])

  const loadInboundBatchesForLink = React.useCallback(async () => {
    if (categoryMain !== "purchase" || !vendorCode.trim() || isBankLinkMode || isEditMode) {
      setInboundBatchesForLink([])
      setInboundLinkAmounts({})
      return
    }
    setInboundLinkLoading(true)
    try {
      const list = await getInboundBatchesForLink({ vendorCode: vendorCode.trim() })
      setInboundBatchesForLink(list || [])
    } catch {
      setInboundBatchesForLink([])
    } finally {
      setInboundLinkLoading(false)
    }
    setInboundLinkAmounts({})
  }, [categoryMain, vendorCode, isBankLinkMode, isEditMode])

  React.useEffect(() => {
    loadInboundBatchesForLink()
  }, [loadInboundBatchesForLink])

  React.useEffect(() => {
    const vc = searchParams.get("vendorCode")
    if (!vc || !isBankLinkMode || vendors.length === 0) return
    const v = vendors.find((x) => x.code === vc)
    if (v && payeeCode === vc && payeeName === vc) {
      setPayeeName(v.name)
      setPayeeManual(false)
    }
  }, [vendors, searchParams, isBankLinkMode, payeeCode, payeeName])

  React.useEffect(() => {
    if (categoryUsesAccountSubjectPicker(categoryMain, transferKind)) return
    if (accountSubjectId) setAccountSubjectId("")
  }, [categoryMain, transferKind, accountSubjectId])

  React.useEffect(() => {
    if (categoryMain === "transfer" && transferKind === "bank_to_petty" && storeName) {
      setTransferToPettyStore(storeName)
    }
  }, [categoryMain, transferKind, storeName])

  const pettyCashStoreOptions = React.useMemo(
    () => (stores || []).filter((s) => s && s !== "All"),
    [stores]
  )

  const transferBankAccountsForStore = React.useMemo(() => {
    const sn = String(storeName || "").trim()
    if (!sn) return bankAccounts
    return bankAccounts.filter((a) => storesMatchForGradeLookup(a.store, sn))
  }, [bankAccounts, storeName])

  const transferCardAccountsForStore = React.useMemo(() => {
    const sn = String(storeName || "").trim()
    if (!sn) return cardAccounts
    return cardAccounts.filter((a) => {
      const cardStore = String(a.store || "").trim()
      return !cardStore || storesMatchForGradeLookup(cardStore, sn)
    })
  }, [cardAccounts, storeName])

  React.useEffect(() => {
    if (categoryMain !== "transfer") return
    setAccountId((prev) => {
      const list = transferBankAccountsForStore
      const exists = list.some((a) => String(a.id) === prev)
      if (exists) return prev
      return list[0] ? String(list[0].id) : ""
    })
  }, [categoryMain, transferBankAccountsForStore])

  React.useEffect(() => {
    if (categoryMain !== "transfer" || transferKind !== "bank_to_card") return
    setTransferToCardAccountId((prev) => {
      if (prev && transferCardAccountsForStore.some((a) => String(a.id) === prev)) return prev
      const last = readLastCardAccountId()
      if (last && transferCardAccountsForStore.some((a) => String(a.id) === last)) return last
      return ""
    })
  }, [categoryMain, transferKind, transferCardAccountsForStore])

  const availableStores = React.useMemo(() => {
    const merged = Array.from(
      new Set(
        [...(stores || []), String(auth?.store || "").trim()]
          .map((s) => canonicalOfficeStore(String(s || "").trim()))
          .filter(isSelectableStoreOption)
      )
    )
    return merged
      .sort((a, b) => {
        const lower = (x: string) => String(x).toLowerCase()
        const aOffice = ["office", "본사", "오피스"].includes(lower(a)) || lower(a).includes("office")
        const bOffice = ["office", "본사", "오피스"].includes(lower(b)) || lower(b).includes("office")
        if (aOffice && !bOffice) return -1
        if (!aOffice && bOffice) return 1
        return 0
      })
  }, [auth?.store, stores])

  const displayStoreName = React.useMemo(
    () => resolveStoreInList(storeName, availableStores),
    [storeName, availableStores]
  )

  const storeSelectOptions = React.useMemo(() => {
    const pinned = String(storeName || "").trim()
    if (!pinned || availableStores.includes(pinned)) return availableStores
    return [pinned, ...availableStores]
  }, [availableStores, storeName])

  React.useEffect(() => {
    if (availableStores.length === 0) return
    if (bankLinkStorePinned.current) {
      const resolved = resolveStoreInList(storeName, availableStores)
      if (resolved && resolved !== storeName && availableStores.includes(resolved)) {
        setStoreName(resolved)
      }
      return
    }
    if (storeName && availableStores.includes(storeName)) return
    if (storeName) {
      const fuzzy = resolveStoreInList(storeName, availableStores)
      if (availableStores.includes(fuzzy)) {
        setStoreName(fuzzy)
        return
      }
    }
    setStoreName(pickOfficeStore(availableStores))
  }, [availableStores, storeName])

  const withdrawalPageActive = useErpPageActive()
  const withdrawalTabActive = useErpTabActive()
  React.useEffect(() => {
    const reloadSubjects = () => {
      getAccountSubjects(EXPENSE_WITHDRAW_SUBJECT_FETCH).catch(() => []).then(setSubjects)
      getAccountSubjects(PURCHASE_WITHDRAW_SUBJECT_FETCH).catch(() => []).then(setPurchaseSubjects)
      getAccountSubjects(TRANSFER_WITHDRAW_SUBJECT_FETCH).catch(() => []).then(setTransferSubjects)
      getAccountSubjects(FIXED_ASSET_WITHDRAW_SUBJECT_FETCH).catch(() => []).then(setAssetSubjects)
    }
    reloadSubjects()
    if (!withdrawalPageActive || !withdrawalTabActive) return
    const onVisible = () => {
      if (document.visibilityState === "visible") reloadSubjects()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [withdrawalPageActive, withdrawalTabActive])

  const expenseSubjectOptions = React.useMemo(
    () => filterExpenseWithdrawAccountSubjects(subjects),
    [subjects]
  )
  const purchaseSubjectOptions = React.useMemo(
    () => filterPurchaseWithdrawAccountSubjects(purchaseSubjects),
    [purchaseSubjects]
  )
  const assetSubjectOptions = React.useMemo(
    () => filterFixedAssetAccountSubjects(assetSubjects),
    [assetSubjects]
  )

  React.useEffect(() => {
    if (categoryMain !== "fixed_asset") return
    const def = getFixedAssetType(assetType)
    setUsefulLifeYears(String(def.defaultUsefulLifeYears))
    setUsefulLifeMonths(String(usefulLifeYearsToMonths(def.defaultUsefulLifeYears)))
    const preferred =
      assetSubjectOptions.find((s) => String(s.code || "").trim() === def.assetAccountCode) ||
      assetSubjectOptions.find((s) => String(s.code || "").trim() === "1490") ||
      assetSubjectOptions.find((s) => String(s.code || "").trim() === "1460") ||
      assetSubjectOptions[0]
    if (preferred?.id != null) setAccountSubjectId(String(preferred.id))
  }, [assetType, categoryMain, assetSubjectOptions])

  React.useEffect(() => {
    if (categoryMain !== "fixed_asset") return
    const y = Number(usefulLifeYears)
    if (!Number.isFinite(y) || y <= 0) return
    setUsefulLifeMonths(String(usefulLifeYearsToMonths(y)))
  }, [usefulLifeYears, categoryMain])

  const faDepRatePct = String(
    straightLineDepreciationRatePct(
      Number(usefulLifeYears) || getFixedAssetType(assetType).defaultUsefulLifeYears
    )
  )

  React.useEffect(() => {
    if (categoryMain !== "purchase") return
    if (accountSubjectId && purchaseSubjectOptions.some((s) => String(s.id) === accountSubjectId)) return
    const preferred =
      purchaseSubjectOptions.find((s) => String(s.code || "").trim() === "5111") ||
      purchaseSubjectOptions[0]
    if (preferred?.id != null) setAccountSubjectId(String(preferred.id))
  }, [categoryMain, purchaseSubjectOptions, accountSubjectId])

  React.useEffect(() => {
    getVendorsForPurchase().catch(() => []).then(setVendors)
    getVendorsForRelated().catch(() => []).then(setRelatedVendors)
    getCardAccounts().catch(() => []).then((list) => setCardAccounts(list || []))
  }, [])

  React.useEffect(() => {
    const candidates = [...subjects, ...transferSubjects, ...assetSubjects].filter((s) => !s.nameEn && (s.name || "").trim())
    if (candidates.length === 0) {
      setSubjectEnglishNames({})
      return
    }
    let cancelled = false
    ;(async () => {
      try {
        const translated = await translateTexts(candidates.map((s) => s.name.trim()), "en")
        if (cancelled) return
        const mapped: Record<number, string> = {}
        candidates.forEach((s, idx) => {
          const txt = String(translated[idx] || "").trim()
          if (txt && s.id != null) mapped[s.id] = txt
        })
        setSubjectEnglishNames(mapped)
      } catch {
        if (!cancelled) setSubjectEnglishNames({})
      }
    })()
    return () => {
      cancelled = true
    }
  }, [subjects, transferSubjects, assetSubjects])

  const getSubjectLabel = React.useCallback((s: AccountSubjectItem) => {
    return s.nameEn || (s.id != null ? subjectEnglishNames[s.id] : undefined) || s.name
  }, [subjectEnglishNames])

  React.useEffect(() => {
    const list = availableStores
    const effectiveStore = isExistingBankTxMode
      ? ""
      : storeName || (list[0] ? pickOfficeStore(list) : "")
    getBankAccounts({
      store: effectiveStore || undefined,
      userStore: auth?.store,
      userRole: auth?.role,
    })
      .catch(() => [])
      .then((accounts) => {
        setBankAccounts(accounts || [])
        setAccountId((prev) => {
          const urlAccountId = String(searchParams.get("accountId") || "").trim()
          const pinned = prev || urlAccountId
          if (isExistingBankTxMode && pinned) {
            const exists = (accounts || []).some((a) => String(a.id) === pinned)
            if (exists) return pinned
          }
          const exists = (accounts || []).some((a) => String(a.id) === prev)
          if (exists) return prev
          const first = (accounts || [])[0]
          return first ? String(first.id) : ""
        })
      })
  }, [storeName, auth?.role, auth?.store, availableStores, isExistingBankTxMode, searchParams])

  const currentMain = CATEGORY_MAIN_OPTIONS.find((c) => c.value === categoryMain)
  const hasSub = currentMain && currentMain.sub.length > 0
  const hasTaxSub = categoryMain === "tax"
  const hasLoanSub = categoryMain === "loan"
  /** 경비·매입·고정자산: 인보이스/영수증 첨부·VAT(·원천) */
  const supportsExpenseDocs =
    categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset"

  const isLaterPayment =
    !isExistingBankTxMode &&
    ((categoryMain === "transfer" && transferKind === "bank_to_petty") ||
      ((categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset") &&
        expensePayMode === "later"))

  /** 「출금 등록」= 내부 통장 행 → 통장 조회 목록에서 숨김. 기존 통장 줄 저장(บันทึก)과 구분. */
  const showNewWithdrawBankHiddenHint =
    !!categoryMain &&
    !isExistingBankTxMode &&
    !isLaterPayment &&
    !(categoryMain === "transfer" && transferKind === "bank_to_card")

  const resolveAccountIdForSave = React.useCallback((): number => {
    const fromState = Number(accountId || 0)
    if (fromState > 0) return fromState
    const fromUrl = Number(searchParams.get("accountId") || 0)
    if (fromUrl > 0) return fromUrl
    const first = bankAccounts[0]
    return first ? Number(first.id) : 0
  }, [accountId, bankAccounts, searchParams])

  const showRecurringTemplatesBar = categoryMain === "purchase" || categoryMain === "expense"

  const handleExpenseOcrFields = React.useCallback(
    (f: ExpenseOcrFieldPayload, meta?: { force?: boolean }) => {
      const force = meta?.force === true
      const amountEmpty = parseMoneyAmount(amount) <= 0
      const vatEmpty = Math.max(0, Math.abs(Number(String(accrualVatAmount).replace(/,/g, "")) || 0)) <= 0
      const whtEmpty = sumExpenseWhtTax(expenseWhtItemsFromDrafts(accrualWhtItems)) <= 0

      // 업로드 자동기입: 이미 입력·은행에서 넘어온 금액은 유지. 「지금 인식」만 덮어쓰기.
      if (f.amount && f.amount > 0 && (force || amountEmpty)) {
        setAmount(moneyInputStringFromAmount(f.amount))
      }
      if (f.vatAmount && f.vatAmount > 0 && (force || vatEmpty)) {
        setAccrualVatAmount(moneyInputStringFromAmount(f.vatAmount))
      }
      if (f.withholdingTaxAmount && f.withholdingTaxAmount > 0 && (force || whtEmpty)) {
        const tax = f.withholdingTaxAmount
        const g = parseMoneyAmount(amount)
        const v = Math.max(0, Number(String(accrualVatAmount).replace(/,/g, "")) || 0)
        const base = expenseWhtBaseExVat(g, v)
        setAccrualWhtItems(
          draftsFromExpenseWhtItems([
            {
              incomeType: "ค่าบริการ",
              rate: 0,
              baseAmount: base,
              taxAmount: tax,
            },
          ])
        )
      }
      // 일자는 기본값이 오늘이므로 빈칸 판정 대신: 금액이 이미 있으면(은행 연동 등) 유지, 아니면 OCR 반영
      if (
        f.expenseDate &&
        /^\d{4}-\d{2}-\d{2}$/.test(f.expenseDate) &&
        (force || amountEmpty)
      ) {
        setTransDate(f.expenseDate)
      }
      if (f.invoiceNo && (force || !invoiceNo.trim())) {
        setInvoiceNo(f.invoiceNo)
        // 문서번호가 인식되면 유형이 비어 있을 때 Invoice로 기본 선택
        if (!documentType) applyDocumentType("invoice")
      }
      if (f.vendorNameHint) {
        const vendor = suggestVendorFromHint(vendors, f.vendorNameHint)
        if (vendor) {
          setPayeeCode(vendor.code)
          setPayeeName(vendor.name)
          setPayeeManual(false)
          if (categoryMain === "purchase") setVendorCode(vendor.code)
        } else if (!payeeName.trim()) {
          setPayeeName(f.vendorNameHint)
          setPayeeManual(true)
        }
      }
      if (categoryMain === "expense" && !accountSubjectId) {
        const subjectOpts = expenseSubjectOptions
          .filter((s) => s.id != null)
          .map((s) => ({ id: s.id!, code: s.code, name: s.name, nameEn: s.nameEn }))
        const sid = suggestAccountSubjectId(subjectOpts, {
          vendorName: f.vendorNameHint || payeeName,
          memo: [memo, f.vendorNameHint].filter(Boolean).join(" "),
          vendorCode: payeeCode,
        })
        if (sid) setAccountSubjectId(String(sid))
      }
    },
    [
      accountSubjectId,
      accrualVatAmount,
      accrualWhtItems,
      amount,
      applyDocumentType,
      categoryMain,
      documentType,
      invoiceNo,
      memo,
      payeeCode,
      payeeName,
      expenseSubjectOptions,
      vendors,
    ]
  )

  const accrualWhtNormalized = React.useMemo(
    () => expenseWhtItemsFromDrafts(accrualWhtItems),
    [accrualWhtItems]
  )
  const accrualWhtTotal = React.useMemo(
    () => sumExpenseWhtTax(accrualWhtNormalized),
    [accrualWhtNormalized]
  )
  const accrualWhtRate = React.useMemo(
    () => primaryExpenseWhtRate(accrualWhtNormalized),
    [accrualWhtNormalized]
  )
  const remainingWhtBase = React.useMemo(() => {
    const g = parseMoneyAmount(amount)
    const v = Math.max(0, Number(String(accrualVatAmount).replace(/,/g, "")) || 0)
    return expenseWhtBaseExVat(g, v)
  }, [amount, accrualVatAmount])

  const accrualNetPreview = React.useMemo(() => {
    if (
      categoryMain !== "purchase" &&
      categoryMain !== "expense" &&
      categoryMain !== "fixed_asset"
    ) {
      return null
    }
    const g = parseMoneyAmount(amount)
    return Math.max(0, g - accrualWhtTotal)
  }, [categoryMain, amount, accrualWhtTotal])

  const singleWhtRate = accrualWhtItems.length === 1 ? accrualWhtItems[0]?.rate : null
  const singleWhtKey = accrualWhtItems.length === 1 ? accrualWhtItems[0]?.key : null
  React.useEffect(() => {
    if (
      categoryMain !== "purchase" &&
      categoryMain !== "expense" &&
      categoryMain !== "fixed_asset"
    ) {
      return
    }
    if (accrualWhtItems.length !== 1) return
    const it = accrualWhtItems[0]
    if (!it || it.rate == null || it.rate <= 0) return
    const g = parseMoneyAmount(amount)
    const v = Math.max(0, Number(String(accrualVatAmount).replace(/,/g, "")) || 0)
    const wht = expenseWhtAmountFromRate(g, v, it.rate)
    const base = expenseWhtBaseExVat(g, v)
    const nextBase = base > 0 ? moneyInputStringFromAmount(base) : ""
    const nextTax = wht > 0 ? moneyInputStringFromAmount(wht) : ""
    if (it.baseAmount === nextBase && it.taxAmount === nextTax) return
    setAccrualWhtItems([{ ...it, baseAmount: nextBase, taxAmount: nextTax }])
    // amount·VAT·세율만 따라감. 세금 칸을 손으로 고친 직후 덮어쓰지 않음.
  }, [categoryMain, amount, accrualVatAmount, singleWhtRate, singleWhtKey])

  const resolvePayeeForWht = React.useCallback(
    (codeRaw: string, nameRaw: string) => resolveVendorPayeeForWht(vendors, codeRaw, nameRaw),
    [vendors]
  )

  const openExpenseWhtCertificateIfNeeded = React.useCallback(
    async (params: {
      certificateNo: string
      payeeName: string
      payeeTaxId?: string
      payeeAddress?: string
      grossInclVat: number
      vatAmount: number
      whtAmount: number
      whtRate: number | null
      paymentDate: string
      memo?: string
      storeName?: string
      whtItems?: ExpenseWhtItem[]
    }) => {
      if (!autoCreateWhtCert || params.whtAmount <= 0) return
      try {
        const ho = await getHeadOfficeInfo()
        const storeKey = String(params.storeName || "").trim()
        const profileRes = storeKey
          ? await getStoreTaxFilingProfile(storeKey).catch(() => ({ profile: null }))
          : { profile: null }
        const agent = resolveWhtWithholdingAgentCompany({
          headOffice: {
            companyName: ho.companyName || "",
            taxId: ho.taxId || "",
            address: ho.address || "",
            phone: ho.phone,
          },
          storeName: storeKey,
          profile: profileRes.profile,
          payeeTaxId: params.payeeTaxId,
        })
        const cert = whtCertificateFromExpenseRegister(
          {
            certificateNo: params.certificateNo,
            paymentDate: params.paymentDate,
            payeeName: params.payeeName,
            payeeTaxId: params.payeeTaxId,
            payeeAddress: params.payeeAddress,
            grossInclVat: params.grossInclVat,
            vatAmount: params.vatAmount,
            whtRate: params.whtRate,
            whtAmount: params.whtAmount,
            memo: params.memo,
            storeName: params.storeName,
            whtItems: params.whtItems,
          },
          agent
        )
        if (cert) openWhtCertificatePrintWindow([cert], lang)
      } catch (e) {
        console.error("openExpenseWhtCertificateIfNeeded:", e)
      }
    },
    [autoCreateWhtCert, lang]
  )

  const sumInboundLinkAmounts = React.useCallback(() => {
    return Object.values(inboundLinkAmounts).reduce((sum, raw) => {
      const n = Number(String(raw).replace(/,/g, ""))
      return sum + (Number.isFinite(n) && n > 0 ? n : 0)
    }, 0)
  }, [inboundLinkAmounts])

  const resolvePurchaseVendorPayee = React.useCallback(
    (codeRaw: string) => {
      const code = String(codeRaw || "").trim()
      if (!code) return { code: "", name: "" }
      const found = vendors.find((v) => v.code === code)
      return { code, name: found?.name || code }
    },
    [vendors]
  )

  const applyVendorBankFields = React.useCallback(
    (codeRaw: string, force = false) => {
      const code = String(codeRaw || "").trim()
      const found = vendors.find((v) => v.code === code)
      if (!found) return
      if (force) {
        setPayeeAccountHolder(found.name || "")
        setPayeeBankName(found.bankName || "")
        setPayeeBankAccountNo(found.bankAccountNo || "")
        return
      }
      // 수정 모드: 빈 값(명시적 비움)을 거래처 마스터로 다시 채우지 않음
      if (isEditAccrualMode) return
      setPayeeAccountHolder((prev) => prev || found.name || "")
      setPayeeBankName((prev) => prev || found.bankName || "")
      setPayeeBankAccountNo((prev) => prev || found.bankAccountNo || "")
    },
    [vendors, isEditAccrualMode]
  )

  const canAddVendor = isSaasBrand() || canManageVendorMaster(auth?.role || "", auth?.store || "")

  const openQuickAddVendor = React.useCallback(
    (seed?: Partial<QuickAddVendorSeed>) => {
      setQuickAddVendorSeed({
        name: (seed?.name ?? payeeName).trim(),
        taxId: (seed?.taxId ?? "").trim(),
        bankName: (seed?.bankName ?? payeeBankName).trim(),
        bankAccountNo: (seed?.bankAccountNo ?? payeeBankAccountNo).trim(),
      })
      setQuickAddVendorOpen(true)
    },
    [payeeName, payeeBankName, payeeBankAccountNo]
  )

  const handleQuickAddVendorSaved = React.useCallback(
    async (v: QuickAddVendorResult) => {
      const next = {
        code: v.code,
        name: v.name,
        bankAccountNo: v.bankAccountNo ?? null,
        bankName: v.bankName ?? null,
        taxId: v.taxId,
        address: v.address,
      }
      setVendors((prev) => {
        if (prev.some((x) => x.code === v.code)) {
          return prev.map((x) => (x.code === v.code ? { ...x, ...next } : x))
        }
        return [...prev, next].sort((a, b) =>
          (a.name || a.code).localeCompare(b.name || b.code, undefined, { sensitivity: "base" })
        )
      })
      // 온라인 캐시 갱신 (다음 진입 시 목록에 반영)
      void getVendorsForPurchase().then(setVendors).catch(() => {})
      setPayeeManual(false)
      if (categoryMain === "purchase") {
        setVendorCode(v.code)
      }
      setPayeeCode(v.code)
      setPayeeName(v.name)
      lastBankAutofillCodeRef.current = v.code
      setPayeeAccountHolder(v.name || "")
      setPayeeBankName(v.bankName || "")
      setPayeeBankAccountNo(v.bankAccountNo || "")
    },
    [categoryMain]
  )

  React.useEffect(() => {
    const code = (categoryMain === "purchase" ? vendorCode : payeeCode).trim()
    if (!code || payeeManual) return
    const force = lastBankAutofillCodeRef.current !== "" && lastBankAutofillCodeRef.current !== code
    lastBankAutofillCodeRef.current = code
    applyVendorBankFields(code, force)
  }, [categoryMain, vendorCode, payeeCode, payeeManual, applyVendorBankFields])

  const getAutoPayeeName = React.useCallback((withdrawalCategory: string): string => {
    const map: Record<string, string> = {
      purchase_payment: tt("wm_purchase", "Purchase Payment"),
      purchase_advance: tt("wm_advance", "Advance Payment"),
      expense: tt("wm_expense", "Expense"),
      expense_advance: tt("wm_advance", "Advance Payment"),
      fixed_asset: tt("wm_fixed_asset", "Fixed Asset"),
      transfer: tt("wm_transfer", "Transfer"),
      tax_vat: tt("wm_tax_vat", "VAT"),
      tax_withholding: tt("wm_tax_withholding", "Withholding Tax"),
      tax_corporate: tt("wm_tax_corporate", "Corporate Tax"),
      tax_sso: tt("wm_tax_sso", "Social Security"),
      loan_repayment: tt("wm_loan_repayment", "Loan Repayment"),
      loan_given: tt("wm_loan_given", "Loan Given"),
      correction: tt("wm_correction", "Correction"),
      dividend: tt("wm_dividend", "Dividend/Owner Draw"),
    }
    return map[withdrawalCategory] || tt("wm_expense", "Expense")
  }, [tt])

  const handleRegisterAccrual = async () => {
    let amt = parseMoneyAmount(amount)
    if (
      categoryMain === "purchase" &&
      (!Number.isFinite(amt) || amt <= 0)
    ) {
      const fromLinks = sumInboundLinkAmounts()
      if (fromLinks > 0) {
        amt = fromLinks
        setAmount(String(fromLinks))
      }
    }
    const withdrawalCategory =
      categoryMain === "transfer"
        ? withdrawalCategoryFromTransferKind(transferKind)
        : resolveWithdrawalCategory(categoryMain, categorySub)
    let code = payeeCode.trim()
    let name = payeeName.trim()
    if (categoryMain === "purchase") {
      if (!vendorCode.trim()) {
        await appAlert(tt("inAlertSelectVendor", "Please select a vendor."))
        return
      }
      if (!accountSubjectId || !purchaseSubjectOptions.some((s) => String(s.id) === accountSubjectId)) {
        await appAlert(tt("wm_accountSubjectPlaceholder", "Please select an account subject."))
        return
      }
      const resolved = resolvePurchaseVendorPayee(vendorCode)
      code = resolved.code
      name = resolved.name
    } else if (categoryMain === "expense" || categoryMain === "fixed_asset") {
      if (!code && !name) {
        await appAlert(tt("expensePayeeRequired", "Please select or enter a payee."))
        return
      }
      if (!code) code = name
      if (!name) name = code
    } else if (categoryMain === "transfer") {
      if (transferKind === "bank_to_petty") {
        if (!transferToPettyStore.trim()) {
          await appAlert(tt("wm_transferToPetty", "패티캐시 매장") + tt("msg_enter_required_suffix", " is required."))
          return
        }
        code = transferToPettyStore.trim()
        name = `${transferToPettyStore.trim()} · ${tt("wm_transferKindBankToPetty", "통장 → 패티캐시")}`
      } else if (transferKind === "bank_to_card") {
        if (!transferToCardAccountId) {
          await appAlert(tt("wm_transferCardRequired", "이미 나간 대금을 연결할 카드를 선택하세요."))
          return
        }
        code = encodeCardPayeeCode(Number(transferToCardAccountId))
        const card = cardAccounts.find((a) => String(a.id) === transferToCardAccountId)
        name = card?.name
          ? `${card.name}${card.store ? ` (${card.store})` : ""}`
          : tt("wm_transferKindBankToCard", "통장 → 카드 대금")
      } else {
        if (!accountSubjectId || accountSubjectId === "__none__") {
          await appAlert(tt("wm_transferAccountSubjectRequired", "이체 계정과목을 선택해 주세요."))
          return
        }
        const subject = transferSubjects.find((s) => String(s.id) === accountSubjectId)
        const subjectLabel = subject ? getSubjectLabel(subject) : accountSubjectId
        code = `transfer_${accountSubjectId}`
        name = subjectLabel || tt("wm_transferKindBankGeneral", "일반 이체")
      }
    } else if (categoryMain === "tax") {
      code = code || `auto_${withdrawalCategory}`
      const autoName = getAutoPayeeName(withdrawalCategory)
      name = name || autoName
      if (!payeeName.trim() || name === autoName) {
        name = defaultTaxRemittancePayeeName(memo, name)
      }
    } else {
      code = code || `auto_${withdrawalCategory}`
      name = name || getAutoPayeeName(withdrawalCategory)
    }
    if (!amt || amt <= 0) {
      const msg =
        categoryMain === "purchase" && sumInboundLinkAmounts() <= 0
          ? tt(
              "expenseAccrualPurchaseAmountRequired",
              "Enter the total (incl. tax) or link amounts for inbound batches."
            )
          : tt("pettyAlertAmount", "Please enter amount.")
      await appAlert(msg)
      return
    }
    if (!storeName) {
      await appAlert(tt("expenseStoreSelect", "Please select a store."))
      return
    }
    if (categoryMain === "fixed_asset" && !assetName.trim() && !memo.trim()) {
      await appAlert(tt("wm_fixedAssetNameOrMemoRequired", "자산명 또는 적요를 입력해 주세요."))
      return
    }
    const feeResolved =
      categoryMain === "expense" ? resolveFeeSubmitAmounts(amt, activeFeeVatMode) : null
    let submitInvoiceReceived = invoiceReceived
    let submitDocumentType: ExpenseDocumentType | "" = documentType
    if (feeResolved) {
      amt = feeResolved.gross
      submitInvoiceReceived = feeResolved.invoiceReceived
      submitDocumentType = feeResolved.invoiceReceived ? "tax_invoice" : documentType
    }
    const vatV = feeResolved
      ? feeResolved.vat
      : categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset"
        ? Math.max(0, Number(String(accrualVatAmount).replace(/,/g, "")) || 0)
        : 0
    const whtV =
      categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset"
        ? accrualWhtTotal
        : 0
    if (
      (categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset") &&
      amt - whtV <= 0
    ) {
      await appAlert(tt("expenseAccrualNetPositiveRequired", "Net payable amount must be greater than 0. Check total and withholding tax."))
      return
    }
    let attachmentUrls: string[] | undefined
    let accrualInvoicePhotoUrl: string | undefined
    if (
      (categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset") &&
      expenseAttachmentFiles.length > 0
    ) {
      try {
        const processed = await processExpenseAttachmentFiles(expenseAttachmentFiles)
        attachmentUrls = processed.attachmentUrls
        accrualInvoicePhotoUrl = processed.invoicePhotoUrl
      } catch (e) {
        const msg =
          e instanceof Error && e.message === "FILE_TOO_LARGE"
            ? tt("expenseAccrualAttachTooLarge", "Attachment is too large. Please upload PDF files under 1.5MB.")
            : tt("expenseAccrualAttachFail", "Failed to process attachment.")
        await appAlert(msg)
        return
      }
    }

    setSaving(true)
    try {
      if (isEditAccrualMode && editAccrualIdParam) {
        const res = await updateExpenseAccrual({
          expenseAccrualId: Number(editAccrualIdParam),
          amount: amt,
          vatAmount: vatV,
          withholdingTaxAmount: whtV,
          withholdingTaxItems: accrualWhtNormalized,
          expenseDate: transDate,
          dueDate: transDate,
          memo: memo.trim() || undefined,
          payeeCode: code || undefined,
          payeeName: name || undefined,
          accountSubjectId:
            (categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset") &&
            accountSubjectId &&
            accountSubjectId !== "__none__"
              ? Number(accountSubjectId)
              : categoryMain === "transfer" && transferKind === "bank_general" && accountSubjectId
                ? Number(accountSubjectId)
                : null,
          storeName: storeName || undefined,
          withdrawalCategory,
          categoryMain,
          categorySub: (hasSub || hasTaxSub || hasLoanSub) ? categorySub : undefined,
          userRole: auth?.role,
          ...(payeeAccountHolder.trim()
            ? { payeeAccountHolder: payeeAccountHolder.trim() }
            : {}),
          ...(payeeBankName.trim() ? { payeeBankName: payeeBankName.trim() } : {}),
          ...(payeeBankAccountNo.trim()
            ? { payeeBankAccountNo: payeeBankAccountNo.trim() }
            : {}),
          ...(attachmentUrls && attachmentUrls.length > 0 ? { attachmentUrls } : {}),
          ...(categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset"
            ? {
                invoiceReceived: submitInvoiceReceived,
                documentType: submitDocumentType || null,
                invoiceNo: invoiceNo.trim() || undefined,
                ...(accrualInvoicePhotoUrl ? { invoicePhotoUrl: accrualInvoicePhotoUrl } : {}),
              }
            : {}),
        })
        if (!res.success) {
          await appAlert(translateApiMessage(res.message, t) || res.message || t("processFail"))
          return
        }
        if ((res as { queued?: boolean }).queued === true) {
          await appAlert(
            tt(
              "expenseAccrualQueuedOffline",
              "Saved to this device offline queue. It will appear in the payment plan tab after the network syncs."
            )
          )
          return
        }
        if ((res as { bankFieldsSkipped?: boolean }).bankFieldsSkipped && res.message) {
          await appAlert(translateApiMessage(res.message, t) || res.message)
        }
        if (!isAccrualAmountsLocked) {
          await openExpenseWhtCertificateIfNeeded({
            certificateNo: `EAW-${editAccrualIdParam}`,
            payeeName: name || code,
            ...(() => {
              const p = resolvePayeeForWht(code, name)
              return { payeeTaxId: p.taxId, payeeAddress: p.address }
            })(),
            grossInclVat: amt,
            vatAmount: vatV,
            whtAmount: whtV,
            whtRate: accrualWhtRate,
            paymentDate: transDate,
            memo: memo.trim() || undefined,
            storeName: storeName || undefined,
            whtItems: accrualWhtNormalized,
          })
        }
        setAmount("")
        setMemo("")
        setPayeeCode("")
        setPayeeName("")
        setExpenseAttachmentFiles([])
        setAccrualVatAmount("")
        setAccrualWhtItems([])
        setInvoiceReceived(false)
        setDocumentType("")
        setInvoiceNo("")
        setActiveFeeVatMode(null)
        hasAppliedParams.current = false
        if (!(res as { bankFieldsSkipped?: boolean }).bankFieldsSkipped) {
          await appAlert(
            returnTabParam === "expenseSearch"
              ? tt("msg_saved", "Saved.")
              : tt("wm_accrualUpdateSuccess", "Updated. Please check in the payment plan tab.")
          )
        }
        expenseSearchViewCache.clear()
        if (returnTabParam === "expenseSearch") {
          const q = new URLSearchParams({ tab: "expenseSearch" })
          if (startStrParam && /^\d{4}-\d{2}-\d{2}$/.test(startStrParam)) q.set("startStr", startStrParam)
          if (endStrParam && /^\d{4}-\d{2}-\d{2}$/.test(endStrParam)) q.set("endStr", endStrParam)
          q.set("searchRefresh", String(Date.now()))
          router.replace(`/admin/expense-management?${q.toString()}`, { scroll: false })
        } else {
          onAccrualSaved?.({ expenseDate: transDate })
        }
      } else {
        const res = await addExpenseAccrual({
          payeeCode: code || name,
          payeeName: name || code,
          withdrawalCategory,
          categoryMain,
          categorySub: (hasSub || hasTaxSub || hasLoanSub) ? categorySub : undefined,
          amount: amt,
          vatAmount: vatV,
          withholdingTaxAmount: whtV,
          withholdingTaxItems: accrualWhtNormalized,
          expenseDate: transDate,
          dueDate: transDate,
          memo: memo.trim() || undefined,
          accountSubjectId:
            (categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset") &&
            accountSubjectId
              ? Number(accountSubjectId)
              : categoryMain === "transfer" && transferKind === "bank_general" && accountSubjectId
                ? Number(accountSubjectId)
                : null,
          storeName: storeName || undefined,
          userName: auth?.user,
          userRole: auth?.role,
          ...(categoryMain === "fixed_asset"
            ? {
                assetName: assetName.trim() || undefined,
                assetCode: assetCode.trim() || undefined,
                usefulLifeMonths: Number(usefulLifeMonths) || 60,
                usefulLifeYears: Number(usefulLifeYears) || undefined,
                assetType,
                readyToUseDate: (readyToUseDate || transDate || "").slice(0, 10) || undefined,
              }
            : {}),
          ...(payeeAccountHolder.trim()
            ? { payeeAccountHolder: payeeAccountHolder.trim() }
            : {}),
          ...(payeeBankName.trim() ? { payeeBankName: payeeBankName.trim() } : {}),
          ...(payeeBankAccountNo.trim()
            ? { payeeBankAccountNo: payeeBankAccountNo.trim() }
            : {}),
          ...(attachmentUrls && attachmentUrls.length > 0 ? { attachmentUrls } : {}),
          ...(categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset"
            ? {
                invoiceReceived: submitInvoiceReceived,
                documentType: submitDocumentType || null,
                invoiceNo: invoiceNo.trim() || undefined,
                ...(accrualInvoicePhotoUrl ? { invoicePhotoUrl: accrualInvoicePhotoUrl } : {}),
              }
            : {}),
        })
        if (!res.success) {
          await appAlert(translateApiMessage(res.message, t) || res.message || t("processFail"))
          return
        }
        if ((res as { bankFieldsSkipped?: boolean }).bankFieldsSkipped && res.message) {
          await appAlert(translateApiMessage(res.message, t) || res.message)
        }
        const queued = (res as { queued?: boolean }).queued === true
        const newId = Math.floor(Number(res.id) || 0)
        if (!queued) {
          await openExpenseWhtCertificateIfNeeded({
            certificateNo: newId > 0 ? `EAW-${newId}` : `EAW-${Date.now()}`,
            payeeName: name || code,
            ...(() => {
              const p = resolvePayeeForWht(code, name)
              return { payeeTaxId: p.taxId, payeeAddress: p.address }
            })(),
            grossInclVat: amt,
            vatAmount: vatV,
            whtAmount: whtV,
            whtRate: accrualWhtRate,
            paymentDate: transDate,
            memo: memo.trim() || undefined,
            storeName: storeName || undefined,
            whtItems: accrualWhtNormalized,
          })
        }
        setAmount("")
        setMemo("")
        setPayeeCode("")
        setPayeeName("")
        setVendorCode("")
        setPayeeAccountHolder("")
        setPayeeBankName("")
        setPayeeBankAccountNo("")
        setExpenseAttachmentFiles([])
        setAccrualVatAmount("")
        setAccrualWhtItems([])
        setInvoiceReceived(false)
        setDocumentType("")
        setInvoiceNo("")
        setActiveFeeVatMode(null)
        if (queued) {
          await appAlert(
            tt(
              "expenseAccrualQueuedOffline",
              "Saved to this device offline queue. It will appear in the payment plan tab after the network syncs."
            )
          )
          return
        }
        onAccrualSaved?.({ expenseDate: transDate })
        const savedDocNo = String((res as { documentNo?: string }).documentNo || "").trim()
        await appAlert(
          savedDocNo
            ? tt("wm_accrualSuccessWithDoc", "Registered. Document no. {{docNo}} — search this number in the day books.").replace(
                /\{\{docNo\}\}/g,
                savedDocNo
              )
            : tt("wm_accrualSuccess", "Saved. Please check in the payment plan tab.")
        )
      }
    } catch (e) {
      await appAlert(
        translateApiMessage(e instanceof Error ? e.message : String(e), t) || t("processFail")
      )
    } finally {
      setSaving(false)
    }
  }

  const handleEditSubmit = async () => {
    if (!bankTransactionIdParam) return
    const amt = parseMoneyAmount(amount)
    if (!amt || amt <= 0) {
      await appAlert(tt("pettyAlertAmount", "Please enter amount."))
      return
    }
    if (!categoryMain) {
      await appAlert(tt("wm_selectCategory", "Please select a withdrawal category."))
      return
    }
    const resolvedAccountId = resolveAccountIdForSave()
    if (!resolvedAccountId) {
      await appAlert(tt("bankAccount", "Please select an account."))
      return
    }
    if (categoryMain === "purchase" && !vendorCode) {
      await appAlert(tt("inAlertSelectVendor", "Please select a vendor."))
      return
    }
    if (categoryMain === "loan" && !vendorCode.trim()) {
      await appAlert(tt("wm_loan_party_required", "관련당사자(상대)를 선택해 주세요."))
      return
    }
    if (categoryMain === "expense" && !accountSubjectId) {
      await appAlert(tt("wm_accountSubjectPlaceholder", "Please select an account subject."))
      return
    }
    if (categoryMain === "transfer" && transferKind === "bank_general" && !accountSubjectId) {
      await appAlert(tt("wm_transferAccountSubjectRequired", "이체 계정과목을 선택해 주세요."))
      return
    }
    if (categoryMain === "expense" || categoryMain === "fixed_asset") {
      const code = payeeCode.trim() || vendorCode.trim()
      const name = payeeName.trim() || code
      if (!code && !name) {
        await appAlert(tt("expensePayeeRequired", "Please select or enter a payee."))
        return
      }
    }

    let invoicePhotoUrl: string | undefined
    if (
      expenseAttachmentFiles.length > 0 &&
      (categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset")
    ) {
      try {
        const processed = await processExpenseAttachmentFiles(expenseAttachmentFiles)
        invoicePhotoUrl = processed.invoicePhotoUrl
      } catch {
        invoicePhotoUrl = undefined
      }
    }

    setSaving(true)
    try {
      if (categoryMain === "expense") {
        const code = payeeCode.trim() || vendorCode.trim()
        const name = payeeName.trim() || code
        const res = await registerExpenseFromBankTransaction({
          bankTransactionId: Number(bankTransactionIdParam),
          payeeCode: code || name,
          payeeName: name || code,
          accountSubjectId: accountSubjectId ? Number(accountSubjectId) : null,
          memo: memo.trim() || undefined,
          storeName: storeName || undefined,
          userName: auth?.user,
          userRole: auth?.role,
          updateExisting: true,
        })
        if (!res.success) {
          await appAlert(translateApiMessage(res.message, t) || res.message || t("processFail"))
          return
        }
        await appAlert(res.message || tt("saved", "Saved."))
        if (returnTabParam === "expenseSearch") {
          expenseSearchViewCache.clear()
          const q = new URLSearchParams({ tab: "expenseSearch" })
          if (startStrParam && /^\d{4}-\d{2}-\d{2}$/.test(startStrParam)) q.set("startStr", startStrParam)
          if (endStrParam && /^\d{4}-\d{2}-\d{2}$/.test(endStrParam)) q.set("endStr", endStrParam)
          q.set("searchRefresh", String(Date.now()))
          router.replace(`/admin/expense-management?${q.toString()}`, { scroll: false })
        }
        return
      }

      const res = await updateExpenseRegisterItem({
        bankTransactionId: Number(bankTransactionIdParam),
        accountId: resolvedAccountId,
        amount: amt,
        transDate,
        memo: memo.trim() || undefined,
        storeName: storeName || undefined,
        categoryMain,
        categorySub: (hasSub || hasTaxSub || hasLoanSub) ? categorySub : undefined,
        vendorCode: categoryMain === "purchase" ? vendorCode || undefined : undefined,
        accountSubjectId:
          categoryMain === "transfer" && transferKind === "bank_general" && accountSubjectId
            ? Number(accountSubjectId)
            : undefined,
        invoiceReceived:
          categoryMain === "purchase" || categoryMain === "fixed_asset" ? invoiceReceived : undefined,
        documentType:
          categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset"
            ? documentType || null
            : undefined,
        invoiceNo:
          categoryMain === "purchase" || categoryMain === "fixed_asset"
            ? invoiceNo.trim() || undefined
            : undefined,
        invoicePhotoUrl,
        userRole: auth?.role,
      })
      if (!res.success) {
        await appAlert(translateApiMessage(res.message, t) || res.message || t("processFail"))
        return
      }
      await appAlert(tt("saved", "Saved."))
      if (returnTabParam === "expenseSearch") {
        expenseSearchViewCache.clear()
        const q = new URLSearchParams({ tab: "expenseSearch" })
        if (startStrParam && /^\d{4}-\d{2}-\d{2}$/.test(startStrParam)) q.set("startStr", startStrParam)
        if (endStrParam && /^\d{4}-\d{2}-\d{2}$/.test(endStrParam)) q.set("endStr", endStrParam)
        q.set("searchRefresh", String(Date.now()))
        router.replace(`/admin/expense-management?${q.toString()}`, { scroll: false })
      }
    } catch (e) {
      await appAlert(
        translateApiMessage(e instanceof Error ? e.message : String(e), t) || t("processFail")
      )
    } finally {
      setSaving(false)
    }
  }

  const handleSubmit = async () => {
    if (isEditMode) {
      await handleEditSubmit()
      return
    }
    if (isEditAccrualMode) {
      await handleRegisterAccrual()
      return
    }
    if (isBankLinkMode) {
      await handleBankLinkSubmit()
      return
    }
    if (categoryMain === "transfer" && transferKind === "bank_to_card") {
      await openCardBillPicker()
      return
    }
    if (isLaterPayment) {
      await handleRegisterAccrual()
      return
    }
    if (categoryMain === "purchase") {
      await appAlert(tt("purchasePaymentViaExpenseOnly", PURCHASE_PAYMENT_VIA_EXPENSE_ONLY_MESSAGE))
      return
    }
    const amt = parseMoneyAmount(amount)
    if (!amt || amt <= 0) {
      await appAlert(tt("pettyAlertAmount", "Please enter amount."))
      return
    }
    if (!categoryMain) {
      await appAlert(tt("wm_selectCategory", "Please select a withdrawal category."))
      return
    }
    if (!accountId) {
      await appAlert(tt("bankAccount", "Please select an account."))
      return
    }
    if (!storeName) {
      await appAlert(tt("expenseStoreSelect", "Please select a store."))
      return
    }
    if (categoryMain === "expense" || categoryMain === "fixed_asset") {
      const code = payeeCode.trim()
      const name = payeeName.trim()
      if (!code && !name) {
        await appAlert(tt("expensePayeeRequired", "Please select or enter a payee."))
        return
      }
    }
    if (categoryMain === "transfer" && transferKind === "bank_general") {
      const hasExternal =
        transferBankAccountNo.trim().length > 0 && transferBankRecipientName.trim().length > 0
      const hasPartialExternal =
        transferBankAccountNo.trim().length > 0 || transferBankRecipientName.trim().length > 0
      if (hasPartialExternal && !hasExternal) {
        await appAlert(tt("wm_transferBankRequired", "계좌번호와 받는 사람을 입력해 주세요."))
        return
      }
      if (!hasExternal && !accountSubjectId) {
        await appAlert(tt("wm_transferAccountSubjectRequired", "이체 계정과목을 선택해 주세요."))
        return
      }
    }
    if (categoryMain === "transfer" && transferKind === "bank_to_petty" && !transferToPettyStore.trim()) {
      await appAlert(tt("wm_transferToPetty", "패티캐시 매장") + tt("msg_enter_required_suffix", " is required."))
      return
    }
    if (categoryMain === "fixed_asset" && !assetName.trim() && !memo.trim()) {
      await appAlert(
        tt("wm_fixedAssetNameOrMemoRequired", "자산명 또는 적요를 입력해 주세요.")
      )
      return
    }

    let invoicePhotoUrl: string | undefined
    let attachmentUrls: string[] | undefined
    if (
      expenseAttachmentFiles.length > 0 &&
      (categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset")
    ) {
      try {
        const processed = await processExpenseAttachmentFiles(expenseAttachmentFiles)
        attachmentUrls = processed.attachmentUrls
        invoicePhotoUrl = processed.invoicePhotoUrl
      } catch (e) {
        const msg =
          e instanceof Error && e.message === "FILE_TOO_LARGE"
            ? tt("expenseAccrualAttachTooLarge", "Attachment is too large. Please upload PDF files under 1.5MB.")
            : tt("expenseAccrualAttachFail", "Failed to process attachment.")
        await appAlert(msg)
        return
      }
    }

    const feeResolved =
      categoryMain === "expense" ? resolveFeeSubmitAmounts(amt, activeFeeVatMode) : null
    const submitAmt = feeResolved?.gross ?? amt
    const submitVat = feeResolved
      ? feeResolved.vat
      : categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset"
        ? Math.max(0, Number(String(accrualVatAmount).replace(/,/g, "")) || 0)
        : 0
    const submitWht =
      categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset"
        ? accrualWhtTotal
        : 0
    if (
      (categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset") &&
      submitAmt - submitWht <= 0
    ) {
      await appAlert(tt("expenseAccrualNetPositiveRequired", "Net payable amount must be greater than 0. Check total and withholding tax."))
      return
    }
    const submitInvoiceReceived = feeResolved ? feeResolved.invoiceReceived : invoiceReceived
    const submitDocumentType: ExpenseDocumentType | "" = feeResolved?.invoiceReceived
      ? "tax_invoice"
      : documentType

    setSaving(true)
    try {
      const memoText = memo.trim() || (showAdvanceInstallments && advanceInstallments
        ? `Advance ${advanceInstallmentCurrent || "1"}/${advanceInstallments} installments`
        : undefined)

      const res = await executeWithdrawal({
        paymentMethod: effectivePaymentMethod,
        amount: submitAmt,
        transDate,
        memo: memoText || undefined,
        storeName: storeName || undefined,
        categoryMain,
        categorySub: (hasSub || hasTaxSub || hasLoanSub) ? categorySub : undefined,
        vendorCode:
          categoryMain === "purchase"
            ? vendorCode || undefined
            : categoryMain === "loan"
              ? vendorCode.trim() || undefined
            : (categoryMain === "expense" || categoryMain === "fixed_asset") && payeeCode.trim()
              ? payeeCode.trim()
              : undefined,
        accountSubjectId:
          (categoryMain === "expense" || categoryMain === "fixed_asset") && accountSubjectId
            ? Number(accountSubjectId)
            : categoryMain === "transfer" &&
                transferKind === "bank_general" &&
                accountSubjectId &&
                !(transferBankAccountNo.trim() && transferBankRecipientName.trim())
              ? Number(accountSubjectId)
              : undefined,
        accountSubjectCode:
          categoryMain === "expense"
            ? subjects.find((s) => String(s.id) === accountSubjectId)?.code
            : categoryMain === "fixed_asset"
              ? assetSubjectOptions.find((s) => String(s.id) === accountSubjectId)?.code
            : categoryMain === "transfer" &&
                transferKind === "bank_general" &&
                !(transferBankAccountNo.trim() && transferBankRecipientName.trim())
              ? transferSubjects.find((s) => String(s.id) === accountSubjectId)?.code
              : undefined,
        accountSubjectName:
          categoryMain === "expense"
            ? (() => {
                const subject = subjects.find((s) => String(s.id) === accountSubjectId)
                return subject ? getSubjectLabel(subject) : undefined
              })()
            : categoryMain === "fixed_asset"
              ? (() => {
                  const subject = assetSubjectOptions.find((s) => String(s.id) === accountSubjectId)
                  return subject ? getSubjectLabel(subject) : undefined
                })()
            : categoryMain === "transfer" &&
                transferKind === "bank_general" &&
                !(transferBankAccountNo.trim() && transferBankRecipientName.trim())
              ? (() => {
                  const subject = transferSubjects.find((s) => String(s.id) === accountSubjectId)
                  return subject ? getSubjectLabel(subject) : undefined
                })()
              : undefined,
        accountId:
          (categoryMain === "transfer" || showBankAccountOutsideTransfer) && accountId
            ? Number(accountId)
            : undefined,
        transferBankAccountNo:
          categoryMain === "transfer" &&
          transferKind === "bank_general" &&
          transferBankAccountNo.trim()
            ? transferBankAccountNo.trim()
            : undefined,
        transferBankRecipientName:
          categoryMain === "transfer" &&
          transferKind === "bank_general" &&
          transferBankRecipientName.trim()
            ? transferBankRecipientName.trim()
            : undefined,
        transferToPettyStore:
          categoryMain === "transfer" && transferKind === "bank_to_petty" && transferToPettyStore.trim()
            ? transferToPettyStore.trim()
            : undefined,
        assetName: categoryMain === "fixed_asset" ? assetName || undefined : undefined,
        assetCode: categoryMain === "fixed_asset" ? assetCode || undefined : undefined,
        usefulLifeMonths: categoryMain === "fixed_asset" ? Number(usefulLifeMonths) || 60 : undefined,
        invoiceReceived:
          categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset"
            ? submitInvoiceReceived
            : undefined,
        documentType:
          categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset"
            ? submitDocumentType || null
            : undefined,
        invoiceNo:
          categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset"
            ? invoiceNo.trim() || undefined
            : undefined,
        invoicePhotoUrl,
        vatAmount:
          categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset"
            ? submitVat > 0
              ? submitVat
              : undefined
            : undefined,
        withholdingTaxAmount:
          categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset"
            ? submitWht > 0
              ? submitWht
              : undefined
            : undefined,
        withholdingTaxRate:
          (categoryMain === "purchase" ||
            categoryMain === "expense" ||
            categoryMain === "fixed_asset") &&
          accrualWhtRate != null &&
          accrualWhtRate > 0
            ? accrualWhtRate
            : undefined,
        withholdingTaxItems:
          (categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset") &&
          accrualWhtNormalized.length > 0
            ? accrualWhtNormalized
            : undefined,
        ...(attachmentUrls && attachmentUrls.length > 0 ? { attachmentUrls } : {}),
        userName: auth?.user,
        userRole: auth?.role,
        userStore: auth?.store,
      })
      if (!res.success) {
        await appAlert(translateApiMessage(res.message, t) || res.message || t("processFail"))
        return
      }
      const newBankTxId = res.bankTransactionId ?? undefined
      if (
        (categoryMain === "purchase" ||
          categoryMain === "expense" ||
          categoryMain === "fixed_asset") &&
        submitWht > 0
      ) {
        const payeeLabel =
          categoryMain === "purchase"
            ? resolvePurchaseVendorPayee(vendorCode).name || vendorCode
            : categoryMain === "fixed_asset"
              ? payeeName.trim() || payeeCode.trim() || assetName.trim() || "—"
              : payeeName.trim() || payeeCode.trim() || "—"
        const payeeCodeForWht =
          categoryMain === "purchase"
            ? vendorCode
            : payeeCode.trim() || vendorCode.trim()
        const payeeWht = resolvePayeeForWht(payeeCodeForWht, payeeLabel)
        await openExpenseWhtCertificateIfNeeded({
          certificateNo: newBankTxId ? `BTW-${newBankTxId}` : `BTW-${Date.now()}`,
          payeeName: payeeLabel,
          payeeTaxId: payeeWht.taxId,
          payeeAddress: payeeWht.address,
          grossInclVat: submitAmt,
          vatAmount: submitVat,
          whtAmount: submitWht,
          whtRate: accrualWhtRate,
          paymentDate: transDate,
          memo: memoText || undefined,
          storeName: storeName || undefined,
          whtItems: accrualWhtNormalized,
        })
      }
      if (categoryMain === "purchase" && newBankTxId && effectivePaymentMethod === "bank") {
        const links = Object.entries(inboundLinkAmounts)
          .map(([batchId, raw]) => ({ batchId, amount: Number(String(raw).replace(/,/g, "")) }))
          .filter((x) => Number.isFinite(x.amount) && x.amount > 0)
          .map((x) => ({ inboundBatchId: parseInt(x.batchId, 10), amount: x.amount }))
        if (links.length > 0) {
          try {
            const linkRes = await saveBankTransactionInboundLinks({ bankTransactionId: newBankTxId, links })
            if (linkRes?.success) {
              setInboundLinkAmounts({})
            }
          } catch (e) {
            console.error("saveBankTransactionInboundLinks:", e)
          }
        }
      }
      setAmount("")
      setMemo("")
      setExpenseAttachmentFiles([])
      setInboundLinkAmounts({})
      setAccrualVatAmount("")
      setAccrualWhtItems([])
      setActiveFeeVatMode(null)
      setInvoiceReceived(false)
      setDocumentType("")
      setInvoiceNo("")
      if (categoryMain === "fixed_asset") {
        setAssetName("")
        setAssetCode("")
        setPayeeCode("")
        setPayeeName("")
        setPayeeManual(false)
        setPayeeAccountHolder("")
        setPayeeBankName("")
        setPayeeBankAccountNo("")
      }
      const savedDocNo = String((res as { documentNo?: string }).documentNo || "").trim()
      if (res.fixedAssetId) {
        await appAlert(
          savedDocNo
            ? `${tt("wm_successWithAsset", "Saved. Check auto-linking in the depreciation menu.")} (${tt("expenseDocumentNo", "Doc No.")} ${savedDocNo})`
            : tt("wm_successWithAsset", "Saved. Check auto-linking in the depreciation menu.")
        )
      } else if (savedDocNo) {
        await appAlert(
          tt("wm_accrualSuccessWithDoc", "Registered. Document no. {{docNo}} — search this number in the day books.").replace(
            /\{\{docNo\}\}/g,
            savedDocNo
          )
        )
      } else {
        await appAlert(tt("success", "Saved."))
      }
    } finally {
      setSaving(false)
    }
  }

  const handleMarkBankForCardBill = React.useCallback(
    async (bankTransactionId: number) => {
      const res = await markBankTransactionForCardBill({
        bankTransactionId,
        userName: auth?.user,
        userRole: auth?.role,
      })
      if (!res.success) {
        await appAlert(translateApiMessage(res.message, t) || res.message || t("processFail"))
        return false
      }
      return true
    },
    [auth?.role, auth?.user, t]
  )

  const completeCardBillFromBankTx = React.useCallback(
    async (bankTransactionId: number) => {
      const cardId = Number(transferToCardAccountId || 0)
      if (!(cardId > 0)) {
        await appAlert(tt("wm_transferCardRequired", "이미 나간 대금을 연결할 카드를 선택하세요."))
        return false
      }
      const marked = await handleMarkBankForCardBill(bankTransactionId)
      if (!marked) return false
      const res = await registerCardExpenseFromBankTransaction({
        bankTransactionId,
        cardAccountId: cardId,
        memo: memo.trim() || undefined,
        userName: auth?.user,
        userRole: auth?.role,
      })
      if (!res.success) {
        await appAlert(translateApiMessage(res.message, t) || res.message || t("processFail"))
        return false
      }
      writeLastCardAccountId(String(cardId))
      const q = new URLSearchParams({ tab: "card" })
      if (res.id) q.set("allocateId", String(res.id))
      router.push(`/admin/expense-management?${q.toString()}`)
      return true
    },
    [auth?.role, auth?.user, handleMarkBankForCardBill, memo, router, t, transferToCardAccountId, tt]
  )

  const cardBillPickRange = React.useCallback(() => {
    const startParam = startStrParam && /^\d{4}-\d{2}-\d{2}$/.test(startStrParam) ? startStrParam : ""
    const endParam = endStrParam && /^\d{4}-\d{2}-\d{2}$/.test(endStrParam) ? endStrParam : ""
    if (startParam && endParam) return { startStr: startParam, endStr: endParam }
    const d = /^\d{4}-\d{2}-\d{2}$/.test(transDate) ? transDate : todayStrBkk()
    const ym = d.slice(0, 7)
    const [yRaw, mRaw] = ym.split("-")
    let y = Number(yRaw)
    let m = Number(mRaw)
    m -= 1
    if (m < 1) {
      m = 12
      y -= 1
    }
    const prev = getBangkokMonthRange(`${y}-${String(m).padStart(2, "0")}`)
    m = Number(mRaw) + 1
    y = Number(yRaw)
    if (m > 12) {
      m = 1
      y += 1
    }
    const next = getBangkokMonthRange(`${y}-${String(m).padStart(2, "0")}`)
    return { startStr: prev.startStr, endStr: next.endStr }
  }, [endStrParam, startStrParam, transDate])

  const openCardBillPicker = React.useCallback(async () => {
    if (!transferToCardAccountId) {
      await appAlert(tt("wm_transferCardRequired", "이미 나간 대금을 연결할 카드를 선택하세요."))
      return
    }
    if (transferCardAccountsForStore.length === 0) {
      await appAlert(tt("cardManagementNoCardsHint", "연결할 카드가 없습니다. 위에서 카드를 먼저 등록하세요."))
      return
    }
    const accountIdNum = Number(accountId || 0)
    if (!accountIdNum) {
      await appAlert(tt("expenseRegisterCardBillNeedAccount", "통장 계좌를 먼저 선택해 주세요."))
      return
    }
    const range = cardBillPickRange()
    setCardBillPickQuery("")
    setCardBillPickRangeText(`${range.startStr} ~ ${range.endStr}`)
    setCardBillPickOpen(true)
    setCardBillPickLoading(true)
    try {
      const res = await getBankWithdrawalsForCardBillQueueMark({
        accountId: accountIdNum,
        startStr: range.startStr,
        endStr: range.endStr,
      })
      const entered = parseMoneyAmount(amount)
      const rows = [...(res.list || [])].sort((a, b) => {
        if (a.likelyCardBill !== b.likelyCardBill) return a.likelyCardBill ? -1 : 1
        if (entered > 0) {
          const da = Math.abs(a.amount - entered)
          const db = Math.abs(b.amount - entered)
          if (da !== db) return da - db
        }
        return String(b.transDate).localeCompare(String(a.transDate))
      })
      setCardBillPickRows(rows)
    } catch {
      setCardBillPickRows([])
    } finally {
      setCardBillPickLoading(false)
    }
  }, [accountId, amount, cardBillPickRange, transferCardAccountsForStore.length, transferToCardAccountId, tt])

  const handlePickCardBillWithdrawal = React.useCallback(
    async (row: UnlinkedBankWithdrawalForCard) => {
      if (!row.id) return
      setCardBillPickSavingId(row.id)
      try {
        const ok = await completeCardBillFromBankTx(row.id)
        if (ok) setCardBillPickOpen(false)
      } finally {
        setCardBillPickSavingId(null)
      }
    },
    [completeCardBillFromBankTx]
  )

  const handleMarkBankForPetty = React.useCallback(
    async (bankTransactionId: number) => {
      const res = await markBankTransactionForPettyCash({
        bankTransactionId,
        userName: auth?.user,
        userRole: auth?.role,
      })
      if (!res.success) {
        await appAlert(translateApiMessage(res.message, t) || res.message || t("processFail"))
        return false
      }
      await appAlert(
        translateApiMessage(res.message, t) ||
          tt("expenseRegisterPettyQueued", "패티캐시 연동 대기열에 등록되었습니다. 패티 캐쉬 탭에서 연동하세요.")
      )
      return true
    },
    [auth?.role, auth?.user, t, tt]
  )

  const showAdvanceInstallments = categorySub === "advance" && (categoryMain === "purchase" || categoryMain === "expense")
  const deliveryFeeAccountSubjectId = React.useMemo(() => {
    const byCode = subjects.find((s) => String(s.code || "").trim() === "5528")
    if (byCode?.id != null) return String(byCode.id)
    const picked = subjects.find((s) => {
      const txt = `${String(s.code || "")} ${String(s.name || "")} ${String(s.nameEn || "")}`.toLowerCase()
      return (
        txt.includes("delivery fee") ||
        txt.includes("delivery platform") ||
        txt.includes("배달앱수수료") ||
        txt.includes("배달") ||
        txt.includes("platform fee")
      )
    })
    return picked?.id != null ? String(picked.id) : ""
  }, [subjects])

  const applyDeliveryFeePreset = React.useCallback((preset: (typeof DELIVERY_APP_FEE_PRESETS)[number]) => {
    setCategoryMain("expense")
    setCategorySub("normal")
    setPayeeManual(true)
    setPayeeCode(preset.code)
    setPayeeName(preset.name)
    setMemo((prev) => {
      const cur = String(prev || "").trim()
      return cur ? cur : preset.memo
    })
    if (deliveryFeeAccountSubjectId) {
      setAccountSubjectId(deliveryFeeAccountSubjectId)
    }
    setActiveFeeVatMode(deliveryFeeVatMode)
    setDeliveryFeeDialogOpen(false)
  }, [deliveryFeeAccountSubjectId, deliveryFeeVatMode])
  const costRawMaterialSubjectId = React.useMemo(() => {
    const byCode = expenseSubjectOptions.find((s) => String(s.code || "").trim() === "5111")
    return byCode?.id != null ? String(byCode.id) : ""
  }, [expenseSubjectOptions])

  const switchPurchaseToCostExpense = React.useCallback(() => {
    const vc = vendorCode.trim()
    const v = vendors.find((x) => x.code === vc)
    setCategoryMain("expense")
    setCategorySub("normal")
    if (v) {
      setPayeeManual(false)
      setPayeeCode(v.code)
      setPayeeName(v.name)
    }
    setAccountSubjectId(costRawMaterialSubjectId)
  }, [vendorCode, vendors, costRawMaterialSubjectId])

  const cardFeeAccountSubjectId = React.useMemo(() => {
    const byCode = subjects.find((s) => String(s.code || "").trim() === "5529")
    if (byCode?.id != null) return String(byCode.id)
    const picked = subjects.find((s) => {
      const txt = `${String(s.code || "")} ${String(s.name || "")} ${String(s.nameEn || "")}`.toLowerCase()
      return (
        txt.includes("card fee") ||
        txt.includes("카드수수료") ||
        txt.includes("카드 수수료") ||
        txt.includes("credit card fee") ||
        txt.includes("merchant fee")
      )
    })
    return picked?.id != null ? String(picked.id) : ""
  }, [subjects])

  const applyCardFeePreset = React.useCallback((preset: (typeof CARD_FEE_PRESETS)[number]) => {
    setCategoryMain("expense")
    setCategorySub("normal")
    setPayeeManual(true)
    setPayeeCode(preset.code)
    setPayeeName(preset.name)
    setMemo((prev) => {
      const cur = String(prev || "").trim()
      return cur ? cur : preset.memo
    })
    if (cardFeeAccountSubjectId) {
      setAccountSubjectId(cardFeeAccountSubjectId)
    }
    setActiveFeeVatMode(cardFeeVatMode)
    setCardFeeDialogOpen(false)
  }, [cardFeeAccountSubjectId, cardFeeVatMode])
  const handleMoneyInputChange = React.useCallback((raw: string, setter: (value: string) => void) => {
    setter(normalizeMoneyInputString(raw))
  }, [])

  const handleDeliveryFeeAmountChange = React.useCallback((presetId: string, raw: string) => {
    setDeliveryFeeAmounts((prev) => ({ ...prev, [presetId]: normalizeMoneyInputString(raw) }))
  }, [])

  const handleCardFeeAmountChange = React.useCallback((presetId: string, raw: string) => {
    setCardFeeAmounts((prev) => ({ ...prev, [presetId]: normalizeMoneyInputString(raw) }))
  }, [])

  const feeVatModeLabel = React.useCallback(
    (mode: ExpenseFeeVatMode) => {
      if (mode === "separate") return tt("expenseFeeVatSeparate", "VAT separate")
      return tt("expenseFeeVatIncluded", "VAT included")
    },
    [tt]
  )

  const feeAmountFieldLabel = React.useCallback(
    (mode: ExpenseFeeVatMode) => {
      if (mode === "separate") return tt("expenseFeeAmountSeparate", "Net (excl. VAT)")
      return tt("expenseFeeAmountIncluded", "Amount (incl. VAT)")
    },
    [tt]
  )

  const feeVatModeHint = React.useCallback(
    (mode: ExpenseFeeVatMode) => {
      if (mode === "separate") {
        return tt(
          "expenseFeeVatSeparateHint",
          "Enter the net amount before VAT. Withdrawal adds 7% VAT on top."
        )
      }
      return tt(
        "expenseFeeVatIncludedHint",
        "Enter the invoice total including 7% VAT. Withdrawal uses this gross amount."
      )
    },
    [tt]
  )

  const renderFeeVatModePicker = React.useCallback(
    (mode: ExpenseFeeVatMode, onChange: (next: ExpenseFeeVatMode) => void) => (
      <div className="space-y-2">
        <Label className="text-xs text-muted-foreground">{tt("expenseFeeVatModeLabel", "VAT basis")}</Label>
        <div className="flex flex-wrap gap-2">
          {(["included", "separate"] as const).map((opt) => (
            <Button
              key={opt}
              type="button"
              size="sm"
              variant={mode === opt ? "default" : "outline"}
              className="h-8"
              onClick={() => onChange(opt)}
            >
              {feeVatModeLabel(opt)}
            </Button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{feeVatModeHint(mode)}</p>
      </div>
    ),
    [feeVatModeHint, feeVatModeLabel, tt]
  )

  const resolveFeeSubmitAmounts = React.useCallback(
    (rawAmount: number, feeMode: ExpenseFeeVatMode | null) => {
      if (!feeMode || !Number.isFinite(rawAmount) || rawAmount <= 0) {
        return null
      }
      return resolveExpenseFeeAmounts(rawAmount, feeMode)
    },
    []
  )

  const feeAmountPreview = React.useMemo(() => {
    if (!activeFeeVatMode || categoryMain !== "expense") return null
    const raw = parseMoneyAmount(amount)
    if (!Number.isFinite(raw) || raw <= 0) return null
    return resolveExpenseFeeAmounts(raw, activeFeeVatMode)
  }, [activeFeeVatMode, amount, categoryMain])

  React.useEffect(() => {
    if (!activeFeeVatMode || categoryMain !== "expense") return
    const raw = parseMoneyAmount(amount)
    if (!Number.isFinite(raw) || raw <= 0) {
      setAccrualVatAmount("")
      applyDocumentType("")
      return
    }
    const resolved = resolveExpenseFeeAmounts(raw, activeFeeVatMode)
    setAccrualVatAmount(resolved.vat > 0 ? String(resolved.vat) : "")
    applyDocumentType(resolved.invoiceReceived ? "tax_invoice" : "")
  }, [activeFeeVatMode, amount, categoryMain, applyDocumentType])

  const handleRegisterDeliveryFeeBatch = React.useCallback(async () => {
    const batchDate = resolveMonthEndDate(deliveryFeeMonth)
    if (!batchDate) {
      await appAlert(tt("deliveryFeeBatchMonthRequired", "월(YYYY-MM)을 확인해 주세요."))
      return
    }
    if (!accountId) {
      await appAlert(tt("bankAccount", "Please select an account."))
      return
    }
    if (!storeName) {
      await appAlert(tt("expenseStoreSelect", "Please select a store."))
      return
    }
    const subjectId = Number(accountSubjectId || deliveryFeeAccountSubjectId || 0)
    if (!subjectId) {
      await appAlert(tt("wm_accountSubjectPlaceholder", "Please select an account subject."))
      return
    }
    const rows = DELIVERY_APP_FEE_PRESETS
      .map((preset) => {
        const amount = Number(String(deliveryFeeAmounts[preset.id] || "").replace(/,/g, ""))
        return { preset, amount: Number.isFinite(amount) ? amount : 0 }
      })
      .filter((row) => row.amount > 0)

    if (rows.length === 0) {
      await appAlert(tt("deliveryFeeBatchAmountRequired", "4개 앱 중 1개 이상 금액을 입력해 주세요."))
      return
    }

    setDeliveryFeeSaving(true)
    try {
      for (const row of rows) {
        const resolved = resolveExpenseFeeAmounts(row.amount, deliveryFeeVatMode)
        if (resolved.gross <= 0) continue
        const res = await executeWithdrawal({
          paymentMethod: "bank",
          amount: resolved.gross,
          transDate: batchDate,
          memo: `Delivery App fee ${deliveryFeeMonth} - ${row.preset.name}`,
          storeName: storeName || undefined,
          categoryMain: "expense",
          categorySub: "normal",
          vendorCode: row.preset.code,
          accountSubjectId: subjectId,
          accountId: Number(accountId),
          invoiceReceived: resolved.invoiceReceived,
          documentType: resolved.invoiceReceived ? "tax_invoice" : null,
          vatAmount: resolved.vat > 0 ? resolved.vat : undefined,
          userName: auth?.user,
          userRole: auth?.role,
          userStore: auth?.store,
        })
        if (!res.success) {
          const fail = translateApiMessage(res.message, t) || res.message || t("processFail")
          await appAlert(`${row.preset.name}: ${fail}`)
          return
        }
      }
      setDeliveryFeeAmounts(Object.fromEntries(DELIVERY_APP_FEE_PRESETS.map((preset) => [preset.id, ""])))
      setDeliveryFeeDialogOpen(false)
      const monthRange = getBangkokMonthRange(deliveryFeeMonth)
      onBatchWithdrawalSaved?.({ startStr: monthRange.startStr, endStr: monthRange.endStr })
      await appAlert(
        tt("deliveryFeeBatchDone", "월별 배달앱 수수료가 등록되었습니다.")
          + ` (${deliveryFeeMonth}, ${rows.length}${tt("receivPayCount", "건")})`
      )
    } finally {
      setDeliveryFeeSaving(false)
    }
  }, [
    accountId,
    accountSubjectId,
    auth?.role,
    auth?.store,
    auth?.user,
    deliveryFeeAccountSubjectId,
    deliveryFeeAmounts,
    deliveryFeeMonth,
    deliveryFeeVatMode,
    onBatchWithdrawalSaved,
    storeName,
    t,
    tt,
  ])

  const handleRegisterCardFeeBatch = React.useCallback(async () => {
    const batchDate = resolveMonthEndDate(cardFeeMonth)
    if (!batchDate) {
      await appAlert(tt("cardFeeBatchMonthRequired", "월(YYYY-MM)을 확인해 주세요."))
      return
    }
    if (!accountId) {
      await appAlert(tt("bankAccount", "Please select an account."))
      return
    }
    if (!storeName) {
      await appAlert(tt("expenseStoreSelect", "Please select a store."))
      return
    }
    const subjectId = Number(accountSubjectId || cardFeeAccountSubjectId || 0)
    if (!subjectId) {
      await appAlert(tt("wm_accountSubjectPlaceholder", "Please select an account subject."))
      return
    }
    const rows = CARD_FEE_PRESETS
      .map((preset) => {
        const amount = Number(String(cardFeeAmounts[preset.id] || "").replace(/,/g, ""))
        return { preset, amount: Number.isFinite(amount) ? amount : 0 }
      })
      .filter((row) => row.amount > 0)

    if (rows.length === 0) {
      await appAlert(tt("cardFeeBatchAmountRequired", "카드 수수료 금액을 1개 이상 입력해 주세요."))
      return
    }

    setCardFeeSaving(true)
    try {
      for (const row of rows) {
        const resolved = resolveExpenseFeeAmounts(row.amount, cardFeeVatMode)
        if (resolved.gross <= 0) continue
        const res = await executeWithdrawal({
          paymentMethod: "bank",
          amount: resolved.gross,
          transDate: batchDate,
          memo: `Card fee ${cardFeeMonth} - ${row.preset.name}`,
          storeName: storeName || undefined,
          categoryMain: "expense",
          categorySub: "normal",
          vendorCode: row.preset.code,
          accountSubjectId: subjectId,
          accountId: Number(accountId),
          invoiceReceived: resolved.invoiceReceived,
          documentType: resolved.invoiceReceived ? "tax_invoice" : null,
          vatAmount: resolved.vat > 0 ? resolved.vat : undefined,
          userName: auth?.user,
          userRole: auth?.role,
          userStore: auth?.store,
        })
        if (!res.success) {
          const fail = translateApiMessage(res.message, t) || res.message || t("processFail")
          await appAlert(`${row.preset.name}: ${fail}`)
          return
        }
      }
      setCardFeeAmounts(Object.fromEntries(CARD_FEE_PRESETS.map((preset) => [preset.id, ""])))
      setCardFeeDialogOpen(false)
      const monthRange = getBangkokMonthRange(cardFeeMonth)
      onBatchWithdrawalSaved?.({ startStr: monthRange.startStr, endStr: monthRange.endStr })
      await appAlert(
        tt("cardFeeBatchDone", "월별 카드 수수료가 등록되었습니다.")
          + ` (${cardFeeMonth}, ${rows.length}${tt("receivPayCount", "건")})`
      )
    } finally {
      setCardFeeSaving(false)
    }
  }, [
    accountId,
    accountSubjectId,
    auth?.role,
    auth?.store,
    auth?.user,
    cardFeeAccountSubjectId,
    cardFeeAmounts,
    cardFeeMonth,
    cardFeeVatMode,
    onBatchWithdrawalSaved,
    storeName,
    t,
    tt,
  ])

  React.useEffect(() => {
    if (showAdvanceInstallments && advanceInstallments && advanceInstallmentCurrent) {
      const n = advanceInstallmentCurrent || "1"
      const m = advanceInstallments || "1"
      const text = `Advance ${n}/${m} installments`
      setMemo((prev) => {
        if (!prev.trim()) return text
        const hasInstallmentPattern = /\d+\/\d+/.test(prev)
        if (hasInstallmentPattern && prev.length < 30) return text
        return prev
      })
    }
  }, [showAdvanceInstallments, advanceInstallments, advanceInstallmentCurrent])

  const handleBankLinkSubmit = async () => {
    if (!bankTransactionIdParam) return
    const bankTxId = Number(bankTransactionIdParam)
    if (!bankTxId) return

    const redirectAfterBankLinkSuccess = () => {
      const q = new URLSearchParams()
      q.set("tab", returnTabParam || "query")
      if (accountId) q.set("accountId", accountId)
      const start = (startStrParam && /^\d{4}-\d{2}-\d{2}$/.test(startStrParam)) ? startStrParam : (transDate || todayStrBkk())
      const end = (endStrParam && /^\d{4}-\d{2}-\d{2}$/.test(endStrParam)) ? endStrParam : (transDate || todayStrBkk())
      q.set("startStr", start)
      q.set("endStr", end)
      if (returnOpenRegisterTxIdParam && Number(returnOpenRegisterTxIdParam) > 0) {
        q.set("openRegisterTxId", returnOpenRegisterTxIdParam)
      }
      router.push(`/admin/bank-transactions?${q.toString()}`)
    }

    if (categoryMain === "purchase") {
      const amt = parseMoneyAmount(amount)
      if (!amt || amt <= 0) {
        await appAlert(tt("pettyAlertAmount", "Please enter amount."))
        return
      }
      if (!vendorCode.trim()) {
        await appAlert(tt("inAlertSelectVendor", "Please select a vendor."))
        return
      }
      const resolvedAccountId = resolveAccountIdForSave()
      if (!resolvedAccountId) {
        await appAlert(tt("bankAccount", "Please select an account."))
        return
      }
      if (!storeName) {
        await appAlert(tt("expenseStoreSelect", "Please select a store."))
        return
      }

      let invoicePhotoUrl: string | undefined
      if (expenseAttachmentFiles.length > 0) {
        try {
          const processed = await processExpenseAttachmentFiles(expenseAttachmentFiles)
          invoicePhotoUrl = processed.invoicePhotoUrl
        } catch {
          invoicePhotoUrl = undefined
        }
      }

      if (!updateExistingParam) {
        await appAlert(tt("purchasePaymentViaExpenseOnly", PURCHASE_PAYMENT_VIA_EXPENSE_ONLY_MESSAGE))
      }

      setSaving(true)
      try {
        const res = await updateExpenseRegisterItem({
          bankTransactionId: bankTxId,
          accountId: resolvedAccountId,
          transDate,
          amount: amt,
          memo: memo.trim() || undefined,
          storeName: storeName || undefined,
          categoryMain,
          categorySub: (hasSub || hasTaxSub || hasLoanSub) ? categorySub : undefined,
          vendorCode: vendorCode.trim(),
          invoiceReceived,
          documentType: documentType || null,
          invoiceNo: invoiceNo.trim() || undefined,
          invoicePhotoUrl,
          userRole: auth?.role,
        })
        if (!res.success) {
          await appAlert(translateApiMessage(res.message, t) || res.message || t("processFail"))
          return
        }
        redirectAfterBankLinkSuccess()
      } finally {
        setSaving(false)
      }
      return
    }

    if (categoryMain === "expense") {
      const code = payeeCode.trim()
      const name = payeeName.trim()
      if (!code && !name) {
        await appAlert(tt("expensePayeeRequired", "Please select or enter a payee."))
        return
      }
      setSaving(true)
      try {
        const res = await registerExpenseFromBankTransaction({
          bankTransactionId: bankTxId,
          payeeCode: code || name,
          payeeName: name || code,
          accountSubjectId: accountSubjectId ? Number(accountSubjectId) : null,
          memo: memo.trim() || undefined,
          storeName: storeName || undefined,
          userName: auth?.user,
          userRole: auth?.role,
          updateExisting: updateExistingParam,
        })
        if (!res.success) {
          await appAlert(translateApiMessage(res.message, t) || res.message || t("processFail"))
          return
        }
        await appAlert(res.message || t("success"))
        redirectAfterBankLinkSuccess()
      } finally {
        setSaving(false)
      }
      return
    }

    if (categoryMain === "transfer") {
      if (transferKind === "bank_to_card") {
        setSaving(true)
        try {
          await completeCardBillFromBankTx(bankTxId)
        } finally {
          setSaving(false)
        }
        return
      }
      if (transferKind === "bank_to_petty") {
        setSaving(true)
        try {
          const ok = await handleMarkBankForPetty(bankTxId)
          if (ok) router.push("/admin/petty-cash")
        } finally {
          setSaving(false)
        }
        return
      }
      if (!accountSubjectId) {
        await appAlert(tt("wm_transferAccountSubjectRequired", "이체 계정과목을 선택해 주세요."))
        return
      }
      const resolvedAccountId = resolveAccountIdForSave()
      if (!resolvedAccountId) {
        await appAlert(tt("bankAccount", "Please select an account."))
        return
      }
      const amt = parseMoneyAmount(amount)
      if (!amt || amt <= 0) {
        await appAlert(tt("pettyAlertAmount", "Please enter amount."))
        return
      }
      if (!storeName) {
        await appAlert(tt("expenseStoreSelect", "Please select a store."))
        return
      }
      setSaving(true)
      try {
        const res = await updateExpenseRegisterItem({
          bankTransactionId: bankTxId,
          accountId: resolvedAccountId,
          transDate,
          amount: amt,
          memo: memo.trim() || undefined,
          storeName: storeName || undefined,
          categoryMain,
          categorySub: (hasSub || hasTaxSub || hasLoanSub) ? categorySub : undefined,
          accountSubjectId: Number(accountSubjectId),
          userRole: auth?.role,
        })
        if (!res.success) {
          await appAlert(translateApiMessage(res.message, t) || res.message || t("processFail"))
          return
        }
        await appAlert(res.message || t("success"))
        redirectAfterBankLinkSuccess()
      } finally {
        setSaving(false)
      }
      return
    }

    if (categoryMain === "tax") {
      const amt = parseMoneyAmount(amount)
      if (!amt || amt <= 0) {
        await appAlert(tt("pettyAlertAmount", "Please enter amount."))
        return
      }
      if (!storeName) {
        await appAlert(tt("expenseStoreSelect", "Please select a store."))
        return
      }
      const withdrawalCategory = resolveWithdrawalCategory(categoryMain, categorySub || "withholding")
      const code = payeeCode.trim() || vendorCode.trim() || `auto_${withdrawalCategory}`
      const autoName = getAutoPayeeName(withdrawalCategory)
      const name = defaultTaxRemittancePayeeName(memo, payeeName.trim() || autoName)
      setSaving(true)
      try {
        const addRes = await addExpenseAccrual({
          payeeCode: code,
          payeeName: name,
          withdrawalCategory,
          categoryMain,
          categorySub: categorySub || "withholding",
          amount: amt,
          expenseDate: transDate,
          dueDate: transDate,
          memo: memo.trim() || undefined,
          storeName: storeName || undefined,
          userName: auth?.user,
          userRole: auth?.role,
        })
        if (!addRes.success) {
          await appAlert(translateApiMessage(addRes.message, t) || addRes.message || t("processFail"))
          return
        }
        const expenseAccrualId = Number(addRes.id || 0)
        if (!expenseAccrualId) {
          await appAlert(t("processFail"))
          return
        }
        const approveRes = await approveExpenseAccrual({
          expenseAccrualId,
          action: "approve",
          userName: auth?.user,
          userRole: auth?.role,
        })
        if (!approveRes.success) {
          await appAlert(translateApiMessage(approveRes.message, t) || approveRes.message || t("processFail"))
          return
        }
        const payRes = await executeExpensePayment({
          expenseAccrualId,
          paymentMethod: "bank",
          amount: amt,
          transDate,
          memo: memo.trim() || undefined,
          bankTransactionId: bankTxId,
          userName: auth?.user,
          userRole: auth?.role,
        })
        if (!payRes.success) {
          await appAlert(translateApiMessage(payRes.message, t) || payRes.message || t("processFail"))
          return
        }
        await appAlert(payRes.message || t("success"))
        redirectAfterBankLinkSuccess()
      } finally {
        setSaving(false)
      }
      return
    }

    const amt = parseMoneyAmount(amount)
    if (!amt || amt <= 0) {
      await appAlert(tt("pettyAlertAmount", "Please enter amount."))
      return
    }
    const resolvedAccountId = resolveAccountIdForSave()
    if (!resolvedAccountId) {
      await appAlert(tt("bankAccount", "Please select an account."))
      return
    }
    if (!storeName) {
      await appAlert(tt("expenseStoreSelect", "Please select a store."))
      return
    }

    const memoText = memo.trim() || undefined

    setSaving(true)
    try {
      const res = await updateExpenseRegisterItem({
        bankTransactionId: bankTxId,
        accountId: resolvedAccountId,
        transDate,
        amount: amt,
        memo: memoText,
        storeName: storeName || undefined,
        categoryMain,
        categorySub: (hasSub || hasTaxSub || hasLoanSub) ? categorySub : undefined,
        accountSubjectId: null,
        userRole: auth?.role,
      })
      if (!res.success) {
        await appAlert(translateApiMessage(res.message, t) || res.message || t("processFail"))
        return
      }
      await appAlert(res.message || t("success"))
      redirectAfterBankLinkSuccess()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="pt-5 space-y-6">
          <ExpenseRegisterField label={tt("expenseStoreSelect", "Store")} className="max-w-[220px]">
            <Select
              value={storeSelectOptions.includes(displayStoreName) ? displayStoreName : (storeSelectOptions[0] || "")}
              onValueChange={(v) => {
                bankLinkStorePinned.current = true
                setStoreName(v)
              }}
              disabled={isAccrualAmountsLocked}
            >
              <SelectTrigger className="w-full h-9">
                <SelectValue placeholder={tt("expenseStoreSelect", "Select Store")} />
              </SelectTrigger>
              <SelectContent>
                {storeSelectOptions.map((s) => (
                  <SelectItem key={s} value={s}>{s}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </ExpenseRegisterField>
          {isAccrualAmountsLocked ? (
            <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
              {tt(
                "expenseAccrualPaidLockHint",
                "This item is already paid (bank-linked). You can change account, type, payee, and memo. Amount and date stay locked."
              )}
            </p>
          ) : null}

          <div className="space-y-2.5">
            <div className="text-xs font-semibold tracking-tight text-foreground/80">{tt("wm_title", "Withdrawal Type")}</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {CATEGORY_MAIN_OPTIONS.map((opt) => (
                <Button
                  key={opt.value}
                  type="button"
                  variant={categoryMain === opt.value ? "default" : "outline"}
                  size="sm"
                  className="h-9 justify-start px-3"
                  onClick={() => {
                    setCategoryMain(opt.value)
                    setCategorySub(opt.sub[0] || "normal")
                    if (opt.value === "transfer") setTransferKind("bank_to_petty")
                    if (opt.value !== categoryMain) setAccountSubjectId("")
                  }}
                >
                  {t(opt.labelKey) || opt.value}
                </Button>
              ))}
            </div>
          </div>

          {categoryMain && !isBankLinkMode && !isEditMode && (categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset") && (
            <ExpenseRegisterField label={tt("wm_payMode", "Payment Mode")}>
              <div className="flex flex-wrap gap-2">
                {categoryMain !== "purchase" ? (
                <Button
                  type="button"
                  variant={expensePayMode === "immediate" ? "default" : "outline"}
                  size="sm"
                  className="h-9"
                  onClick={() => setExpensePayMode("immediate")}
                >
                  {tt("wm_payImmediate", "Pay Now")}
                </Button>
                ) : null}
                <Button
                  type="button"
                  variant={expensePayMode === "later" ? "default" : "outline"}
                  size="sm"
                  className="h-9"
                  onClick={() => setExpensePayMode("later")}
                >
                  {tt("wm_payLater", "Pay Later")}
                </Button>
              </div>
            </ExpenseRegisterField>
          )}

          {categoryMain && !isBankLinkMode && !isEditMode && (categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "fixed_asset") ? (
            <ExpenseRegisterField label={tt("expenseDocumentNo", "Doc No.")}>
              <p className="text-sm text-muted-foreground">
                {tt(
                  "expenseDocumentNoAutoHint",
                  "Document no. EXPyyyymm000x is issued automatically on save (continuous monthly sequence). Use it to search day books."
                )}
              </p>
            </ExpenseRegisterField>
          ) : null}

          {showRecurringTemplatesBar ? (
            <ExpenseRecurringTemplatesBar
              canSave={!!categoryMain}
              onApply={(tpl) => {
                setCategoryMain(tpl.categoryMain)
                if (tpl.payeeCode) {
                  setPayeeCode(tpl.payeeCode)
                  setPayeeManual(false)
                }
                if (tpl.payeeName) setPayeeName(tpl.payeeName)
                if (tpl.categoryMain === "purchase" && tpl.payeeCode) setVendorCode(tpl.payeeCode)
                const sid = resolveTemplateAccountSubjectId(tpl, [
                  ...expenseSubjectOptions,
                  ...purchaseSubjectOptions,
                  ...transferSubjects,
                  ...assetSubjects,
                  ...subjects,
                ])
                if (sid) setAccountSubjectId(String(sid))
                else if (tpl.accountSubjectId) setAccountSubjectId(String(tpl.accountSubjectId))
                if (tpl.memo) setMemo(tpl.memo)
                if (tpl.amount) setAmount(tpl.amount)
                if (tpl.vatAmount) setAccrualVatAmount(tpl.vatAmount)
              }}
              onSaveCurrent={() => {
                if (categoryMain !== "purchase" && categoryMain !== "expense") return null
                const label =
                  payeeName.trim() ||
                  vendors.find((v) => v.code === payeeCode)?.name ||
                  (categoryMain === "purchase" ? tt("wm_purchase", "Purchase") : tt("wm_expense", "Expense"))
                return {
                  label,
                  categoryMain,
                  payeeCode: payeeCode || undefined,
                  payeeName: payeeName || undefined,
                  accountSubjectId: accountSubjectId ? Number(accountSubjectId) : null,
                  memo: memo || undefined,
                  amount: amount || undefined,
                  vatAmount: accrualVatAmount || undefined,
                }
              }}
            />
          ) : null}

          {hasTaxSub && (
            <ExpenseRegisterField label={tt("wm_subType", "Detail")} className="max-w-[200px]">
              <Select value={categorySub} onValueChange={setCategorySub}>
                <SelectTrigger className="w-full h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="vat">{tt("wm_tax_vat", "VAT Payment")}</SelectItem>
                  <SelectItem value="withholding">{tt("wm_tax_withholding", "Withholding Tax Payment")}</SelectItem>
                  <SelectItem value="corporate">{tt("wm_tax_corporate", "Corporate Tax Payment")}</SelectItem>
                  <SelectItem value="sso">{tt("wm_tax_sso", "Social Security")}</SelectItem>
                </SelectContent>
              </Select>
            </ExpenseRegisterField>
          )}
          {hasLoanSub && (
            <ExpenseRegisterField label={tt("wm_subType", "Detail")} className="max-w-[180px]">
              <Select value={categorySub} onValueChange={setCategorySub}>
                <SelectTrigger className="w-full h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="repayment">{tt("wm_loan_repayment", "Loan Repayment")}</SelectItem>
                  <SelectItem value="given">{tt("wm_loan_given", "Loan Given")}</SelectItem>
                </SelectContent>
              </Select>
            </ExpenseRegisterField>
          )}
          {categoryMain === "loan" ? (
            <ExpenseRegisterField label={tt("wm_loan_party", "관련당사자")} className="min-w-[220px] max-w-[320px]">
              <Select
                value={vendorCode || "__none__"}
                onValueChange={(v) => {
                  if (v === "__none__") {
                    setVendorCode("")
                    return
                  }
                  setVendorCode(v)
                  const party = relatedVendors.find((x) => x.code === v)
                  if (party?.bankName) setPayeeBankName(party.bankName)
                  if (party?.bankAccountNo) setPayeeBankAccountNo(party.bankAccountNo)
                  if (party?.name) setPayeeAccountHolder(party.name)
                }}
              >
                <SelectTrigger className="w-full h-9">
                  <SelectValue placeholder={tt("wm_loan_party", "관련당사자")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">—</SelectItem>
                  {relatedVendors.map((v) => (
                    <SelectItem key={v.code} value={v.code}>
                      {v.name} ({v.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground mt-1">
                {tt(
                  "wm_loan_not_receivable_hint",
                  "임원 차입은 가맹 미수금이 아닙니다. 거래처에서 유형 「관련당사자」로 등록하세요."
                )}
              </p>
            </ExpenseRegisterField>
          ) : null}

          <div className="space-y-4">
          {hasSub && !hasTaxSub && !hasLoanSub && (categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "loan") && (
            <WithdrawalSubTypeFields
              accountSubjectId={accountSubjectId}
              advanceInstallmentCurrent={advanceInstallmentCurrent}
              advanceInstallments={advanceInstallments}
              categoryMain={categoryMain}
              categorySub={categorySub}
              getSubjectLabel={getSubjectLabel}
              isAccrualAmountsLocked={isAccrualAmountsLocked}
              lang={lang}
              purchaseSubjectOptions={purchaseSubjectOptions}
              setAccountSubjectId={setAccountSubjectId}
              setAdvanceInstallmentCurrent={setAdvanceInstallmentCurrent}
              setAdvanceInstallments={setAdvanceInstallments}
              setCardFeeDialogOpen={setCardFeeDialogOpen}
              setCategorySub={setCategorySub}
              setDeliveryFeeDialogOpen={setDeliveryFeeDialogOpen}
              showAdvanceInstallments={showAdvanceInstallments}
              tt={tt}
            />
          )}
          {(categoryMain === "purchase" || categoryMain === "expense" || categoryMain === "loan") && (
            <WithdrawalPurchaseExpenseFields
              accountSubjectId={accountSubjectId}
              categoryMain={categoryMain}
              expenseSubjectOptions={expenseSubjectOptions}
              getSubjectLabel={getSubjectLabel}
              inboundBatchesForLink={inboundBatchesForLink}
              inboundLinkAmounts={inboundLinkAmounts}
              inboundLinkLoading={inboundLinkLoading}
              isBankLinkMode={isBankLinkMode}
              isEditMode={isEditMode}
              isLaterPayment={isLaterPayment}
              loadInboundBatchesForLink={loadInboundBatchesForLink}
              openQuickAddVendor={canAddVendor ? openQuickAddVendor : null}
              onSwitchToCostExpense={costRawMaterialSubjectId ? switchPurchaseToCostExpense : null}
              payeeAccountHolder={payeeAccountHolder}
              payeeBankAccountNo={payeeBankAccountNo}
              payeeBankName={payeeBankName}
              payeeCode={payeeCode}
              payeeManual={payeeManual}
              payeeName={payeeName}
              resolvePurchaseVendorPayee={resolvePurchaseVendorPayee}
              setAccountSubjectId={setAccountSubjectId}
              setInboundLinkAmounts={setInboundLinkAmounts}
              setPayeeAccountHolder={setPayeeAccountHolder}
              setPayeeBankAccountNo={setPayeeBankAccountNo}
              setPayeeBankName={setPayeeBankName}
              setPayeeCode={setPayeeCode}
              setPayeeManual={setPayeeManual}
              setPayeeName={setPayeeName}
              setVendorCode={setVendorCode}
              tt={tt}
              vendorCode={vendorCode}
              vendors={vendors}
            />
          )}

          {categoryMain === "transfer" && (
            <WithdrawalTransferFields
              accountId={accountId}
              accountSubjectId={accountSubjectId}
              getSubjectLabel={getSubjectLabel}
              isBankLinkMode={isBankLinkMode}
              pettyCashStoreOptions={pettyCashStoreOptions}
              setAccountId={setAccountId}
              setAccountSubjectId={setAccountSubjectId}
              setTransferBankAccountNo={setTransferBankAccountNo}
              setTransferBankRecipientName={setTransferBankRecipientName}
              setTransferKind={setTransferKind}
              setTransferToCardAccountId={setTransferToCardAccountId}
              setTransferToPettyStore={setTransferToPettyStore}
              storeName={storeName}
              transferBankAccountNo={transferBankAccountNo}
              transferBankAccountsForStore={transferBankAccountsForStore}
              transferBankRecipientName={transferBankRecipientName}
              transferCardAccountsForStore={transferCardAccountsForStore}
              transferKind={transferKind}
              transferSubjects={transferSubjects}
              transferToCardAccountId={transferToCardAccountId}
              transferToPettyStore={transferToPettyStore}
              tt={tt}
            />
          )}
          </div>

          {categoryMain === "fixed_asset" && (
            <WithdrawalFixedAssetFields
              accountSubjectId={accountSubjectId}
              assetCode={assetCode}
              assetName={assetName}
              assetSubjectOptions={assetSubjectOptions}
              getSubjectLabel={getSubjectLabel}
              openQuickAddVendor={canAddVendor ? openQuickAddVendor : null}
              payeeAccountHolder={payeeAccountHolder}
              payeeBankAccountNo={payeeBankAccountNo}
              payeeBankName={payeeBankName}
              payeeCode={payeeCode}
              payeeManual={payeeManual}
              payeeName={payeeName}
              setAccountSubjectId={setAccountSubjectId}
              setAssetCode={setAssetCode}
              setAssetName={setAssetName}
              setPayeeAccountHolder={setPayeeAccountHolder}
              setPayeeBankAccountNo={setPayeeBankAccountNo}
              setPayeeBankName={setPayeeBankName}
              setPayeeCode={setPayeeCode}
              setPayeeManual={setPayeeManual}
              setPayeeName={setPayeeName}
              setUsefulLifeMonths={setUsefulLifeMonths}
              tt={tt}
              usefulLifeMonths={usefulLifeMonths}
              vendors={vendors}
              assetType={assetType}
              setAssetType={setAssetType}
              readyToUseDate={readyToUseDate || transDate}
              setReadyToUseDate={setReadyToUseDate}
              usefulLifeYears={usefulLifeYears}
              setUsefulLifeYears={setUsefulLifeYears}
              depRatePct={faDepRatePct}
            />
          )}

          <WithdrawalAmountFields
            accountId={accountId}
            accrualNetPreview={accrualNetPreview}
            accrualVatAmount={accrualVatAmount}
            accrualWhtItems={accrualWhtItems}
            activeFeeVatMode={activeFeeVatMode}
            amount={amount}
            bankAccounts={bankAccounts}
            bankMemo={bankMemo}
            categoryMain={categoryMain}
            feeAmountFieldLabel={feeAmountFieldLabel}
            feeAmountPreview={feeAmountPreview}
            feeVatModeLabel={feeVatModeLabel}
            handleMoneyInputChange={handleMoneyInputChange}
            isAccrualAmountsLocked={isAccrualAmountsLocked}
            isBankLinkMode={isBankLinkMode}
            isExistingBankTxMode={isExistingBankTxMode}
            isLaterPayment={isLaterPayment}
            memo={memo}
            remainingWhtBase={remainingWhtBase}
            setAccountId={setAccountId}
            setAccrualVatAmount={setAccrualVatAmount}
            setAccrualWhtItems={setAccrualWhtItems}
            setAmount={setAmount}
            setMemo={setMemo}
            setTransDate={setTransDate}
            showBankAccountOutsideTransfer={showBankAccountOutsideTransfer}
            supportsExpenseDocs={supportsExpenseDocs}
            transDate={transDate}
            tt={tt}
          />

          {supportsExpenseDocs ? (
            <ExpenseDocumentAttachPanel
              files={expenseAttachmentFiles}
              onFilesChange={setExpenseAttachmentFiles}
              invoiceReceived={invoiceReceived}
              onInvoiceReceivedChange={setInvoiceReceived}
              documentType={documentType}
              onDocumentTypeChange={applyDocumentType}
              invoiceNo={invoiceNo}
              onInvoiceNoChange={setInvoiceNo}
              onOcrFields={handleExpenseOcrFields}
              disabled={saving}
            />
          ) : null}

          {showNewWithdrawBankHiddenHint ? (
            <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-3 py-2 flex gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
              <span>
                {tt(
                  "wm_newWithdrawHiddenOnBankHint",
                  "Register Withdrawal does not appear on the bank page (to avoid double-counting K-Bank CSV). Import the CSV first, then Save from the real withdrawal row."
                )}
              </span>
            </p>
          ) : null}

          <WithdrawalSubmitActions
            accountId={accountId}
            autoCreateWhtCert={autoCreateWhtCert}
            categoryMain={categoryMain}
            endStrParam={endStrParam}
            handleSubmit={handleSubmit}
            isBankLinkMode={isBankLinkMode}
            isEditAccrualMode={isEditAccrualMode}
            isEditMode={isEditMode}
            isLaterPayment={isLaterPayment}
            payeeCode={payeeCode}
            payeeManual={payeeManual}
            payeeName={payeeName}
            returnOpenRegisterTxIdParam={returnOpenRegisterTxIdParam}
            returnTabParam={returnTabParam}
            router={router}
            saving={saving}
            setAutoCreateWhtCert={setAutoCreateWhtCert}
            startStrParam={startStrParam}
            supportsExpenseDocs={supportsExpenseDocs}
            transDate={transDate}
            transferCardAccountsForStore={transferCardAccountsForStore}
            transferKind={transferKind}
            transferToCardAccountId={transferToCardAccountId}
            tt={tt}
            vendorCode={vendorCode}
          />
        </CardContent>
      </Card>

      <WithdrawalCardBillPickDialog
        amount={amount}
        cardBillPickLoading={cardBillPickLoading}
        cardBillPickOpen={cardBillPickOpen}
        cardBillPickQuery={cardBillPickQuery}
        cardBillPickRangeText={cardBillPickRangeText}
        cardBillPickRows={cardBillPickRows}
        cardBillPickSavingId={cardBillPickSavingId}
        handlePickCardBillWithdrawal={handlePickCardBillWithdrawal}
        setCardBillPickOpen={setCardBillPickOpen}
        setCardBillPickQuery={setCardBillPickQuery}
        t={t}
        tt={tt}
      />

      <WithdrawalDeliveryFeeDialog
        applyDeliveryFeePreset={applyDeliveryFeePreset}
        deliveryFeeAmounts={deliveryFeeAmounts}
        deliveryFeeDialogOpen={deliveryFeeDialogOpen}
        deliveryFeeMonth={deliveryFeeMonth}
        deliveryFeeSaving={deliveryFeeSaving}
        deliveryFeeVatMode={deliveryFeeVatMode}
        feeAmountFieldLabel={feeAmountFieldLabel}
        handleDeliveryFeeAmountChange={handleDeliveryFeeAmountChange}
        handleRegisterDeliveryFeeBatch={handleRegisterDeliveryFeeBatch}
        renderFeeVatModePicker={renderFeeVatModePicker}
        setDeliveryFeeDialogOpen={setDeliveryFeeDialogOpen}
        setDeliveryFeeMonth={setDeliveryFeeMonth}
        setDeliveryFeeVatMode={setDeliveryFeeVatMode}
        tt={tt}
      />

      <WithdrawalCardFeeDialog
        applyCardFeePreset={applyCardFeePreset}
        cardFeeAmounts={cardFeeAmounts}
        cardFeeDialogOpen={cardFeeDialogOpen}
        cardFeeMonth={cardFeeMonth}
        cardFeeSaving={cardFeeSaving}
        cardFeeVatMode={cardFeeVatMode}
        feeAmountFieldLabel={feeAmountFieldLabel}
        handleCardFeeAmountChange={handleCardFeeAmountChange}
        handleRegisterCardFeeBatch={handleRegisterCardFeeBatch}
        renderFeeVatModePicker={renderFeeVatModePicker}
        setCardFeeDialogOpen={setCardFeeDialogOpen}
        setCardFeeMonth={setCardFeeMonth}
        setCardFeeVatMode={setCardFeeVatMode}
        tt={tt}
      />

      <QuickAddVendorDialog
        open={quickAddVendorOpen}
        onOpenChange={setQuickAddVendorOpen}
        existingCodes={vendors.map((v) => v.code)}
        initialName={quickAddVendorSeed.name}
        initialTaxId={quickAddVendorSeed.taxId}
        initialBankName={quickAddVendorSeed.bankName}
        initialBankAccountNo={quickAddVendorSeed.bankAccountNo}
        onSaved={(v) => void handleQuickAddVendorSaved(v)}
      />
    </div>
  )
}
