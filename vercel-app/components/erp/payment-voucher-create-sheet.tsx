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
import type { ExpenseAccrualPlanItem } from "@/lib/api-client"
import { createPaymentVouchers, type PaymentVoucherDetailClient } from "@/lib/api-client"
import {
  groupAccrualsForPaymentVouchers,
  normalizePayeeKey,
  type PaymentMethod,
} from "@/lib/payment-voucher-build"
import { cn } from "@/lib/utils"

type Tt = (key: string, fallback: string) => string

function todayBkk() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" })
}

export type PaymentVoucherCreateSheetProps = {
  open: boolean
  rows: ExpenseAccrualPlanItem[]
  companyName?: string
  tt: Tt
  onOpenChange: (open: boolean) => void
  onCreated: (vouchers: PaymentVoucherDetailClient[]) => void
}

export function PaymentVoucherCreateSheet({
  open,
  rows,
  companyName,
  tt,
  onOpenChange,
  onCreated,
}: PaymentVoucherCreateSheetProps) {
  const [paymentDate, setPaymentDate] = React.useState(todayBkk)
  const [paymentMethod, setPaymentMethod] = React.useState<PaymentMethod>("transfer")
  /** false = รวมตามผู้รับเงิน, true = แยกทุกรายการ */
  const [forceSeparate, setForceSeparate] = React.useState(false)
  const [description, setDescription] = React.useState("")
  const [submitting, setSubmitting] = React.useState(false)
  const [error, setError] = React.useState("")

  React.useEffect(() => {
    if (!open) return
    setPaymentDate(todayBkk())
    setPaymentMethod("transfer")
    setForceSeparate(false)
    setError("")
    const memos = rows.map((r) => String(r.memo || "").trim()).filter(Boolean)
    setDescription(memos.length === 1 ? memos[0] : "")
  }, [open, rows])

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
        { forceSeparatePerItem: forceSeparate, paymentMethod }
      )
    } catch {
      return []
    }
  }, [rows, forceSeparate, paymentMethod])

  const payeeCount = React.useMemo(() => {
    const keys = new Set(rows.map((r) => normalizePayeeKey(r.payeeCode, r.payeeName)))
    return keys.size
  }, [rows])

  const handleSubmit = async () => {
    setSubmitting(true)
    setError("")
    try {
      const res = await createPaymentVouchers({
        expenseAccrualIds: rows.map((r) => r.id),
        paymentDate,
        paymentMethod,
        forceSeparatePerItem: forceSeparate,
        description: description.trim() || undefined,
        companyName: companyName || undefined,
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
          {tt("pmvCreateHint", "Same payee → 1 voucher. Different payees → auto-split.")}{" "}
          ({rows.length} {tt("receivPayCount", "items")} · {payeeCount}{" "}
          {tt("pmvPayee", "Payee")})
        </p>
        <div className="space-y-3">
          <div>
            <label className="mb-1.5 block text-xs text-muted-foreground">
              {tt("pmvGroupMode", "How to create vouchers")}
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                className={cn(
                  "rounded-md border px-3 py-2 text-left text-sm transition-colors",
                  !forceSeparate
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border bg-background text-muted-foreground hover:bg-muted/40"
                )}
                onClick={() => setForceSeparate(false)}
              >
                <div className="font-medium">{tt("pmvGroupByPayee", "Merge by same payee")}</div>
                <div className="mt-0.5 text-xs opacity-80">
                  {tt("pmvGroupByPayeeHint", "Default · different payees still split")}
                </div>
              </button>
              <button
                type="button"
                className={cn(
                  "rounded-md border px-3 py-2 text-left text-sm transition-colors",
                  forceSeparate
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border bg-background text-muted-foreground hover:bg-muted/40"
                )}
                onClick={() => setForceSeparate(true)}
              >
                <div className="font-medium">{tt("pmvForceSeparate", "One voucher per item")}</div>
                <div className="mt-0.5 text-xs opacity-80">
                  {tt("pmvForceSeparateHint", "Use when you want a separate slip each")}
                </div>
              </button>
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
                <th className="px-2 py-1 text-right">{tt("receivPayCount", "items")}</th>
                <th className="px-2 py-1 text-right">{tt("pmvNetPay", "Net")}</th>
                <th className="px-2 py-1 text-center">Dr=Cr</th>
              </tr>
            </thead>
            <tbody>
              {previewGroups.map((g) => (
                <tr key={g.payeeKey} className="border-b">
                  <td className="px-2 py-1">{g.payeeName}</td>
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
            disabled={submitting || rows.length === 0 || previewGroups.some((g) => !g.balanced)}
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
