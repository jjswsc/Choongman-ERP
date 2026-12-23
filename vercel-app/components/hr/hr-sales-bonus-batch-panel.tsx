"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import {
  Calculator,
  Download,
  Loader2,
  Save,
  Send,
  BookOpen,
  Banknote,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import { AdminTableScroll } from "@/components/erp/admin-responsive-list"
import { useLang } from "@/lib/lang-context"
import { useT } from "@/lib/i18n"
import { useStoreList } from "@/lib/use-store-list"
import { getBangkokTodayDateString } from "@/lib/bangkok-time"
import { useAuth } from "@/lib/auth-context"
import { useAppBrandConfig } from "@/components/app-brand-provider"
import { filterSalesBonusStoreOptions } from "@/lib/sales-bonus/store-scope"
import { appAlert, appConfirm } from "@/lib/app-message"
import {
  approveSalesBonusBatch,
  getSalesBonusBatch,
  listSalesBonusBatches,
  markSalesBonusBatchPaid,
  saveSalesBonusBatchDraft,
  submitSalesBonusBatch,
  type SalesBonusBatchDto,
  type SalesBonusLineDto,
} from "@/lib/api-client/hr-sales-bonus"
import { executeExpensePayment, getBankAccounts, type BankAccount } from "@/lib/api-client"
import { findBankAccountForStore, formatBankAccountLabel } from "@/lib/bank-account-display"
import { shiftYearMonth } from "@/lib/payroll-utils"
import { lastDayOfMonthYmd, ymdForDayOfMonth } from "@/lib/payroll-cycle"
import { cn } from "@/lib/utils"

const ALL_STORES = "__all__"

function currentMonthYm(): string {
  return getBangkokTodayDateString().slice(0, 7)
}

function defaultPayDateForSalesMonth(salesMonth: string): string {
  const next = shiftYearMonth(salesMonth, 1)
  return next ? ymdForDayOfMonth(next, 5) : ""
}

function fmtBaht(n: number): string {
  return Math.round(n || 0).toLocaleString("en-US")
}

function lineAmount(l: SalesBonusLineDto): number {
  if (l.edited_amount != null && Number.isFinite(Number(l.edited_amount))) {
    return Math.max(0, Number(l.edited_amount) || 0)
  }
  return Math.max(0, Number(l.final_amount) || 0)
}

function statusBadge(status: string, t: (k: string) => string) {
  const map: Record<string, string> = {
    draft: t("hrSalesBonus_status_draft") || "draft",
    submitted: t("hrSalesBonus_status_submitted") || "submitted",
    approved: t("hrSalesBonus_status_approved") || "approved",
    paid: t("hrSalesBonus_status_paid") || "paid",
    void: t("hrSalesBonus_status_void") || "void",
  }
  return map[status] || status
}

export function HrSalesBonusBatchPanel() {
  const { lang } = useLang()
  const t = useT(lang)
  const tt = (key: string, fallback: string) => {
    const v = t(key)
    return !v || v === key ? fallback : v
  }
  const { auth } = useAuth()
  const brand = useAppBrandConfig()
  const { stores } = useStoreList()
  const storeOptions = useMemo(() => {
    const operational = (stores || []).map((s: string) => String(s).trim()).filter(Boolean).sort()
    return filterSalesBonusStoreOptions(
      operational,
      {
        role: auth?.role,
        store: auth?.store,
        allowedStores: auth?.allowedStores,
        canViewStorePayroll: auth?.canViewStorePayroll,
      },
      brand.key
    )
  }, [stores, auth?.role, auth?.store, auth?.allowedStores, auth?.canViewStorePayroll, brand.key])

  const [storeCode, setStoreCode] = useState(ALL_STORES)
  const [salesMonth, setSalesMonth] = useState(currentMonthYm)
  const [payDate, setPayDate] = useState(() => defaultPayDateForSalesMonth(currentMonthYm()))
  const [busy, setBusy] = useState(false)
  const [batch, setBatch] = useState<SalesBonusBatchDto | null>(null)
  const [lines, setLines] = useState<SalesBonusLineDto[]>([])
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([])
  const [bankAccountId, setBankAccountId] = useState("")

  useEffect(() => {
    setPayDate(defaultPayDateForSalesMonth(salesMonth))
  }, [salesMonth])

  useEffect(() => {
    getBankAccounts().then(setBankAccounts).catch(() => setBankAccounts([]))
  }, [])

  const salesPeriodLabel = useMemo(() => {
    if (!/^\d{4}-\d{2}$/.test(salesMonth)) return "—"
    return `${salesMonth}-01 – ${lastDayOfMonthYmd(salesMonth)}`
  }, [salesMonth])

  const accrualDateLabel = useMemo(() => {
    if (!/^\d{4}-\d{2}$/.test(salesMonth)) return "—"
    return lastDayOfMonthYmd(salesMonth)
  }, [salesMonth])

  const targetStores = useMemo(() => {
    if (storeCode === ALL_STORES) return storeOptions
    return storeCode ? [storeCode] : []
  }, [storeCode, storeOptions])

  const reloadBatchForStore = useCallback(
    async (store: string) => {
      const list = await listSalesBonusBatches({ salesMonth, store })
      const active = list.find((b) => b.status !== "void")
      if (!active) {
        setBatch(null)
        setLines([])
        return
      }
      const got = await getSalesBonusBatch(active.id)
      setBatch(got.batch)
      setLines(got.lines)
      if (got.batch.pay_date) setPayDate(String(got.batch.pay_date).slice(0, 10))
    },
    [salesMonth]
  )

  useEffect(() => {
    if (storeCode === ALL_STORES || !storeCode) {
      setBatch(null)
      setLines([])
      return
    }
    void reloadBatchForStore(storeCode).catch(() => {
      setBatch(null)
      setLines([])
    })
  }, [storeCode, salesMonth, reloadBatchForStore])

  useEffect(() => {
    const store = batch?.store_code || (storeCode !== ALL_STORES ? storeCode : "")
    if (!store || bankAccounts.length === 0) return
    const hit = findBankAccountForStore(bankAccounts, store)
    if (hit?.id) setBankAccountId(String(hit.id))
  }, [batch?.store_code, storeCode, bankAccounts])

  const canEditLines =
    !!batch && (batch.status === "draft" || batch.status === "submitted")

  const collectLineEdits = () =>
    lines
      .map((l) => {
        const empId = Math.floor(Number(l.employee_id || 0))
        const code = String(l.employee_code || "").trim()
        if (empId <= 0 && !code) return null
        const hasEdit = l.edited_amount != null && Number.isFinite(Number(l.edited_amount))
        return {
          employeeId: empId > 0 ? empId : null,
          employeeCode: code || null,
          editedAmount: hasEdit ? Math.max(0, Number(l.edited_amount) || 0) : null,
        }
      })
      .filter(Boolean) as {
      employeeId: number | null
      employeeCode: string | null
      editedAmount: number | null
    }[]

  const setLineEditedAmount = (lineId: number, raw: string) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.id !== lineId) return l
        const trimmed = raw.trim()
        if (!trimmed) {
          return { ...l, edited_amount: null }
        }
        const n = Number(trimmed.replace(/,/g, ""))
        if (!Number.isFinite(n)) return l
        return { ...l, edited_amount: Math.max(0, Math.round(n * 100) / 100) }
      })
    )
  }

  const runCalculateAndDraft = async (opts?: { withLineEdits?: boolean }) => {
    if (targetStores.length === 0) {
      await appAlert(tt("hrSalesBonus_pick_store", "매장을 선택하세요."))
      return
    }
    setBusy(true)
    try {
      const lineEdits =
        opts?.withLineEdits && storeCode !== ALL_STORES ? collectLineEdits() : undefined
      let last: { batch: SalesBonusBatchDto; lines: SalesBonusLineDto[] } | null = null
      for (const st of targetStores) {
        last = await saveSalesBonusBatchDraft({
          storeCode: st,
          salesMonth,
          payDate,
          lineEdits: st === storeCode ? lineEdits : undefined,
        })
      }
      if (storeCode === ALL_STORES) {
        await appAlert(
          tt(
            "hrSalesBonus_draft_many",
            "선택한 매장 초안을 저장했습니다. 매장을 고르면 상세를 볼 수 있습니다."
          )
        )
        setBatch(null)
        setLines([])
      } else if (last) {
        setBatch(last.batch)
        setLines(last.lines)
        if (opts?.withLineEdits) {
          await appAlert(tt("hrSalesBonus_save_draft_ok", "수동 조정 금액을 저장했습니다."))
        }
      }
    } catch (e) {
      await appAlert(e instanceof Error ? e.message : tt("processFail", "실패"))
    } finally {
      setBusy(false)
    }
  }

  const runSubmit = async () => {
    if (!batch?.id) {
      await appAlert(tt("hrSalesBonus_need_draft", "먼저 계산·초안 저장을 하세요."))
      return
    }
    setBusy(true)
    try {
      const b = await submitSalesBonusBatch(batch.id)
      setBatch(b)
    } catch (e) {
      await appAlert(e instanceof Error ? e.message : tt("processFail", "실패"))
    } finally {
      setBusy(false)
    }
  }

  const runApprove = async () => {
    if (!batch?.id) return
    const ok = await appConfirm(
      tt(
        "hrSalesBonus_approve_confirm",
        "승인하면 매출월 말일로 보너스 미지급을 발생시킵니다. 계속할까요?"
      )
    )
    if (!ok) return
    setBusy(true)
    try {
      const res = await approveSalesBonusBatch(batch.id)
      setBatch(res.batch)
      setLines(res.lines)
      await appAlert(
        tt("hrSalesBonus_approve_ok", "회계 반영 완료") +
          (res.createdAccruals != null ? ` (${res.createdAccruals})` : "")
      )
    } catch (e) {
      await appAlert(e instanceof Error ? e.message : tt("processFail", "실패"))
    } finally {
      setBusy(false)
    }
  }

  const runPay = async () => {
    if (!batch?.id) return
    if (batch.status !== "approved") {
      await appAlert(tt("hrSalesBonus_pay_need_approved", "승인·회계 반영 후 지급하세요."))
      return
    }
    const accountId = Number(bankAccountId || 0)
    if (!accountId) {
      await appAlert(tt("hrSalesBonus_pick_bank", "지급 은행 계좌를 선택하세요."))
      return
    }
    const ok = await appConfirm(
      tt("hrSalesBonus_pay_confirm", "보너스 미지급을 은행으로 지급 처리할까요?")
    )
    if (!ok) return
    setBusy(true)
    try {
      const paidIds: number[] = []
      const payYmd = String(batch.pay_date || payDate).slice(0, 10)
      for (const line of lines) {
        const amount = lineAmount(line)
        const accrualId = Number(line.expense_accrual_id || 0)
        if (amount <= 0 || !accrualId) continue
        const res = await executeExpensePayment({
          expenseAccrualId: accrualId,
          paymentMethod: "bank",
          amount,
          transDate: payYmd,
          memo: `[SALES_BONUS] ${batch.sales_month} ${line.employee_name}`,
          accountId,
          store: line.store_code || batch.store_code,
          userName: auth?.user,
          userRole: auth?.role,
          acknowledgePayeeMemoMismatch: true,
        })
        if (!res.success) {
          throw new Error(res.message || `지급 실패: ${line.employee_name}`)
        }
        paidIds.push(accrualId)
      }
      const b = await markSalesBonusBatchPaid({
        batchId: batch.id,
        bankAccountId: accountId,
        paidAccrualIds: paidIds,
      })
      setBatch(b)
      await appAlert(tt("hrSalesBonus_pay_ok", "지급 처리 완료"))
    } catch (e) {
      await appAlert(e instanceof Error ? e.message : tt("processFail", "실패"))
    } finally {
      setBusy(false)
    }
  }

  const exportTransferCsv = () => {
    if (lines.length === 0) return
    const header = ["store", "employee_name", "employee_code", "amount", "pay_date"]
    const rows = lines
      .filter((l) => lineAmount(l) > 0)
      .map((l) =>
        [
          l.store_code,
          l.employee_name,
          l.employee_code || "",
          String(lineAmount(l)),
          batch?.pay_date || payDate,
        ].join(",")
      )
    const csv = [header.join(","), ...rows].join("\n")
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `sales-bonus-transfer-${salesMonth}-${batch?.store_code || storeCode}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const exportSlipText = () => {
    if (!batch || lines.length === 0) return
    const body = lines
      .filter((l) => lineAmount(l) > 0)
      .map(
        (l) =>
          `${l.employee_name}\t${l.employee_code || ""}\t฿${fmtBaht(lineAmount(l))}\t결근 ${l.absence_days ?? 0}`
      )
      .join("\n")
    const text = [
      `Sales Bonus Slip`,
      `Store: ${batch.store_code}`,
      `Sales month: ${batch.sales_month}`,
      `Pay date: ${batch.pay_date}`,
      `Status: ${batch.status}`,
      "",
      body,
      "",
      `Total: ฿${fmtBaht(Number(batch.total_bonus) || lines.reduce((s, l) => s + lineAmount(l), 0))}`,
    ].join("\n")
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `sales-bonus-slip-${batch.sales_month}-${batch.store_code}.txt`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold tracking-tight">
          {tt("hrSalesBonus_batch_title", "월별 매출 보너스")}
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {tt(
            "hrSalesBonus_batch_sub",
            "급여와 분리 · 달력월 매출 1–말일 · 익월 지급. 확정 급여를 덮어쓰지 않습니다."
          )}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1.5">
          <Label>{tt("hrSalesBonus_store", "매장")}</Label>
          <Select value={storeCode} onValueChange={setStoreCode}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_STORES}>{tt("hrSalesBonus_all_stores", "전체")}</SelectItem>
              {storeOptions.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>{tt("hrSalesBonus_sales_month", "보너스 계산 월")}</Label>
          <Input
            type="month"
            value={salesMonth}
            onChange={(e) => setSalesMonth(e.target.value.slice(0, 7))}
          />
        </div>
        <div className="space-y-1.5">
          <Label>{tt("hrSalesBonus_pay_date", "보너스 지급일")}</Label>
          <Input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
        </div>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-lg border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
        <span>
          {tt("hrSalesBonus_sales_cycle", "매출 기간")}: {salesPeriodLabel}
        </span>
        <span>
          {tt("hrSalesBonus_accrual_date", "비용 인식일")}: {accrualDateLabel}
        </span>
        <span>
          {tt("hrSalesBonus_pay_date", "지급일")}: {payDate || "—"}
        </span>
        {batch ? (
          <Badge variant="secondary" className="tabular-nums">
            #{batch.id} · {statusBadge(batch.status, t)}
          </Badge>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={busy} onClick={() => void runCalculateAndDraft()}>
          {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Calculator className="mr-1 h-4 w-4" />}
          {tt("hrSalesBonus_calc_draft", "보너스 계산·초안")}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy || !batch || !canEditLines}
          onClick={() => void runCalculateAndDraft({ withLineEdits: true })}
        >
          <Save className="mr-1 h-4 w-4" />
          {tt("hrSalesBonus_save_draft", "초안 저장")}
        </Button>
        <Button type="button" variant="outline" disabled={busy || !batch} onClick={() => void runSubmit()}>
          <Send className="mr-1 h-4 w-4" />
          {tt("hrSalesBonus_submit", "승인 요청")}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy || !batch || batch.status === "paid"}
          onClick={() => void runApprove()}
        >
          <BookOpen className="mr-1 h-4 w-4" />
          {tt("hrSalesBonus_post_ledger", "회계 반영")}
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={bankAccountId || undefined} onValueChange={setBankAccountId}>
            <SelectTrigger className="h-9 w-[220px]">
              <SelectValue placeholder={tt("bankAccount", "계좌")} />
            </SelectTrigger>
            <SelectContent>
              {bankAccounts.map((a) => (
                <SelectItem key={a.id} value={String(a.id)}>
                  {formatBankAccountLabel(a)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            disabled={busy || !batch || batch.status !== "approved"}
            onClick={() => void runPay()}
          >
            <Banknote className="mr-1 h-4 w-4" />
            {tt("hrSalesBonus_record_pay", "지급 기록")}
          </Button>
        </div>
        <Button type="button" variant="ghost" disabled={lines.length === 0} onClick={exportTransferCsv}>
          <Download className="mr-1 h-4 w-4" />
          {tt("hrSalesBonus_export_transfer", "이체 CSV")}
        </Button>
        <Button type="button" variant="ghost" disabled={lines.length === 0} onClick={exportSlipText}>
          <Download className="mr-1 h-4 w-4" />
          {tt("hrSalesBonus_export_slip", "슬립")}
        </Button>
      </div>

      {lines.length > 0 ? (
        <div className="space-y-2">
          {canEditLines ? (
            <p className="text-xs text-muted-foreground">
              {tt(
                "hrSalesBonus_edit_hint",
                "결근 패널티는 자동 반영됩니다. 근무 미달·추가 차감은 「최종」금액을 수정한 뒤 「초안 저장」하세요. 비우면 계산값으로 되돌립니다."
              )}
            </p>
          ) : null}
          <AdminTableScroll>
            <table className="w-full min-w-[780px] text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="px-2 py-2">{tt("name", "이름")}</th>
                  <th className="px-2 py-2">{tt("store", "매장")}</th>
                  <th className="px-2 py-2 text-right">{tt("hrSalesBonus_base", "기준")}</th>
                  <th className="px-2 py-2 text-right">{tt("hrSalesBonus_absence", "결근")}</th>
                  <th className="px-2 py-2 text-right">{tt("hrSalesBonus_calc", "계산")}</th>
                  <th className="px-2 py-2 text-right">{tt("hrSalesBonus_final", "최종")}</th>
                  <th className="px-2 py-2 text-center">{tt("status", "상태")}</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => {
                  const calcAmt = Math.max(0, Number(l.final_amount) || 0)
                  const edited = l.edited_amount != null && Number.isFinite(Number(l.edited_amount))
                  return (
                    <tr key={l.id} className={cn("border-b", lineAmount(l) <= 0 && "opacity-50")}>
                      <td className="px-2 py-2">
                        <div className="font-medium">{l.employee_name}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {l.employee_code || l.role || ""}
                        </div>
                      </td>
                      <td className="px-2 py-2">{l.store_code}</td>
                      <td className="px-2 py-2 text-right tabular-nums">
                        {fmtBaht(Number(l.role_amount) || 0)}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums">{l.absence_days ?? 0}</td>
                      <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">
                        {fmtBaht(calcAmt)}
                      </td>
                      <td className="px-2 py-2 text-right">
                        {canEditLines ? (
                          <Input
                            type="number"
                            min={0}
                            step={1}
                            className={cn(
                              "ml-auto h-8 w-[110px] text-right font-semibold tabular-nums",
                              edited && "border-amber-500/70"
                            )}
                            value={
                              edited
                                ? String(Number(l.edited_amount))
                                : String(calcAmt)
                            }
                            onChange={(e) => setLineEditedAmount(l.id, e.target.value)}
                            onBlur={(e) => {
                              const v = e.target.value.trim()
                              if (!v) setLineEditedAmount(l.id, "")
                              else if (Number(v) === calcAmt) setLineEditedAmount(l.id, "")
                            }}
                            aria-label={tt("hrSalesBonus_final", "최종")}
                          />
                        ) : (
                          <span className="font-semibold tabular-nums">{fmtBaht(lineAmount(l))}</span>
                        )}
                      </td>
                      <td className="px-2 py-2 text-center text-xs text-muted-foreground">
                        {l.expense_accrual_id ? `#${l.expense_accrual_id}` : "—"}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </AdminTableScroll>
        </div>
      ) : (
        <p className="py-8 text-center text-sm text-muted-foreground">
          {tt(
            "hrSalesBonus_batch_empty",
            "매장·월을 고른 뒤 「보너스 계산·초안」을 누르세요."
          )}
        </p>
      )}
    </div>
  )
}
