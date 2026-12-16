"use client"

import * as React from "react"
import { Pencil, Trash2 } from "lucide-react"
import { appAlert, appConfirm } from "@/lib/app-message"
import { useLang } from "@/lib/lang-context"
import { useT } from "@/lib/i18n"
import { TranslatedWithOriginal } from "@/components/erp/translated-with-original"
import {
  deleteEvaluationResult,
  getEvaluationDistinctStores,
  getEvaluationHistory,
  translateTexts,
} from "@/lib/api-client"
import { bangkokDateYmd, bangkokFirstOfMonthMonthsAgo } from "@/lib/bangkok-date"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { ADMIN_TABLE_SCROLL_PANEL_CN } from "@/lib/admin-ui-standards"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"

export interface EmployeeEvalListTabProps {
  stores: string[]
  /** 있으면 행에서 「이 평가 수정」으로 직원 평가 탭에 기존 건 불러오기 */
  onEditInEvalTab?: (row: EvalHistoryRow) => void
}

interface EvalHistoryRow {
  id: string
  date: string
  store: string
  employeeName: string
  evaluator: string
  finalGrade: string
  totalScore: string
  memo: string
  jsonData?: string
}

function formatEvalHistoryScore(raw: string): string {
  const s = String(raw || "").trim()
  if (!s) return ""
  const n = Number(s)
  if (!Number.isFinite(n)) return s
  return n.toFixed(2)
}

export function EmployeeEvalListTab({ stores, onEditInEvalTab }: EmployeeEvalListTabProps) {
  const { lang } = useLang()
  const t = useT(lang)

  /** 기본: 방콕 기준 최근 24개월(이번 달만이면 오래된 평가 매장이 목록에서 안 보이는 문제 방지) */
  const firstDay = bangkokFirstOfMonthMonthsAgo(24)
  const todayStr = bangkokDateYmd()

  const [type, setType] = React.useState("all")
  const [start, setStart] = React.useState(firstDay)
  const [end, setEnd] = React.useState(todayStr)
  const [storeFilter, setStoreFilter] = React.useState("All")
  const [employeeFilter, setEmployeeFilter] = React.useState("All")
  const [evaluatorFilter, setEvaluatorFilter] = React.useState("All")
  const [list, setList] = React.useState<EvalHistoryRow[]>([])
  const [loading, setLoading] = React.useState(false)
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [detailRow, setDetailRow] = React.useState<EvalHistoryRow | null>(null)
  const [employeeOptions, setEmployeeOptions] = React.useState<string[]>([])
  const [evaluatorOptions, setEvaluatorOptions] = React.useState<string[]>([])
  const [transMap, setTransMap] = React.useState<Record<string, string>>({})
  const [storesFromEvalDb, setStoresFromEvalDb] = React.useState<string[]>([])
  const [deletingId, setDeletingId] = React.useState<string | null>(null)

  React.useEffect(() => {
    let cancelled = false
    void getEvaluationDistinctStores()
      .then((r) => {
        if (!cancelled && Array.isArray(r?.stores)) setStoresFromEvalDb(r.stores)
      })
      .catch(() => {
        if (!cancelled) setStoresFromEvalDb([])
      })
    return () => {
      cancelled = true
    }
  }, [])

  const storeOptionsForList = React.useMemo(() => {
    const seen = new Set<string>()
    const out: string[] = []
    for (const s of [...stores, ...storesFromEvalDb]) {
      const t = String(s || "").trim()
      if (!t || seen.has(t)) continue
      seen.add(t)
      out.push(t)
    }
    return out.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }))
  }, [stores, storesFromEvalDb])

  const loadHistory = React.useCallback(async () => {
    setLoading(true)
    try {
      const data = await getEvaluationHistory({
        type,
        start,
        end,
        store: storeFilter !== "All" ? storeFilter : undefined,
        employee:
          employeeFilter !== "All" && employeeFilter
            ? employeeFilter
            : undefined,
        evaluator:
          evaluatorFilter !== "All" && evaluatorFilter
            ? evaluatorFilter
            : undefined,
      })
      setList(Array.isArray(data) ? data : [])

      if (Array.isArray(data) && data.length > 0) {
        const empSet = new Set<string>()
        const evalSet = new Set<string>()
        for (const r of data) {
          if (r.employeeName) empSet.add(r.employeeName)
          if (r.evaluator) evalSet.add(r.evaluator)
        }
        setEmployeeOptions(Array.from(empSet).sort())
        setEvaluatorOptions(Array.from(evalSet).sort())
      } else {
        setEmployeeOptions([])
        setEvaluatorOptions([])
      }
    } catch {
      setList([])
      setEmployeeOptions([])
      setEvaluatorOptions([])
    } finally {
      setLoading(false)
    }
  }, [type, start, end, storeFilter, employeeFilter, evaluatorFilter])

  const openDetail = (row: EvalHistoryRow) => {
    setDetailRow(row)
    setDetailOpen(true)
  }

  const handleDelete = async (r: EvalHistoryRow) => {
    if (
      !(await appConfirm(
        t("eval_confirm_delete") || t("msg_delete_confirm_check_item") || "삭제하시겠습니까?"
      ))
    )
      return
    setDeletingId(r.id)
    try {
      await deleteEvaluationResult({ id: r.id })
      if (detailRow?.id === r.id) {
        setDetailOpen(false)
        setDetailRow(null)
      }
      await appAlert(t("msg_delete_ok") || "삭제되었습니다.")
      await loadHistory()
    } catch (e) {
      console.error(e)
      await appAlert(
        e instanceof Error ? e.message : t("msg_delete_fail") || "삭제 실패"
      )
    } finally {
      setDeletingId(null)
    }
  }

  React.useEffect(() => {
    if (lang === "ko") {
      setTransMap({})
      return
    }
    const texts: string[] = []
    if (detailRow) {
      if (detailRow.memo && detailRow.memo.trim()) texts.push(detailRow.memo.trim())
      if (detailRow.jsonData) {
        try {
          const data = typeof detailRow.jsonData === "string" ? JSON.parse(detailRow.jsonData) : detailRow.jsonData
          if (data?.sections) {
            for (const key of ["menu", "cost", "hygiene", "attitude", "service", "manager"]) {
              const arr = data.sections[key]
              if (Array.isArray(arr)) {
                for (const item of arr) {
                  const n = String(item?.notes || "").trim()
                  if (n) texts.push(n)
                }
              }
            }
          }
          if (data?.incidents) {
            for (const inc of data.incidents) {
              const t = String(inc?.type || "").trim()
              const d = String(inc?.details || "").trim()
              if (t) texts.push(t)
              if (d) texts.push(d)
            }
          }
        } catch {
          //
        }
      }
    }
    for (const r of list) {
      const m = (r.memo || "").trim()
      if (m && m.length > 3) texts.push(m)
    }
    const unique = [...new Set(texts)].slice(0, 80)
    if (unique.length === 0) {
      setTransMap({})
      return
    }
    let cancelled = false
    translateTexts(unique, lang).then((translated) => {
      if (cancelled) return
      const map: Record<string, string> = {}
      unique.forEach((txt, i) => {
        map[txt] = translated[i] ?? txt
      })
      setTransMap(map)
    }).catch(() => setTransMap({}))
    return () => { cancelled = true }
  }, [detailRow, list, lang])

  const getTrans = (text: string) => (text && transMap[text]) || text || ""

  const mainTitleMap: Record<string, string> = {
    메뉴숙련: t("eval_main_menu"),
    원가정확도: t("eval_main_cost"),
    위생: t("eval_main_hygiene"),
    태도: t("eval_main_attitude"),
    서비스: t("eval_section_service"),
    매니저: t("eval_section_manager"),
    Manager: t("eval_section_manager"),
    리더십: t("eval_section_leadership"),
  }
  const getMainTitle = (main: string) => mainTitleMap[main] || getTrans(main) || main

  const detailBody = React.useMemo(() => {
    if (!detailRow?.jsonData) return null
    try {
      const data =
        typeof detailRow.jsonData === "string"
          ? JSON.parse(detailRow.jsonData)
          : detailRow.jsonData
      if (!data?.sections) return null

      const sectionKeys = ["menu", "cost", "hygiene", "attitude", "service", "manager"]
      const rows: { main: string; name: string; score: string; notes: string }[] =
        []
      for (const key of sectionKeys) {
        const arr = data.sections[key]
        if (!arr?.length) continue
        for (const item of arr) {
          rows.push({
            main: String(item.main || ""),
            name: String(item.name || item.sub || ""),
            score: String(item.score || ""),
            notes: String(item.notes || ""),
          })
        }
      }
      const ts = data.totalScore
      const tsStr =
        ts != null && ts !== "" ? formatEvalHistoryScore(String(ts)) : ""
      return { totalScore: tsStr, rows }
    } catch {
      return null
    }
  }, [detailRow?.jsonData])

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-card p-4">
        <h6 className="mb-3 border-b pb-2 text-sm font-bold">
          {t("eval_list_title")}
        </h6>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t("eval_list_type")}
            </label>
            <Select value={type} onValueChange={setType}>
              <SelectTrigger className="h-8 w-[130px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("eval_list_type_all")}</SelectItem>
                <SelectItem value="kitchen">
                  {t("eval_list_type_kitchen")}
                </SelectItem>
                <SelectItem value="service">
                  {t("eval_list_type_service")}
                </SelectItem>
                <SelectItem value="manager">
                  {t("eval_list_type_manager")}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t("eval_list_start")}
            </label>
            <Input
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value)}
              className="h-8 w-[130px] text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t("eval_list_end")}
            </label>
            <Input
              type="date"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
              className="h-8 w-[130px] text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t("emp_label_store")}
            </label>
            <Select
              value={storeFilter}
              onValueChange={setStoreFilter}
            >
              <SelectTrigger className="h-8 w-[120px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="All">{t("all")}</SelectItem>
                {storeOptionsForList.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t("label_employee")}
            </label>
            <Select
              value={employeeFilter}
              onValueChange={setEmployeeFilter}
            >
              <SelectTrigger className="h-8 w-[120px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="All">{t("all")}</SelectItem>
                {employeeOptions.map((name) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t("eval_list_evaluator")}
            </label>
            <Select
              value={evaluatorFilter}
              onValueChange={setEvaluatorFilter}
            >
              <SelectTrigger className="h-8 w-[120px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="All">{t("all")}</SelectItem>
                {evaluatorOptions.map((name) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={loadHistory}
            disabled={loading}
            className="h-8"
          >
            {t("btn_query_go")}
          </Button>
        </div>
      </div>

      <div className={`${ADMIN_TABLE_SCROLL_PANEL_CN} rounded-lg border border-border bg-card`}>
          <table className="w-full text-xs">
            <thead>
              <tr className="sticky top-0 z-10 border-b bg-[#1E293B] text-white">
                <th className="px-3 py-2.5 text-center font-semibold whitespace-nowrap">
                  {t("eval_list_th_date")}
                </th>
                <th className="px-3 py-2.5 text-center font-semibold whitespace-nowrap">
                  {t("emp_label_store")}
                </th>
                <th className="px-3 py-2.5 text-center font-semibold whitespace-nowrap">
                  {t("eval_list_th_employee")}
                </th>
                <th className="px-3 py-2.5 text-center font-semibold whitespace-nowrap">
                  {t("label_evaluator")}
                </th>
                <th className="px-3 py-2.5 text-center font-semibold whitespace-nowrap">
                  {t("eval_list_th_score")}
                </th>
                <th className="px-3 py-2.5 text-center font-semibold whitespace-nowrap">
                  {t("eval_list_th_grade")}
                </th>
                <th className="px-3 py-2.5 text-center font-semibold">
                  {t("eval_list_th_memo")}
                </th>
                <th className="min-w-[160px] px-3 py-2.5 text-center font-semibold whitespace-nowrap">
                  {onEditInEvalTab ? `${t("eval_list_open_for_edit")} / ` : ""}
                  {t("eval_list_btn_view")} / {t("delete")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center">
                    ⏳ {t("eval_list_loading")}
                  </td>
                </tr>
              ) : list.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-muted-foreground">
                    {t("eval_list_no_data")}
                  </td>
                </tr>
              ) : (
                list.map((r) => {
                  return (
                    <tr
                      key={r.id}
                      className="hover:bg-primary/5 transition-colors"
                    >
                      <td className="px-3 py-2.5 text-center text-card-foreground">
                        {r.date}
                      </td>
                      <td className="px-3 py-2.5 text-center font-medium text-card-foreground">
                        {r.store}
                      </td>
                      <td className="px-3 py-2.5 text-center text-card-foreground">
                        {r.employeeName}
                      </td>
                      <td className="px-3 py-2.5 text-center text-card-foreground">
                        {r.evaluator}
                      </td>
                      <td className="px-3 py-2.5 text-center text-card-foreground">
                        {formatEvalHistoryScore(r.totalScore) || "-"}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <span className="inline-flex rounded px-1.5 py-0.5 text-[10px] font-semibold bg-primary/20 text-primary">
                          {r.finalGrade || "-"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-left text-muted-foreground max-w-[220px]">
                        <TranslatedWithOriginal
                          original={r.memo || ""}
                          translated={getTrans(r.memo || "") || r.memo}
                          empty="-"
                        />
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <div className="flex flex-wrap items-center justify-center gap-1">
                          {onEditInEvalTab ? (
                            <button
                              type="button"
                              onClick={() => onEditInEvalTab(r)}
                              disabled={deletingId === r.id || loading}
                              className="inline-flex items-center justify-center gap-0.5 rounded border border-border bg-transparent px-2 py-1 text-xs font-medium text-foreground hover:bg-muted/60 disabled:opacity-50"
                              title={t("eval_list_open_for_edit")}
                            >
                              <Pencil className="h-3 w-3" aria-hidden />
                              {t("eval_list_open_for_edit")}
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => openDetail(r)}
                            disabled={deletingId === r.id}
                            className="rounded border border-primary bg-transparent px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10 disabled:opacity-50"
                          >
                            {t("eval_list_btn_view")}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(r)}
                            disabled={deletingId === r.id || loading}
                            className="inline-flex items-center justify-center rounded border border-destructive/60 bg-transparent p-1.5 text-destructive hover:bg-destructive/10 disabled:opacity-50"
                            title={t("delete")}
                            aria-label={t("delete")}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        {!loading && list.length > 0 && (
          <p className="border-t px-3 py-2 text-xs text-muted-foreground">
            {list.length}
            {t("eval_list_count")}
          </p>
        )}
      </div>

      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle className="text-sm">
              {detailRow
                ? `${detailRow.store} / ${detailRow.employeeName} (${detailRow.date})`
                : ""}
            </DialogTitle>
          </DialogHeader>
          {detailRow && (
            <>
              <div className="text-muted-foreground text-xs mb-2">
                {t("label_evaluator")}: <strong>{detailRow.evaluator || "-"}</strong> |
                {t("eval_list_th_grade")}:{" "}
                <span className="rounded bg-primary/20 px-1 font-semibold text-primary">
                  {detailRow.finalGrade || "-"}
                </span>{" "}
                | {t("eval_list_th_score")}:{" "}
                {formatEvalHistoryScore(detailRow.totalScore) || "-"}
              </div>
              <div className="mb-3 rounded bg-muted/50 p-2 text-xs">
                {detailRow.memo ? (
                  <TranslatedWithOriginal
                    original={detailRow.memo}
                    translated={getTrans(detailRow.memo) || detailRow.memo}
                    preserveWhitespace
                  />
                ) : (
                  t("eval_none")
                )}
              </div>
              <div className="flex-1 overflow-auto">
                {detailBody ? (
                  <>
                    <p className="mb-2 text-xs font-bold">
                      {t("eval_detail_total")}: {detailBody.totalScore ?? "-"}
                    </p>
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="border-b bg-muted/50">
                          <th className="px-2 py-1.5 text-left">{t("eval_cat_main")}</th>
                          <th className="px-2 py-1.5 text-left">{t("eval_item")}</th>
                          <th className="px-2 py-1.5 text-center">{t("eval_list_th_score")}</th>
                          <th className="px-2 py-1.5 text-left">{t("eval_remarks")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detailBody.rows.map((row, i) => (
                          <tr key={i} className="border-b">
                            <td className="px-2 py-1.5">{getMainTitle(row.main)}</td>
                            <td className="px-2 py-1.5">{row.name}</td>
                            <td className="px-2 py-1.5 text-center">
                              {row.score}
                            </td>
                            <td className="px-2 py-1.5 text-muted-foreground">
                              <TranslatedWithOriginal
                                original={row.notes}
                                translated={getTrans(row.notes) || row.notes}
                                empty="-"
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {t("eval_no_detail")}
                  </p>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
