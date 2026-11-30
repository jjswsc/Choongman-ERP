"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { AdminFilterBar, AdminFilterField } from "@/components/erp/admin-filter-bar"
import { AdminTableScroll } from "@/components/erp/admin-responsive-list"
import { PaymentVoucherPreview } from "@/components/erp/payment-voucher-preview"
import { appAlert, appConfirm } from "@/lib/app-message"
import {
  deletePaymentVoucher,
  downloadPaymentVoucherPdfPack,
  listPaymentVouchers,
  openPaymentVoucherThaiPrint,
  type PaymentVoucherListItem,
} from "@/lib/api-client"
import { Download, Eye, Printer, Search, Trash2 } from "lucide-react"

type Tt = (key: string, fallback: string) => string

function todayBkk() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" })
}

function monthStartBkk() {
  const t = todayBkk()
  return `${t.slice(0, 7)}-01`
}

export function PaymentVoucherHistoryTab({ tt }: { tt: Tt }) {
  const [startStr, setStartStr] = React.useState(monthStartBkk)
  const [endStr, setEndStr] = React.useState(todayBkk)
  const [voucherNo, setVoucherNo] = React.useState("")
  const [payee, setPayee] = React.useState("")
  const [storeName, setStoreName] = React.useState("")
  const [sourceDoc, setSourceDoc] = React.useState("")
  const [loading, setLoading] = React.useState(false)
  const [deletingId, setDeletingId] = React.useState<number | null>(null)
  const [list, setList] = React.useState<PaymentVoucherListItem[]>([])
  const [previewId, setPreviewId] = React.useState<number | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const res = await listPaymentVouchers({
        startStr,
        endStr,
        voucherNo: voucherNo.trim() || undefined,
        payee: payee.trim() || undefined,
        storeName: storeName.trim() || undefined,
        sourceDocumentNo: sourceDoc.trim() || undefined,
      })
      setList(res.success ? res.list || [] : [])
    } finally {
      setLoading(false)
    }
  }, [startStr, endStr, voucherNo, payee, storeName, sourceDoc])

  React.useEffect(() => {
    void load()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- initial

  const handleDelete = async (row: PaymentVoucherListItem) => {
    const ok = await appConfirm(
      tt(
        "pmvDeleteConfirm",
        "Delete this payment voucher? Linked expense plans can create a new PMV again."
      ).replace("{{no}}", row.voucher_no)
    )
    if (!ok) return
    setDeletingId(row.id)
    try {
      const res = await deletePaymentVoucher(row.id)
      if (!res.success) {
        await appAlert(res.message || tt("processFail", "Failed"))
        return
      }
      if (previewId === row.id) setPreviewId(null)
      setList((prev) => prev.filter((x) => x.id !== row.id))
      await appAlert(
        tt("pmvDeleteDone", "Deleted {{no}}").replace("{{no}}", res.voucherNo || row.voucher_no)
      )
    } catch (e) {
      await appAlert(e instanceof Error ? e.message : tt("processFail", "Failed"))
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="space-y-3">
      <AdminFilterBar>
        <AdminFilterField label={tt("date", "Date")}>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input type="date" value={startStr} onChange={(e) => setStartStr(e.target.value)} className="h-9 w-full sm:w-[150px]" />
            <span className="hidden sm:inline">~</span>
            <Input type="date" value={endStr} onChange={(e) => setEndStr(e.target.value)} className="h-9 w-full sm:w-[150px]" />
          </div>
        </AdminFilterField>
        <AdminFilterField label={tt("pmvVoucherNo", "PMV No.")}>
          <Input value={voucherNo} onChange={(e) => setVoucherNo(e.target.value)} className="h-9 w-full sm:w-[140px]" placeholder="PMV…" />
        </AdminFilterField>
        <AdminFilterField label={tt("pmvPayee", "Payee")}>
          <Input value={payee} onChange={(e) => setPayee(e.target.value)} className="h-9 w-full sm:w-[160px]" />
        </AdminFilterField>
        <AdminFilterField label={tt("store", "Store")}>
          <Input
            value={storeName}
            onChange={(e) => setStoreName(e.target.value)}
            className="h-9 w-full sm:w-[140px]"
            placeholder={tt("store", "Store")}
          />
        </AdminFilterField>
        <AdminFilterField label={tt("pmvSourceDoc", "Source Doc")}>
          <Input value={sourceDoc} onChange={(e) => setSourceDoc(e.target.value)} className="h-9 w-full sm:w-[140px]" placeholder="PV/PP…" />
        </AdminFilterField>
        <Button size="sm" className="h-9" disabled={loading} onClick={() => void load()}>
          <Search className="mr-1 h-4 w-4" />
          {tt("btn_query", "Search")}
        </Button>
      </AdminFilterBar>

      <AdminTableScroll>
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b bg-muted/30">
              <th className="px-2 py-2 text-left">{tt("pmvVoucherNo", "PMV No.")}</th>
              <th className="px-2 py-2 text-left">{tt("date", "Date")}</th>
              <th className="px-2 py-2 text-left">{tt("pmvPayee", "Payee")}</th>
              <th className="px-2 py-2 text-left">{tt("store", "Store")}</th>
              <th className="px-2 py-2 text-right">{tt("pmvNetPay", "Net")}</th>
              <th className="px-2 py-2 text-center">{tt("pay_actions", "Action")}</th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-2 py-8 text-center text-muted-foreground">
                  {loading ? tt("loading", "...") : tt("pmvHistoryEmpty", "No payment vouchers found.")}
                </td>
              </tr>
            ) : (
              list.map((r) => (
                <tr key={r.id} className="border-b">
                  <td className="px-2 py-2 tabular-nums">{r.voucher_no}</td>
                  <td className="px-2 py-2">{String(r.payment_date || "").slice(0, 10)}</td>
                  <td className="px-2 py-2">{r.payee_name}</td>
                  <td className="px-2 py-2">{r.store_name || "—"}</td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    ฿{Number(r.net_amount || 0).toLocaleString()}
                  </td>
                  <td className="px-2 py-2">
                    <div className="flex justify-center gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        title={tt("pmvPreviewTitle", "Preview")}
                        onClick={() => setPreviewId(r.id)}
                      >
                        <Eye className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        title={tt("pmvPrintThai", "Print Thai form")}
                        onClick={() => {
                          void openPaymentVoucherThaiPrint(r.id).then((res) => {
                            if (!res.ok) void appAlert(res.message || tt("processFail", "Failed"))
                          })
                        }}
                      >
                        <Printer className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        title={tt("pmvDownloadPdfPack", "Download attachment pack")}
                        onClick={() => {
                          void downloadPaymentVoucherPdfPack(
                            r.id,
                            r.voucher_no ? `${r.voucher_no}-pack.pdf` : undefined
                          ).then((res) => {
                            if (!res.ok) void appAlert(res.message || tt("processFail", "Failed"))
                          })
                        }}
                      >
                        <Download className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-destructive hover:text-destructive"
                        title={tt("pmvDelete", "Delete")}
                        disabled={deletingId === r.id}
                        onClick={() => void handleDelete(r)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </AdminTableScroll>

      <PaymentVoucherPreview
        open={previewId != null}
        voucherId={previewId}
        tt={tt}
        onOpenChange={(o) => {
          if (!o) setPreviewId(null)
        }}
      />
    </div>
  )
}
