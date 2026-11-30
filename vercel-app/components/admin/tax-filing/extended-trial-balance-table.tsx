"use client"

import * as React from "react"
import { AdminTableScroll } from "@/components/erp/admin-responsive-list"
import { Button } from "@/components/ui/button"
import { useLang } from "@/lib/lang-context"
import { useT } from "@/lib/i18n"
import {
  sectionLabelTh,
  type ExtendedTrialBalanceResult,
  type TrialBalanceSection,
} from "@/lib/tax-book-trial-extended"
import { ChevronDown, ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"

function money(n: number): string {
  if (!n) return ""
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function sectionI18nKey(section: TrialBalanceSection): string {
  switch (section) {
    case "assets":
      return "taxBooksSection_asset"
    case "liabilities":
      return "taxBooksSection_liability"
    case "equity":
      return "taxBooksSection_equity"
    case "revenue":
      return "taxBooksSection_revenue"
    case "expenses":
      return "taxBooksSection_expense"
    default:
      return "taxBooksSection_asset"
  }
}

export type ExtendedTrialLabels = {
  begin: string
  period: string
  end: string
  account: string
  accountName: string
  debit: string
  credit: string
  sectionTotal: string
  grandTotal: string
  balanced: string
  unbalanced: string
  expandAll: string
  collapseAll: string
  sectionLabel: (section: TrialBalanceSection) => string
}

export function useExtendedTrialLabels(): ExtendedTrialLabels {
  const { lang } = useLang()
  const t = useT(lang)
  const tt = React.useCallback(
    (key: string, fallback: string) => {
      const v = t(key)
      if (!v || v === key) return fallback
      return v
    },
    [t]
  )
  return React.useMemo(
    () => ({
      begin: tt("taxBooksTrialBegin", "Beginning"),
      period: tt("taxBooksTrialPeriod", "Period"),
      end: tt("taxBooksTrialEnd", "Ending"),
      account: tt("taxBooksAccount", "Account"),
      accountName: tt("taxBooksAccountName", "Account name"),
      debit: tt("taxBooksDebit", "Debit"),
      credit: tt("taxBooksCredit", "Credit"),
      sectionTotal: tt("taxBooksTrialSectionTotal", "Section total"),
      grandTotal: tt("taxBooksTrialGrandTotal", "Grand total"),
      balanced: tt("taxBooksTrialBalanced", "Balanced"),
      unbalanced: tt("taxBooksTrialUnbalanced", "Out of balance"),
      expandAll: tt("taxBooksTrialExpandAll", "Expand all"),
      collapseAll: tt("taxBooksTrialCollapseAll", "Collapse all"),
      sectionLabel: (section: TrialBalanceSection) => {
        const key = sectionI18nKey(section)
        const v = t(key)
        if (v && v !== key) return v
        return sectionLabelTh(section)
      },
    }),
    [t, tt]
  )
}

export function ExtendedTrialBalanceTable({
  data,
  empty,
  onAccountClick,
  labels: labelsProp,
}: {
  data: ExtendedTrialBalanceResult
  empty: string
  onAccountClick: (code: string) => void
  labels?: ExtendedTrialLabels
}) {
  const defaultLabels = useExtendedTrialLabels()
  const labels = labelsProp || defaultLabels
  const [open, setOpen] = React.useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {}
    for (const s of data.sections) init[s.section] = true
    return init
  })

  React.useEffect(() => {
    setOpen((prev) => {
      const next = { ...prev }
      for (const s of data.sections) {
        if (next[s.section] == null) next[s.section] = true
      }
      return next
    })
  }, [data.sections])

  if (!data.flatRows.length) return <p className="text-sm text-muted-foreground">{empty}</p>

  const toggle = (section: TrialBalanceSection) =>
    setOpen((p) => ({ ...p, [section]: !p[section] }))

  const setAll = (value: boolean) => {
    const next: Record<string, boolean> = {}
    for (const s of data.sections) next[s.section] = value
    setOpen(next)
  }

  const balBadge = (ok: boolean, diff: number, label: string) => (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
        ok ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"
      )}
    >
      {label}: {ok ? "Dr = Cr" : `Δ ${diff.toLocaleString("en-US", { minimumFractionDigits: 2 })}`}
      <span className="ml-1 opacity-80">({ok ? labels.balanced : labels.unbalanced})</span>
    </span>
  )

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {balBadge(data.balanceChecks.begin.balanced, data.balanceChecks.begin.diff, labels.begin)}
        {balBadge(data.balanceChecks.period.balanced, data.balanceChecks.period.diff, labels.period)}
        {balBadge(data.balanceChecks.end.balanced, data.balanceChecks.end.diff, labels.end)}
        <div className="ml-auto flex flex-wrap gap-1 no-print">
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setAll(true)}>
            {labels.expandAll}
          </Button>
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setAll(false)}>
            {labels.collapseAll}
          </Button>
        </div>
      </div>
      <AdminTableScroll lockViewport={false}>
        <table className="w-full min-w-[960px] text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th className="py-2 pr-2" rowSpan={2}>
                {labels.account}
              </th>
              <th className="py-2 pr-2" rowSpan={2}>
                {labels.accountName}
              </th>
              <th className="border-b px-1 py-1 text-center" colSpan={2}>
                {labels.begin}
              </th>
              <th className="border-b px-1 py-1 text-center" colSpan={2}>
                {labels.period}
              </th>
              <th className="border-b px-1 py-1 text-center" colSpan={2}>
                {labels.end}
              </th>
            </tr>
            <tr className="border-b text-muted-foreground">
              <th className="px-1 py-1 text-right">{labels.debit}</th>
              <th className="px-1 py-1 text-right">{labels.credit}</th>
              <th className="px-1 py-1 text-right">{labels.debit}</th>
              <th className="px-1 py-1 text-right">{labels.credit}</th>
              <th className="px-1 py-1 text-right">{labels.debit}</th>
              <th className="px-1 py-1 text-right">{labels.credit}</th>
            </tr>
          </thead>
          <tbody>
            {data.sections.map((block) => (
              <React.Fragment key={block.section}>
                <tr className="bg-muted/50">
                  <td colSpan={8} className="py-2 pr-2 font-semibold">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-1"
                      onClick={() => toggle(block.section)}
                    >
                      {open[block.section] ? (
                        <ChevronDown className="mr-1 h-4 w-4" />
                      ) : (
                        <ChevronRight className="mr-1 h-4 w-4" />
                      )}
                      {labels.sectionLabel(block.section)}
                    </Button>
                  </td>
                </tr>
                {open[block.section]
                  ? block.rows.map((r) => (
                      <tr key={r.accountCode} className="border-b">
                        <td className="py-1.5 pr-2">
                          <button
                            type="button"
                            className="text-left text-primary underline-offset-2 hover:underline"
                            onClick={() => onAccountClick(r.accountCode)}
                          >
                            {r.accountCode}
                          </button>
                        </td>
                        <td className="py-1.5 pr-2">{r.accountName || ""}</td>
                        <td className="px-1 py-1.5 text-right tabular-nums">{money(r.beginDebit)}</td>
                        <td className="px-1 py-1.5 text-right tabular-nums">{money(r.beginCredit)}</td>
                        <td className="px-1 py-1.5 text-right tabular-nums">{money(r.periodDebit)}</td>
                        <td className="px-1 py-1.5 text-right tabular-nums">{money(r.periodCredit)}</td>
                        <td className="px-1 py-1.5 text-right tabular-nums">{money(r.endDebit)}</td>
                        <td className="px-1 py-1.5 text-right tabular-nums">{money(r.endCredit)}</td>
                      </tr>
                    ))
                  : null}
                <tr className="border-b bg-muted/30 text-xs font-medium">
                  <td colSpan={2} className="py-1.5 pr-2">
                    {labels.sectionTotal} · {labels.sectionLabel(block.section)}
                  </td>
                  <td className="px-1 py-1.5 text-right tabular-nums">{money(block.totals.beginDebit)}</td>
                  <td className="px-1 py-1.5 text-right tabular-nums">{money(block.totals.beginCredit)}</td>
                  <td className="px-1 py-1.5 text-right tabular-nums">{money(block.totals.periodDebit)}</td>
                  <td className="px-1 py-1.5 text-right tabular-nums">{money(block.totals.periodCredit)}</td>
                  <td className="px-1 py-1.5 text-right tabular-nums">{money(block.totals.endDebit)}</td>
                  <td className="px-1 py-1.5 text-right tabular-nums">{money(block.totals.endCredit)}</td>
                </tr>
              </React.Fragment>
            ))}
            <tr className="border-t-2 font-semibold">
              <td colSpan={2} className="py-2 pr-2">
                {labels.grandTotal}
              </td>
              <td className="px-1 py-2 text-right tabular-nums">{money(data.grand.beginDebit)}</td>
              <td className="px-1 py-2 text-right tabular-nums">{money(data.grand.beginCredit)}</td>
              <td className="px-1 py-2 text-right tabular-nums">{money(data.grand.periodDebit)}</td>
              <td className="px-1 py-2 text-right tabular-nums">{money(data.grand.periodCredit)}</td>
              <td className="px-1 py-2 text-right tabular-nums">{money(data.grand.endDebit)}</td>
              <td className="px-1 py-2 text-right tabular-nums">{money(data.grand.endCredit)}</td>
            </tr>
          </tbody>
        </table>
      </AdminTableScroll>
    </div>
  )
}

export function buildExtendedTrialBalanceHtml(
  companyName: string,
  periodLabel: string,
  data: ExtendedTrialBalanceResult,
  labels?: Partial<ExtendedTrialLabels>
): string {
  const L = {
    begin: labels?.begin || "ยอดยกมา",
    period: labels?.period || "ยอดประจำงวด",
    end: labels?.end || "ยอดสะสม",
    account: labels?.account || "รหัส",
    accountName: labels?.accountName || "ชื่อบัญชี",
    debit: labels?.debit || "Dr",
    credit: labels?.credit || "Cr",
    sectionTotal: labels?.sectionTotal || "รวม",
    grandTotal: labels?.grandTotal || "รวมทั้งสิ้น",
    balanced: labels?.balanced || "สมดุล",
    unbalanced: labels?.unbalanced || "ไม่สมดุล",
    sectionLabel: labels?.sectionLabel || sectionLabelTh,
  }
  const esc = (s: string) =>
    String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
  const m = (n: number) =>
    n
      ? n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : ""
  const rows = data.sections
    .map((block) => {
      const head = `<tr class="sec"><td colspan="8"><b>${esc(L.sectionLabel(block.section))}</b></td></tr>`
      const body = block.rows
        .map(
          (r) =>
            `<tr><td>${esc(r.accountCode)}</td><td>${esc(r.accountName || "")}</td><td class="n">${m(r.beginDebit)}</td><td class="n">${m(r.beginCredit)}</td><td class="n">${m(r.periodDebit)}</td><td class="n">${m(r.periodCredit)}</td><td class="n">${m(r.endDebit)}</td><td class="n">${m(r.endCredit)}</td></tr>`
        )
        .join("")
      const tot = `<tr class="tot"><td colspan="2">${esc(L.sectionTotal)}</td><td class="n">${m(block.totals.beginDebit)}</td><td class="n">${m(block.totals.beginCredit)}</td><td class="n">${m(block.totals.periodDebit)}</td><td class="n">${m(block.totals.periodCredit)}</td><td class="n">${m(block.totals.endDebit)}</td><td class="n">${m(block.totals.endCredit)}</td></tr>`
      return head + body + tot
    })
    .join("")
  const g = data.grand
  const checks = data.balanceChecks
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>งบทดลอง</title>
<style>
body{font-family:Sarabun,Tahoma,sans-serif;font-size:11px}
h1,h2{text-align:center;margin:4px 0}
table{width:100%;border-collapse:collapse}
th,td{border:1px solid #333;padding:3px 4px}
.n{text-align:right}
.sec{background:#eee}
.tot{font-weight:600;background:#f7f7f7}
.warn{color:#b91c1c;font-weight:600}
.ok{color:#166534;font-weight:600}
</style></head><body>
<h1>${esc(companyName)}</h1>
<h2>งบทดลอง / Trial Balance</h2>
<p style="text-align:center">${esc(periodLabel)} · หน่วย: บาท</p>
<p>
<span class="${checks.begin.balanced ? "ok" : "warn"}">${esc(L.begin)} ${checks.begin.balanced ? esc(L.balanced) : esc(L.unbalanced) + " Δ " + m(Math.abs(checks.begin.diff))}</span> ·
<span class="${checks.period.balanced ? "ok" : "warn"}">${esc(L.period)} ${checks.period.balanced ? esc(L.balanced) : esc(L.unbalanced) + " Δ " + m(Math.abs(checks.period.diff))}</span> ·
<span class="${checks.end.balanced ? "ok" : "warn"}">${esc(L.end)} ${checks.end.balanced ? esc(L.balanced) : esc(L.unbalanced) + " Δ " + m(Math.abs(checks.end.diff))}</span>
</p>
<table>
<thead>
<tr><th rowspan="2">${esc(L.account)}</th><th rowspan="2">${esc(L.accountName)}</th><th colspan="2">${esc(L.begin)}</th><th colspan="2">${esc(L.period)}</th><th colspan="2">${esc(L.end)}</th></tr>
<tr><th>${esc(L.debit)}</th><th>${esc(L.credit)}</th><th>${esc(L.debit)}</th><th>${esc(L.credit)}</th><th>${esc(L.debit)}</th><th>${esc(L.credit)}</th></tr>
</thead>
<tbody>
${rows}
<tr class="tot"><td colspan="2">${esc(L.grandTotal)}</td><td class="n">${m(g.beginDebit)}</td><td class="n">${m(g.beginCredit)}</td><td class="n">${m(g.periodDebit)}</td><td class="n">${m(g.periodCredit)}</td><td class="n">${m(g.endDebit)}</td><td class="n">${m(g.endCredit)}</td></tr>
</tbody></table>
</body></html>`
}
