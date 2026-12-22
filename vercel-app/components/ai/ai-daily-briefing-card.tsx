"use client"

import * as React from "react"
import { AlertTriangle, Check, Copy, Loader2, MessageSquare, RefreshCw, Sunrise } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { getAiDailyBriefing, type DailyBriefing } from "@/lib/ai-center-client"
import { describeAnomaly, type BriefingLang } from "@/lib/ai/daily-briefing-core"
import { cn } from "@/lib/utils"

function fmt(n: number): string {
  return Math.round(n).toLocaleString("en-US")
}

export function AiDailyBriefingCard({
  t,
  lang,
  store,
  onAsk,
}: {
  t: (k: string) => string
  lang: string
  store: string
  onAsk: (prompt: string) => void
}) {
  const briefingLang: BriefingLang = lang === "ko" || lang === "th" ? lang : "en"
  const [briefing, setBriefing] = React.useState<DailyBriefing | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState("")
  const [copied, setCopied] = React.useState(false)
  const [showStores, setShowStores] = React.useState(false)

  const load = React.useCallback(
    async (refresh = false) => {
      setLoading(true)
      setError("")
      try {
        const res = await getAiDailyBriefing({ store, lang: briefingLang, refresh })
        setBriefing(res.briefing)
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setLoading(false)
      }
    },
    [store, briefingLang]
  )

  React.useEffect(() => {
    void load(false)
  }, [load])

  const copyText = async () => {
    if (!briefing) return
    try {
      await navigator.clipboard.writeText(briefing.text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      /* 클립보드 권한 없음 */
    }
  }

  const askAboutAnomalies = () => {
    if (!briefing) return
    const items = briefing.anomalies
      .slice(0, 5)
      .map((a) => describeAnomaly(a, briefingLang))
      .join(", ")
    onAsk(
      t("aiCenterBriefingAskPrompt")
        .replace("{date}", briefing.date)
        .replace("{items}", items || t("aiCenterBriefingNoAnomaly"))
    )
  }

  const totals = briefing?.totals
  return (
    <Card className="border-amber-500/30 bg-amber-500/[0.03]">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-1.5 text-base">
              <Sunrise className="h-4 w-4 text-amber-600" />
              {t("aiCenterBriefingTitle")}
              {briefing ? <span className="text-sm font-normal text-muted-foreground">· {briefing.date}</span> : null}
            </CardTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">{t("aiCenterBriefingSub")}</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button type="button" size="sm" variant="outline" className="h-8 gap-1 text-xs" disabled={loading} onClick={() => void load(true)}>
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              {t("aiCenterBriefingRefresh")}
            </Button>
            <Button type="button" size="sm" variant="outline" className="h-8 gap-1 text-xs" disabled={!briefing} onClick={() => void copyText()}>
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? t("aiCenterBriefingCopied") : t("aiCenterBriefingCopy")}
            </Button>
            <Button type="button" size="sm" className="h-8 gap-1 text-xs" disabled={!briefing} onClick={askAboutAnomalies}>
              <MessageSquare className="h-3.5 w-3.5" />
              {t("aiCenterBriefingAsk")}
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {error ? <p className="text-xs text-red-600">{error}</p> : null}
        {!briefing && loading ? (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {t("loading")}
          </p>
        ) : null}
        {totals ? (
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            <div className="rounded-lg border bg-background px-2 py-1.5">
              <p className="text-[11px] text-muted-foreground">{t("aiCenterBriefingColSales")}</p>
              <p className="font-semibold tabular-nums">{fmt(totals.sales)} THB</p>
              {totals.changePct != null ? (
                <p className={cn("text-[11px] tabular-nums", totals.changePct < 0 ? "text-red-600" : "text-emerald-600")}>
                  {t("aiCenterBriefingColVsUsual")} {totals.changePct > 0 ? "+" : ""}
                  {totals.changePct}%
                </p>
              ) : null}
            </div>
            <div className="rounded-lg border bg-background px-2 py-1.5">
              <p className="text-[11px] text-muted-foreground">{t("aiCenterBriefingColAttendance")}</p>
              <p className="font-semibold tabular-nums">
                {totals.clockedIn}/{totals.scheduled}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {t("aiCenterBriefingColAbsent")} {totals.absent} · {t("aiCenterBriefingColLate")} {totals.late}
              </p>
            </div>
            <div className="rounded-lg border bg-background px-2 py-1.5">
              <p className="text-[11px] text-muted-foreground">{t("aiCenterBriefingColComplaints")}</p>
              <p className="font-semibold tabular-nums">{totals.openComplaints}</p>
            </div>
            <div className="rounded-lg border bg-background px-2 py-1.5">
              <p className="text-[11px] text-muted-foreground">{t("aiCenterBriefingColCloseMissing")}</p>
              <p className={cn("font-semibold tabular-nums", totals.closeMissing > 0 && "text-amber-700")}>{totals.closeMissing}</p>
            </div>
          </div>
        ) : null}
        {briefing ? (
          briefing.anomalies.length ? (
            <ul className="space-y-1">
              {briefing.anomalies.slice(0, 12).map((a, i) => (
                <li key={`${a.store}-${a.kind}-${i}`} className="flex items-start gap-1.5 text-xs">
                  <AlertTriangle
                    className={cn("mt-0.5 h-3.5 w-3.5 shrink-0", a.severity === "high" ? "text-red-600" : "text-amber-600")}
                  />
                  <span>{describeAnomaly(a, briefingLang)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-emerald-700">{t("aiCenterBriefingNoAnomaly")}</p>
          )
        ) : null}
        {briefing && briefing.stores.length > 1 ? (
          <div>
            <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setShowStores((v) => !v)}>
              {t("aiCenterBriefingStores")} ({briefing.stores.length})
            </Button>
            {showStores ? (
              <div className="mt-1 overflow-x-auto">
                <table className="w-full min-w-[560px] text-xs">
                  <thead className="text-muted-foreground">
                    <tr className="border-b">
                      <th className="py-1 text-left font-medium">Store</th>
                      <th className="py-1 text-right font-medium">{t("aiCenterBriefingColSales")}</th>
                      <th className="py-1 text-right font-medium">{t("aiCenterBriefingColVsUsual")}</th>
                      <th className="py-1 text-right font-medium">{t("aiCenterBriefingColAttendance")}</th>
                      <th className="py-1 text-right font-medium">{t("aiCenterBriefingColLate")}</th>
                      <th className="py-1 text-right font-medium">{t("aiCenterBriefingColComplaints")}</th>
                      <th className="py-1 text-right font-medium">{t("aiCenterBriefingColClose")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {briefing.stores.map((s) => (
                      <tr key={s.store} className="border-b last:border-0">
                        <td className="py-1">{s.store}</td>
                        <td className="py-1 text-right tabular-nums">{fmt(s.sales)}</td>
                        <td
                          className={cn(
                            "py-1 text-right tabular-nums",
                            s.changePct != null && s.changePct < 0 ? "text-red-600" : "text-muted-foreground"
                          )}
                        >
                          {s.changePct == null ? "—" : `${s.changePct > 0 ? "+" : ""}${s.changePct}%`}
                        </td>
                        <td className="py-1 text-right tabular-nums">
                          {s.clockedIn}/{s.scheduled}
                        </td>
                        <td className="py-1 text-right tabular-nums">{s.late}</td>
                        <td className="py-1 text-right tabular-nums">{s.openComplaints}</td>
                        <td className="py-1 text-right tabular-nums">
                          {s.closeMissing
                            ? t("aiCenterBriefingCloseMissing")
                            : s.closeDiff != null
                              ? `${s.closeDiff > 0 ? "+" : ""}${fmt(s.closeDiff)}`
                              : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
