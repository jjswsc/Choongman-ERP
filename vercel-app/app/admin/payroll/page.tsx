"use client"


import { AdminTabsBarWithHelp } from "@/components/erp/admin-tabs-bar-with-help"
import { Suspense, useEffect, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { useErpPageActiveRef } from "@/lib/erp-page-visibility"
import { Wallet } from "lucide-react"
import { useAuth } from "@/lib/auth-context"
import { AdminPayrollCalc } from "@/components/admin/admin-payroll-calc"
import { AdminPayrollRecords } from "@/components/admin/admin-payroll-records"
import { AdminPayrollSalaryHistory } from "@/components/admin/admin-payroll-salary-history"
import { AdminPayrollHolidays } from "@/components/admin/admin-payroll-holidays"
import { AdminPayrollRules } from "@/components/admin/admin-payroll-rules"
import {
  adminTabsBarCn,
  adminTabsContentCn,
  adminTabsListRowCn,
  adminTabsRootCn,
  adminTabsScrollCn,
  adminTabsTriggerCn,
} from "@/lib/admin-tab-styles"
import { cn } from "@/lib/utils"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useT } from "@/lib/i18n"
import { useLang } from "@/lib/lang-context"
import { canAccessAdminPayroll, canAccessSalesBonus } from "@/lib/permissions"
import { useAppBrandConfig } from "@/components/app-brand-provider"
import { PayrollHelpContent } from "@/components/admin/payroll-help-content"
import { HelpSumHowBlocks } from "@/components/erp/help-sum-how-blocks"
import { hrefToHelpSummaryKey } from "@/lib/admin-help-registry"
import { HrPageShell } from "@/components/hr/hr-page-shell"
import { HrSalesBonusBatchPanel } from "@/components/hr/hr-sales-bonus-batch-panel"
import { HrSalesBonusContent } from "@/components/hr/hr-sales-bonus-content"

const PAYROLL_TABS = ["calc", "records", "sales_bonus", "salary_history", "holidays", "rules", "help"] as const
type PayrollTab = (typeof PAYROLL_TABS)[number]

function isPayrollTab(v: string | null): v is PayrollTab {
  return !!v && (PAYROLL_TABS as readonly string[]).includes(v)
}

function PayrollPageInner() {
  const { auth } = useAuth()
  const brand = useAppBrandConfig()
  const t = useT(useLang().lang)
  const router = useRouter()
  const searchParams = useSearchParams()
  const payrollOpts = { canViewStorePayroll: auth?.canViewStorePayroll === true }
  const canAccessPayroll = canAccessAdminPayroll(auth?.role || "", brand.key, payrollOpts)
  const canAccessBonus = canAccessSalesBonus(auth?.role || "", brand.key, payrollOpts)

  useEffect(() => {
    if (canAccessPayroll || !canAccessBonus) return
    router.replace("/admin/hr-sales-bonus")
  }, [canAccessPayroll, canAccessBonus, router])

  /** 탭은 URL과 분리. keep-alive 중 다른 메뉴 ?tab=으로 덮지 않음. */
  const [tabValue, setTabValue] = useState<PayrollTab>("calc")
  const tabFromUrlAppliedRef = useRef(false)
  const pageActiveRef = useErpPageActiveRef()

  useEffect(() => {
    if (!pageActiveRef.current) return
    if (tabFromUrlAppliedRef.current) return
    const rawTab = searchParams.get("tab")
    if (isPayrollTab(rawTab)) setTabValue(rawTab)
    tabFromUrlAppliedRef.current = true
  }, [searchParams, pageActiveRef])

  const setTab = (v: string) => {
    if (isPayrollTab(v)) setTabValue(v)
  }

  if (!canAccessPayroll) {
    if (canAccessBonus) {
      return (
        <div className="flex flex-1 items-center justify-center p-8 text-sm text-muted-foreground">
          {t("loading")}
        </div>
      )
    }
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <div className="rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 p-6 text-center max-w-md">
          <p className="font-semibold text-amber-800 dark:text-amber-200">{t("adminPayroll")}</p>
          <p className="mt-2 text-sm text-muted-foreground">{t("adminPayrollAccessDenied")}</p>
        </div>
      </div>
    )
  }

  return (
    <HrPageShell icon={Wallet} title={t("adminPayroll")} subtitle={t("adminPayrollSub")}>
        <Tabs value={tabValue} onValueChange={setTab} className={adminTabsRootCn}>
          <AdminTabsBarWithHelp>
              <TabsList className={adminTabsListRowCn}>
                <TabsTrigger value="calc" className={adminTabsTriggerCn}>
                  {t("pay_tab_calc")}
                </TabsTrigger>
                <TabsTrigger value="records" className={adminTabsTriggerCn}>
                  {t("pay_tab_records")}
                </TabsTrigger>
                <TabsTrigger value="sales_bonus" className={adminTabsTriggerCn}>
                  {t("pay_tab_sales_bonus")}
                </TabsTrigger>
                <TabsTrigger value="salary_history" className={adminTabsTriggerCn}>
                  {t("pay_tab_salary_history")}
                </TabsTrigger>
                <TabsTrigger value="holidays" className={adminTabsTriggerCn}>
                  {t("pay_tab_holidays")}
                </TabsTrigger>
                <TabsTrigger value="rules" className={adminTabsTriggerCn}>
                  {t("pay_tab_rules")}
                </TabsTrigger>
                <TabsTrigger value="help" className={adminTabsTriggerCn}>
                  {t("pay_tab_help")}
                </TabsTrigger>
              </TabsList>
          </AdminTabsBarWithHelp>
          <TabsContent value="calc" className={adminTabsContentCn}>
            <AdminPayrollCalc />
          </TabsContent>
          <TabsContent value="records" className={adminTabsContentCn}>
            <AdminPayrollRecords />
          </TabsContent>
          <TabsContent value="sales_bonus" className={cn(adminTabsContentCn, "space-y-6")}>
            <HrSalesBonusBatchPanel />
            <div className="border-t pt-4">
              <HrSalesBonusContent />
            </div>
          </TabsContent>
          <TabsContent value="salary_history" className={adminTabsContentCn}>
            <AdminPayrollSalaryHistory />
          </TabsContent>
          <TabsContent value="holidays" className={adminTabsContentCn}>
            <AdminPayrollHolidays readOnly={false} />
          </TabsContent>
          <TabsContent value="rules" className={adminTabsContentCn}>
            <AdminPayrollRules />
          </TabsContent>
          <TabsContent value="help" className={cn(adminTabsContentCn, "space-y-4")}>
            <HelpSumHowBlocks
              helpSumKey={hrefToHelpSummaryKey("/admin/payroll")}
              detail
            />
            <PayrollHelpContent />
          </TabsContent>
        </Tabs>
    </HrPageShell>
  )
}

export default function Page() {
  const t = useT(useLang().lang)
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center p-8 text-sm text-muted-foreground">{t("loading")}</div>
      }
    >
      <PayrollPageInner />
    </Suspense>
  )
}
