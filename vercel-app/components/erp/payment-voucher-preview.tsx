"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import {
  downloadPaymentVoucherPdfPack,
  getPaymentVoucher,
  getPaymentVoucherHtml,
  openPaymentVoucherThaiPrint,
  updatePaymentVoucher,
  type PaymentVoucherDetailClient,
} from "@/lib/api-client"
import { appAlert } from "@/lib/app-message"
import { Download, Printer } from "lucide-react"

type Tt = (key: string, fallback: string) => string

export type PaymentVoucherPreviewProps = {
  open: boolean
  voucherId: number | null
  tt: Tt
  onOpenChange: (open: boolean) => void
  onUpdated?: (v: PaymentVoucherDetailClient) => void
}

export function PaymentVoucherPreview({
  open,
  voucherId,
  tt,
  onOpenChange,
  onUpdated,
}: PaymentVoucherPreviewProps) {
  const [loading, setLoading] = React.useState(false)
  const [html, setHtml] = React.useState("")
  const [detail, setDetail] = React.useState<PaymentVoucherDetailClient | null>(null)
  const [description, setDescription] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const [pdfBusy, setPdfBusy] = React.useState(false)
  const iframeRef = React.useRef<HTMLIFrameElement>(null)

  const load = React.useCallback(async (id: number) => {
    setLoading(true)
    try {
      const [jsonRes, htmlRes] = await Promise.all([
        getPaymentVoucher(id),
        getPaymentVoucherHtml(id),
      ])
      if (jsonRes.success && jsonRes.voucher) {
        setDetail(jsonRes.voucher)
        setDescription(jsonRes.voucher.description || "")
      }
      if (htmlRes.success && htmlRes.html) setHtml(htmlRes.html)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    if (open && voucherId) void load(voucherId)
    if (!open) {
      setHtml("")
      setDetail(null)
    }
  }, [open, voucherId, load])

  const handlePrint = () => {
    const win = iframeRef.current?.contentWindow
    if (win) {
      win.focus()
      win.print()
      return
    }
    if (!voucherId) return
    void openPaymentVoucherThaiPrint(voucherId).then((r) => {
      if (!r.ok) void appAlert(r.message || tt("processFail", "Failed"))
    })
  }

  const handleSaveDesc = async () => {
    if (!voucherId || !detail) return
    setSaving(true)
    try {
      const res = await updatePaymentVoucher(voucherId, { description })
      if (res.success && res.voucher) {
        setDetail(res.voucher)
        onUpdated?.(res.voucher)
        await load(voucherId)
      }
    } finally {
      setSaving(false)
    }
  }

  const handleDownloadPdf = async () => {
    if (!voucherId) return
    setPdfBusy(true)
    try {
      const r = await downloadPaymentVoucherPdfPack(
        voucherId,
        detail?.voucher_no ? `${detail.voucher_no}-pack.pdf` : undefined
      )
      if (!r.ok) void appAlert(r.message || tt("processFail", "Failed"))
    } finally {
      setPdfBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] w-[min(960px,96vw)] max-w-[960px] flex-col gap-3 overflow-hidden">
        <DialogHeader>
          <DialogTitle>
            {tt("pmvPreviewTitle", "Payment Voucher Preview")}
            {detail?.voucher_no ? ` · ${detail.voucher_no}` : ""}
          </DialogTitle>
        </DialogHeader>
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[200px] flex-1">
            <label className="mb-1 block text-xs text-muted-foreground">
              {tt("pmvDescription", "Description (editable)")}
            </label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              className="text-sm"
            />
          </div>
          <Button size="sm" variant="outline" disabled={saving || !voucherId} onClick={() => void handleSaveDesc()}>
            {saving ? tt("loading", "...") : tt("save", "Save")}
          </Button>
          <Button size="sm" variant="outline" disabled={!html && !voucherId} onClick={handlePrint}>
            <Printer className="mr-1 h-4 w-4" />
            {tt("pmvPrintThai", "Print Thai form")}
          </Button>
          <Button size="sm" disabled={!voucherId || pdfBusy} onClick={() => void handleDownloadPdf()}>
            <Download className="mr-1 h-4 w-4" />
            {tt("pmvDownloadPdfPack", "Download attachment pack (EN cover)")}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {tt(
            "pmvPrintHint",
            "Thai official form: Print (Save as PDF in the print dialog). PDF button = English cover + attachments only."
          )}
        </p>
        {detail ? (
          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div>
              <span className="text-muted-foreground">{tt("pmvPayee", "Payee")}: </span>
              {detail.payee_name}
            </div>
            <div>
              <span className="text-muted-foreground">{tt("date", "Date")}: </span>
              {String(detail.payment_date || "").slice(0, 10)}
            </div>
            <div>
              <span className="text-muted-foreground">{tt("pmvNetPay", "Net")}: </span>
              ฿{Number(detail.net_amount || 0).toLocaleString()}
            </div>
            <div>
              <span className={detail.balanced ? "text-emerald-700" : "text-destructive"}>
                {detail.balanced ? "Dr. = Cr." : "Dr. ≠ Cr."}
              </span>
            </div>
          </div>
        ) : null}
        <div className="min-h-0 flex-1 overflow-hidden rounded-md border bg-white">
          {loading ? (
            <p className="p-4 text-sm text-muted-foreground">{tt("loading", "Loading...")}</p>
          ) : (
            <iframe
              ref={iframeRef}
              title="payment-voucher-preview"
              className="h-[min(60vh,640px)] w-full border-0"
              srcDoc={html}
            />
          )}
        </div>
        {detail?.lines?.length ? (
          <div className="max-h-40 overflow-auto rounded-md border text-xs">
            <table className="w-full">
              <thead>
                <tr className="border-b bg-muted/40">
                  <th className="px-2 py-1 text-left">{tt("pmvSourceDoc", "Source Doc")}</th>
                  <th className="px-2 py-1 text-right">{tt("amount", "Amount")}</th>
                  <th className="px-2 py-1 text-right">{tt("pmvVat", "Input VAT")}</th>
                  <th className="px-2 py-1 text-right">{tt("pmvWht", "WHT")}</th>
                  <th className="px-2 py-1 text-right">{tt("pmvNetPay", "Net")}</th>
                </tr>
              </thead>
              <tbody>
                {detail.lines.map((l) => (
                  <tr key={`${l.expenseAccrualId}-${l.sourceDocumentNo}`} className="border-b">
                    <td className="px-2 py-1">{l.sourceDocumentNo || "—"}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{l.amount.toLocaleString()}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{l.vatAmount.toLocaleString()}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{l.whtAmount.toLocaleString()}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{l.netPayAmount.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
