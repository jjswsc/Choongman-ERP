"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import type { BankAccount, ExpenseAccrualPlanItem } from "@/lib/api-client"
import { createPaymentVouchers, type PaymentVoucherDetailClient } from "@/lib/api-client"
import {
  findBankAccountForStore,
  formatBankAccountLabel,
} from "@/lib/bank-account-display"
import { formatPaidBankAccountName } from "@/lib/paid-bank-credit"
import {
  creditAccountForPaymentMethod,
  distinctStoreNames,
  groupAccrualsForPaymentVouchers,
  normalizePayeeKey,
  type PaymentMethod,
  type PaymentVoucherGroupMode,
} from "@/lib/payment-voucher-build"
import { cn } from "@/lib/utils"

type Tt = (key: string, fallback: string) => string

function todayBkk() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" })
}

function primaryStoreName(rows: ExpenseAccrualPlanItem[]): string {
  const counts = new Map<string, number>()
  for (const r of rows) {
    const s = String(r.storeName || "").trim()
    if (!s) continue
    counts.set(s, (counts.get(s) || 0) + 1)
  }
  let best = ""
  let bestN = 0
  for (const [s, n] of counts) {
    if (n > bestN) {
      best = s
      bestN = n
    }
  }
  return best || String(rows[0]?.storeName || "").trim()
}

export type PaymentVoucherCreateSheetProps = {
  open: boolean
  rows: ExpenseAccrualPlanItem[]
  bankAccounts?: BankAccount[]
  companyName?: string
  tt: Tt
  onOpenChange: (open: boolean) => void
  onCreated: (vouchers: PaymentVoucherDetailClient[]) => void
}

export function PaymentVoucherCreateSheet({
  open,
  rows,
  bankAccounts = [],
  companyName: _companyNameIgnored,
  tt,
  onOpenChange,
  onCreated,
}: PaymentVoucherCreateSheetProps) {
  void _companyNameIgnored
  const [paymentDate, setPaymentDate] = React.useState(todayBkk)
  const [paymentMethod, setPaymentMethod] = React.useState<PaymentMethod>("transfer")
  /** 기본: 선택 전체를 1장 상세로 (เลขที่อ้างอิง은 각 건 유지) */
  const [groupMode, setGroupMode] = React.useState<PaymentVoucherGroupMode>("combine_all")
  const [bankAccountId, setBankAccountId] = React.useState("")
  const [description, setDescription] = React.useState("")
  const [submitting, setSubmitting] = React.useState(false)
  const [error, setError] = React.useState("")

  const needsBank = paymentMethod === "transfer" || paymentMethod === "cheque"
  const storeHint = primaryStoreName(rows)
  const selectedStores = React.useMemo(
    () => distinctStoreNames(rows.map((r) => ({ storeName: r.storeName }))),
    [rows]
  )
  const multiStore = selectedStores.length > 1

  React.useEffect(() => {
    if (!open) return
    setPaymentDate(todayBkk())
    setPaymentMethod("transfer")
    setGroupMode("combine_all")
    setError("")
    const memos = rows.map((r) => String(r.memo || "").trim()).filter(Boolean)
    setDescription(memos.length === 1 ? memos[0] : "")
    const matched = findBankAccountForStore(bankAccounts, primaryStoreName(rows))
    setBankAccountId(matched?.id ? String(matched.id) : "")
  }, [open, rows, bankAccounts])

  const selectedBank = React.useMemo(
    () => bankAccounts.find((a) => String(a.id) === bankAccountId) || null,
    [bankAccounts, bankAccountId]
  )

  const bankCredit = React.useMemo(() => {
    if (!needsBank || !selectedBank) return null
    const name = formatPaidBankAccountName({
      name: selectedBank.name,
      bankName: selectedBank.bankName,
    })
    return name ? { code: "1110", name } : null
  }, [needsBank, selectedBank])

  const previewGroups = React.useMemo(() => {
    try {
      return groupAccrualsForPaymentVouchers(
        rows.map((r) => ({
          id: r.id,
          payeeCode: r.payeeCode,
          payeeName: r.payeeName,
          storeName: r.storeName,
          documentNo: r.documentNo,
          memo: r.memo,
          amount: r.grossAmount ?? r.plannedAmount ?? 0,
          vatAmount: r.vatAmount,
          whtAmount: r.withholdingTaxAmount,
          accountCode: null,
          accountName: null,
          paymentVoucherId: r.paymentVoucherId,
        })),
        { groupMode, paymentMethod, bankCredit }
      )
    } catch {
      return []
    }
  }, [rows, groupMode, paymentMethod, bankCredit])

  const payeeCount = React.useMemo(() => {
    const keys = new Set(rows.map((r) => normalizePayeeKey(r.payeeCode, r.payeeName)))
    return keys.size
  }, [rows])

  const creditPreview = creditAccountForPaymentMethod(paymentMethod, bankCredit)

  const handleSubmit = async () => {
    if (needsBank && !multiStore && !bankAccountId) {
      setError(tt("pmvBankAccountRequired", "Select the branch bank account to credit."))
      return
    }
    setSubmitting(true)
    setError("")
    try {
      const res = await createPaymentVouchers({
        expenseAccrualIds: rows.map((r) => r.id),
        paymentDate,
        paymentMethod,
        groupMode,
        description: description.trim() || undefined,
        // 회사명은 서버가 매장 납세 프로필로 결정 (본사명 fallback 전달하지 않음)
        bankAccountId:
          needsBank && !multiStore && bankAccountId ? Number(bankAccountId) : undefined,
      })
      if (!res.success || !res.vouchers?.length) {
        setError(res.message || tt("processFail", "Failed"))
        return
      }
      onCreated(res.vouchers)
      onOpenChange(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-3 sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{tt("pmvCreateTitle", "Create Payment Voucher")}</SheetTitle>
        </SheetHeader>
        <p className="text-sm text-muted-foreground">
          {tt(
            "pmvCreateHint",
            "Selected items can be one voucher with line details; each keeps its own reference no."
          )}{" "}
          ({rows.length} {tt("receivPayCount", "items")} · {payeeCount}{" "}
          {tt("pmvPayee", "Payee")})
        </p>
        <div className="space-y-3">
          <div>
            <label className="mb-1.5 block text-xs text-muted-foreground">
              {tt("pmvGroupMode", "How to create vouchers")}
            </label>
            {multiStore ? (
              <p className="mb-2 text-xs text-amber-700">
                {tt(
                  "pmvMultiStoreWarn",
                  "Multiple stores — vouchers auto-split by store; each uses that store’s bank and company name."
                )}
              </p>
            ) : null}
            <div className="grid grid-cols-1 gap-2">
              {(
                [
                  {
                    mode: "combine_all" as const,
                    title: tt("pmvCombineAll", "Combine all selected"),
                    hint: multiStore
                      ? tt(
                          "pmvCombineAllHintMulti",
                          "Within each store · one voucher per store, lines keep own ref nos."
                        )
                      : tt(
                          "pmvCombineAllHint",
                          "Default · one voucher, each line keeps its own ref no."
                        ),
                  },
                  {
                    mode: "by_payee" as const,
                    title: tt("pmvGroupByPayee", "Merge by same payee"),
                    hint: multiStore
                      ? tt(
                          "pmvGroupByPayeeHintMulti",
                          "Same payee still splits by store"
                        )
                      : tt("pmvGroupByPayeeHint", "Different payees still split"),
                  },
                  {
                    mode: "separate" as const,
                    title: tt("pmvForceSeparate", "One voucher per item"),
                    hint: tt("pmvForceSeparateHint", "Use when you want a separate slip each"),
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.mode}
                  type="button"
                  className={cn(
                    "rounded-md border px-3 py-2 text-left text-sm transition-colors",
                    groupMode === opt.mode
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-muted/40"
                  )}
                  onClick={() => setGroupMode(opt.mode)}
                >
                  <div className="font-medium">{opt.title}</div>
                  <div className="mt-0.5 text-xs opacity-80">{opt.hint}</div>
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs font-medium text-foreground">
              {tt("pmvWillCreateCount", "Will create {{n}} voucher(s)").replace(
                "{{n}}",
                String(previewGroups.length)
              )}
            </p>
          </div>
          <div>
            <label className="mb-1 block text-xs text-muted-foreground">
              {tt("pmvPaymentDate", "Payment date")}
            </label>
            <Input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-muted-foreground">
              {tt("pmvPaymentMethod", "Payment method")}
            </label>
            <Select
              value={paymentMethod}
              onValueChange={(v) => setPaymentMethod(v as PaymentMethod)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="transfer">{tt("pmvMethodTransfer", "Bank transfer")}</SelectItem>
                <SelectItem value="cash">{tt("pmvMethodCash", "Cash")}</SelectItem>
                <SelectItem value="cheque">{tt("pmvMethodCheque", "Cheque")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {needsBank ? (
            <div>
              <label className="mb-1 block text-xs text-muted-foreground">
                {tt("pmvBankAccountCredit", "Credit bank account (branch)")}
              </label>
              {multiStore ? (
                <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
                  {tt(
                    "pmvBankAccountMultiHint",
                    "Multiple stores: each voucher credits that store’s bank automatically."
                  )}
                </p>
              ) : (
                <>
                  <Select value={bankAccountId || undefined} onValueChange={setBankAccountId}>
                    <SelectTrigger>
                      <SelectValue
                        placeholder={tt("pmvBankAccountPlaceholder", "Select branch bank account")}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {bankAccounts.map((a) => (
                        <SelectItem key={a.id} value={String(a.id)}>
                          {formatBankAccountLabel(a)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {tt(
                      "pmvBankAccountHint",
                      "Cr. uses this account for the branch. Default matches the selected store."
                    )}
                    {storeHint ? ` (${storeHint})` : ""}
                  </p>
                  {bankCredit ? (
                    <p className="mt-1 text-xs tabular-nums text-foreground">
                      Cr {creditPreview.code} · {creditPreview.name}
                    </p>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
          <div>
            <label className="mb-1 block text-xs text-muted-foreground">
              {tt("pmvDescription", "Description (editable)")}
            </label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              placeholder={tt("pmvDescriptionPh", "Applied when creating a single voucher")}
            />
          </div>
        </div>
        <div className="max-h-48 overflow-auto rounded-md border text-xs">
          <table className="w-full">
            <thead>
              <tr className="border-b bg-muted/40">
                <th className="px-2 py-1 text-left">{tt("pmvPayee", "Payee")}</th>
                <th className="px-2 py-1 text-left">{tt("store", "Store")}</th>
                <th className="px-2 py-1 text-right">{tt("receivPayCount", "items")}</th>
                <th className="px-2 py-1 text-right">{tt("pmvNetPay", "Net")}</th>
                <th className="px-2 py-1 text-center">Dr=Cr</th>
              </tr>
            </thead>
            <tbody>
              {previewGroups.map((g) => (
                <tr key={g.payeeKey} className="border-b">
                  <td className="px-2 py-1">{g.payeeName}</td>
                  <td className="px-2 py-1">{g.storeName || "—"}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{g.lines.length}</td>
                  <td className="px-2 py-1 text-right tabular-nums">
                    ฿{g.netAmount.toLocaleString()}
                  </td>
                  <td className="px-2 py-1 text-center">{g.balanced ? "✓" : "⚠"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <div className="mt-auto flex gap-2">
          <Button variant="outline" className="flex-1" onClick={() => onOpenChange(false)}>
            {tt("cancel", "Cancel")}
          </Button>
          <Button
            className="flex-1"
            disabled={
              submitting ||
              rows.length === 0 ||
              previewGroups.some((g) => !g.balanced) ||
              (needsBank && !multiStore && !bankAccountId)
            }
            onClick={() => void handleSubmit()}
          >
            {submitting
              ? tt("loading", "...")
              : `${tt("pmvCreateSheetSubmit", "Create & preview")} (${previewGroups.length})`}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
