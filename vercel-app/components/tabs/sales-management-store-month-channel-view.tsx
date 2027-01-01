"use client"

import * as React from "react"
import { formatSalesAmount } from "@/components/tabs/sales-management-shared"
import {
  SalesSortableTh,
  sortSalesRows,
  useSalesTableSort,
} from "@/components/tabs/sales-management-sortable"
import { AdminTableScroll } from "@/components/erp/admin-responsive-list"
import { translateDeliveryAppCode } from "@/lib/sales-analytics-labels"
import {
  collectStoreMonthPlatformCodes,
  type PosSalesStoreMonthChannelRow,
} from "@/lib/pos-sales-store-month-channel"

type SortKey =
  | "store"
  | "month"
  | "dineIn"
  | "takeout"
  | "delivery"
  | "total"
  | `plat:${string}`

export type StoreMonthChannelViewRow = PosSalesStoreMonthChannelRow & {
  storeDisplayName: string
}

export interface SalesStoreMonthChannelViewProps {
  tr: (key: string, fallback: string) => string
  rows: StoreMonthChannelViewRow[]
}

function platformSales(row: PosSalesStoreMonthChannelRow, code: string): number {
  return row.platforms.find((p) => p.code === code)?.sales ?? 0
}

export function SalesStoreMonthChannelView({ tr, rows }: SalesStoreMonthChannelViewProps) {
  const platformCodes = React.useMemo(() => collectStoreMonthPlatformCodes(rows), [rows])
  const { sortKey, sortDir, toggleSort } = useSalesTableSort<SortKey>("store", "asc")

  const sortedRows = React.useMemo(
    () =>
      sortSalesRows(
        rows,
        sortDir,
        (r) => {
          if (sortKey === "store") return r.storeDisplayName
          if (sortKey === "month") return r.month
          if (sortKey === "dineIn") return r.dineIn
          if (sortKey === "takeout") return r.takeout
          if (sortKey === "delivery") return r.delivery
          if (sortKey === "total") return r.total
          if (sortKey.startsWith("plat:")) return platformSales(r, sortKey.slice(5))
          return r.storeDisplayName
        },
        (a, b) => {
          const store = a.storeDisplayName.localeCompare(b.storeDisplayName, undefined, {
            sensitivity: "base",
          })
          if (store !== 0) return store
          return a.month.localeCompare(b.month)
        }
      ),
    [rows, sortDir, sortKey]
  )

  const totals = React.useMemo(() => {
    const byCode = new Map<string, number>()
    let dineIn = 0
    let takeout = 0
    let delivery = 0
    let total = 0
    for (const row of rows) {
      dineIn += row.dineIn
      takeout += row.takeout
      delivery += row.delivery
      total += row.total
      for (const code of platformCodes) {
        byCode.set(code, (byCode.get(code) || 0) + platformSales(row, code))
      }
    }
    return { dineIn, takeout, delivery, total, byCode }
  }, [rows, platformCodes])

  if (rows.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        {tr("salesDataNone", "데이터 없음")}
      </p>
    )
  }

  return (
    <div className="min-w-0">
      <p className="mb-2 text-xs text-muted-foreground">
        {tr(
          "salesStoreMonthChannelFootnote",
          "매장·영업월마다 홀·포장·배달 합계와 배달앱별 매출입니다. 미결제 테이블은 제외합니다. 엑셀로도 받을 수 있습니다."
        )}
      </p>
      <div className="space-y-2 md:hidden">
        {sortedRows.map((r) => (
          <div key={`${r.storeName}-${r.month}`} className="rounded-lg border bg-card px-3 py-2.5 text-xs">
            <p className="mb-1.5 font-medium">
              {r.storeDisplayName} · {r.month}
            </p>
            <div className="space-y-1">
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">{tr("salesAmountKindDineIn", "홀")}</span>
                <span className="tabular-nums">{formatSalesAmount(r.dineIn)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">{tr("salesAmountKindTakeout", "포장")}</span>
                <span className="tabular-nums">{formatSalesAmount(r.takeout)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">{tr("salesAmountKindDelivery", "배달")}</span>
                <span className="tabular-nums">{formatSalesAmount(r.delivery)}</span>
              </div>
              {platformCodes.map((code) => (
                <div key={code} className="flex justify-between gap-3 pl-2">
                  <span className="text-muted-foreground">{translateDeliveryAppCode(code, tr)}</span>
                  <span className="tabular-nums">{formatSalesAmount(platformSales(r, code))}</span>
                </div>
              ))}
              <div className="flex justify-between gap-3 border-t pt-1 font-semibold">
                <span>{tr("salesTotalLabel", "합계")}</span>
                <span className="tabular-nums">{formatSalesAmount(r.total)}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="hidden md:block">
        <AdminTableScroll className="rounded-md border" hint={false}>
          <table className="w-full min-w-[960px] text-sm">
            <thead className="sticky top-0 z-[1] bg-muted/90 backdrop-blur supports-[backdrop-filter]:bg-muted/80">
              <tr className="border-b bg-muted/40 text-muted-foreground">
                <SalesSortableTh
                  label={tr("salesStoreName", "매장명")}
                  align="left"
                  active={sortKey === "store"}
                  dir={sortDir}
                  onClick={() => toggleSort("store")}
                />
                <SalesSortableTh
                  label={tr("salesPeriod", "기간")}
                  align="left"
                  active={sortKey === "month"}
                  dir={sortDir}
                  onClick={() => toggleSort("month")}
                />
                <SalesSortableTh
                  label={tr("salesAmountKindDineIn", "홀")}
                  active={sortKey === "dineIn"}
                  dir={sortDir}
                  onClick={() => toggleSort("dineIn")}
                />
                <SalesSortableTh
                  label={tr("salesAmountKindTakeout", "포장")}
                  active={sortKey === "takeout"}
                  dir={sortDir}
                  onClick={() => toggleSort("takeout")}
                />
                <SalesSortableTh
                  label={tr("salesAmountKindDelivery", "배달")}
                  active={sortKey === "delivery"}
                  dir={sortDir}
                  onClick={() => toggleSort("delivery")}
                />
                {platformCodes.map((code) => (
                  <SalesSortableTh
                    key={code}
                    label={translateDeliveryAppCode(code, tr)}
                    active={sortKey === `plat:${code}`}
                    dir={sortDir}
                    onClick={() => toggleSort(`plat:${code}`)}
                  />
                ))}
                <SalesSortableTh
                  label={tr("salesTotalLabel", "합계")}
                  active={sortKey === "total"}
                  dir={sortDir}
                  onClick={() => toggleSort("total")}
                />
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((r) => (
                <tr key={`${r.storeName}-${r.month}`} className="border-b">
                  <td className="px-3 py-1.5">{r.storeDisplayName}</td>
                  <td className="px-3 py-1.5 whitespace-nowrap">{r.month}</td>
                  <td className="px-3 py-1.5 text-right font-erp-numeric">{formatSalesAmount(r.dineIn)}</td>
                  <td className="px-3 py-1.5 text-right font-erp-numeric">{formatSalesAmount(r.takeout)}</td>
                  <td className="px-3 py-1.5 text-right font-erp-numeric">{formatSalesAmount(r.delivery)}</td>
                  {platformCodes.map((code) => (
                    <td key={code} className="px-3 py-1.5 text-right font-erp-numeric">
                      {formatSalesAmount(platformSales(r, code))}
                    </td>
                  ))}
                  <td className="px-3 py-1.5 text-right font-erp-numeric font-medium">
                    {formatSalesAmount(r.total)}
                  </td>
                </tr>
              ))}
              <tr className="border-t-2 bg-slate-50 font-semibold dark:bg-slate-900/40">
                <td className="px-3 py-2" colSpan={2}>
                  {tr("salesTotalLabel", "합계")}
                </td>
                <td className="px-3 py-2 text-right font-erp-numeric">{formatSalesAmount(totals.dineIn)}</td>
                <td className="px-3 py-2 text-right font-erp-numeric">{formatSalesAmount(totals.takeout)}</td>
                <td className="px-3 py-2 text-right font-erp-numeric">{formatSalesAmount(totals.delivery)}</td>
                {platformCodes.map((code) => (
                  <td key={code} className="px-3 py-2 text-right font-erp-numeric">
                    {formatSalesAmount(totals.byCode.get(code) || 0)}
                  </td>
                ))}
                <td className="px-3 py-2 text-right font-erp-numeric">{formatSalesAmount(totals.total)}</td>
              </tr>
            </tbody>
          </table>
        </AdminTableScroll>
      </div>
    </div>
  )
}
