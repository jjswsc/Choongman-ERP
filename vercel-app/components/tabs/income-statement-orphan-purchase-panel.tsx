"use client"

import * as React from "react"
import Link from "next/link"
import { AlertTriangle, ChevronDown, ChevronRight, ExternalLink } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useT } from "@/lib/i18n"
import { useLang } from "@/lib/lang-context"
import {
  getPlOrphanPurchasePayments,
  type PlOrphanPurchasePaymentRow,
  type PlOrphanPurchasePaymentsData,
} from "@/lib/api-client"
import { getBangkokMonthRange } from "@/lib/bangkok-time"
import { formatBahtInteger as formatBath } from "@/lib/financial-amount-format"
import {
  buildOrphanPurchasePaymentBankHref,
  buildOrphanPurchasePaymentInboundHref,
} from "@/lib/income-statement-purchase-drill-nav"
import { PL_ORPHAN_PURCHASE_CUTOFF_YM } from "@/lib/accounting-pl-orphan-purchase-payment"
import { isHeadOfficeLikeStoreName } from "@/lib/internal-outbound"
import { isOfficeStore } from "@/lib/permissions"

/** 클라이언트용 HQ 판정 (accounting-reports-shared 는 server-only 경로를 끌어와 사용 금지) */
function isHqAccountingStoreFilter(store: string): boolean {
  const s = String(store || "").trim()
  if (!s) return false
  return isOfficeStore(s) || isHeadOfficeLikeStoreName(s) || s.startsWith("Office-")
}

function suggestLabel(
  t: (k: string) => string,
  suggest: PlOrphanPurchasePaymentRow["suggest"]
): string {
  if (suggest === "expense") return t("pL_orphanSuggestExpense")
  if (suggest === "inbound") return t("pL_orphanSuggestInbound")
  return t("pL_orphanSuggestReview")
}

type Props = {
  yearMonthStart: string
  yearMonthEnd: string
  storeFilter: string
  /** 손익 조회가 끝난 뒤에만 로드 */
  enabled: boolean
}

export function IncomeStatementOrphanPurchasePanel({
  yearMonthStart,
  yearMonthEnd,
  storeFilter,
  enabled,
}: Props) {
  const t = useT(useLang().lang)
  const [open, setOpen] = React.useState(false)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [summary, setSummary] = React.useState<PlOrphanPurchasePaymentsData | null>(null)
  const [rows, setRows] = React.useState<PlOrphanPurchasePaymentRow[] | null>(null)

  const isHQ = isHqAccountingStoreFilter(storeFilter)
  const endBeforeCutoff = yearMonthEnd < PL_ORPHAN_PURCHASE_CUTOFF_YM

  React.useEffect(() => {
    setSummary(null)
    setRows(null)
    setError(null)
    setOpen(false)
  }, [yearMonthStart, yearMonthEnd, storeFilter])

  React.useEffect(() => {
    if (!enabled || isHQ || endBeforeCutoff) return
    let cancelled = false
    setLoading(true)
    setError(null)
    getPlOrphanPurchasePayments({
      yearMonthStart,
      yearMonthEnd,
      storeFilter,
      summary: true,
    })
      .then((data) => {
        if (cancelled) return
        setSummary(data)
      })
      .catch((e) => {
        if (cancelled) return
        setError(String(e?.message || e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [enabled, isHQ, endBeforeCutoff, yearMonthStart, yearMonthEnd, storeFilter])

  const loadDetails = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await getPlOrphanPurchasePayments({
        yearMonthStart,
        yearMonthEnd,
        storeFilter,
        summary: false,
      })
      setSummary(data)
      setRows(data.rows || [])
    } catch (e) {
      setError(String((e as Error)?.message || e))
    } finally {
      setLoading(false)
    }
  }, [yearMonthStart, yearMonthEnd, storeFilter])

  const onToggle = async () => {
    const next = !open
    setOpen(next)
    if (next && rows == null) await loadDetails()
  }

  if (isHQ || endBeforeCutoff) return null
  if (!enabled) return null
  if (!loading && !error && summary && (!summary.applicable || summary.count === 0) && !open) {
    return null
  }

  const count = summary?.count ?? 0
  const totalNet = summary?.totalNet ?? 0
  const startStr =
    summary?.startStr || getBangkokMonthRange(yearMonthStart).startStr
  const endStr = summary?.endStr || getBangkokMonthRange(yearMonthEnd).endStr

  return (
    <div className="mb-3 rounded-md border border-amber-300/80 bg-amber-50/90 text-amber-950">
      <button
        type="button"
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium"
        onClick={() => void onToggle()}
        disabled={loading && !summary}
      >
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden />
        <span className="flex-1">
          {loading && !summary
            ? t("pL_orphanLoading")
            : t("pL_orphanBadge")
                .replace("{{count}}", String(count))
                .replace("{{amount}}", formatBath(totalNet))}
        </span>
        {open ? (
          <ChevronDown className="h-4 w-4 shrink-0 opacity-70" />
        ) : (
          <ChevronRight className="h-4 w-4 shrink-0 opacity-70" />
        )}
      </button>
      {open && (
        <div className="space-y-2 border-t border-amber-200 px-3 py-2 text-xs">
          <p className="text-amber-900/90">{t("pL_orphanHint")}</p>
          {error ? <p className="text-destructive">{error}</p> : null}
          {loading && rows == null ? <p className="text-muted-foreground">{t("pL_orphanLoading")}</p> : null}
          {rows && rows.length === 0 ? (
            <p className="text-muted-foreground">{t("pL_orphanEmpty")}</p>
          ) : null}
          {rows && rows.length > 0 ? (
            <div className="max-h-72 overflow-auto rounded border border-amber-200/80 bg-white/70">
              <table className="w-full text-left text-[11px]">
                <thead className="sticky top-0 bg-amber-100/90">
                  <tr>
                    <th className="px-2 py-1 font-medium">{t("pL_orphanColDate")}</th>
                    <th className="px-2 py-1 font-medium">{t("pL_orphanColVendor")}</th>
                    <th className="px-2 py-1 font-medium text-right">{t("pL_orphanColAmount")}</th>
                    <th className="px-2 py-1 font-medium">{t("pL_orphanColSuggest")}</th>
                    <th className="px-2 py-1 font-medium">{t("pL_orphanColActions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.bankId} className="border-t border-amber-100 align-top">
                      <td className="px-2 py-1 whitespace-nowrap">
                        <div>{r.plDate}</div>
                        <div className="text-muted-foreground">{r.store || "—"}</div>
                      </td>
                      <td className="px-2 py-1">
                        <div className="font-medium">{r.vendorLabel}</div>
                        {r.sameVendorHasExpense ? (
                          <div className="text-amber-800">{t("pL_orphanSameVendorExpense")}</div>
                        ) : null}
                        {r.memo ? (
                          <div className="mt-0.5 line-clamp-2 text-muted-foreground">{r.memo}</div>
                        ) : null}
                      </td>
                      <td className="px-2 py-1 text-right font-mono whitespace-nowrap">
                        {formatBath(r.netAmount)}
                      </td>
                      <td className="px-2 py-1">{suggestLabel(t, r.suggest)}</td>
                      <td className="px-2 py-1 space-y-1">
                        <Link
                          href={buildOrphanPurchasePaymentBankHref({
                            startStr,
                            endStr,
                            storeFilter,
                            vendorKey: r.vendorKey,
                            bankId: r.bankId,
                          })}
                          className="inline-flex items-center gap-0.5 text-primary underline-offset-2 hover:underline"
                        >
                          {t("pL_orphanOpenBank")}
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                        {r.suggest === "inbound" ? (
                          <div>
                            <Link
                              href={buildOrphanPurchasePaymentInboundHref({
                                startStr: r.plDate,
                                endStr: r.plDate,
                                storeFilter: r.store || storeFilter,
                                vendorLabel: r.vendorLabel,
                              })}
                              className="inline-flex items-center gap-0.5 text-primary underline-offset-2 hover:underline"
                            >
                              {t("pL_orphanOpenInbound")}
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button asChild variant="outline" size="sm" className="h-8 text-xs">
              <Link
                href={buildOrphanPurchasePaymentBankHref({
                  startStr,
                  endStr,
                  storeFilter,
                })}
              >
                {t("pL_orphanOpenAllInBank")}
              </Link>
            </Button>
            {rows == null && !loading ? (
              <Button type="button" variant="ghost" size="sm" className="h-8 text-xs" onClick={() => void loadDetails()}>
                {t("pL_orphanLoadDetails")}
              </Button>
            ) : null}
          </div>
        </div>
      )}
    </div>
  )
}
