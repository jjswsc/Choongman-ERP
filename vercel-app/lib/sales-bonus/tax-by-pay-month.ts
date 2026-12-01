/**
 * 매출 보너스 세금·소득 집계 — 지급월(pay_date) 기준.
 * 급여 귀속월과 분리.
 */
import { sumPaidSalesBonusByPayMonth } from '@/lib/sales-bonus/batches-server'

export type SalesBonusTaxIncomeRow = {
  employeeId: number | null
  employeeName: string
  storeCode: string
  amount: number
}

export async function getSalesBonusIncomeForPayMonth(params: {
  payMonth: string
  storeCode?: string
}): Promise<SalesBonusTaxIncomeRow[]> {
  return sumPaidSalesBonusByPayMonth(params)
}

export function mergePayrollAndSalesBonusIncome(params: {
  payrollGrossByEmployeeId: Map<number, number>
  salesBonusRows: SalesBonusTaxIncomeRow[]
}): Map<number, number> {
  const out = new Map(params.payrollGrossByEmployeeId)
  for (const row of params.salesBonusRows) {
    const id = row.employeeId
    if (id == null || !Number.isFinite(id) || id <= 0) continue
    out.set(id, (out.get(id) || 0) + Math.max(0, Number(row.amount) || 0))
  }
  return out
}
