"use client"

import { Gift } from "lucide-react"
import { HrPageShell } from "@/components/hr/hr-page-shell"
import { HrSalesBonusBatchPanel } from "@/components/hr/hr-sales-bonus-batch-panel"
import { HrSalesBonusContent } from "@/components/hr/hr-sales-bonus-content"
import { useAuth } from "@/lib/auth-context"
import { useAppBrandConfig } from "@/components/app-brand-provider"
import { canAccessSalesBonus } from "@/lib/permissions"
import { useLang } from "@/lib/lang-context"
import { useT } from "@/lib/i18n"

export default function AdminHrSalesBonusPage() {
  const { auth } = useAuth()
  const brand = useAppBrandConfig()
  const { lang } = useLang()
  const t = useT(lang)
  const allowed = canAccessSalesBonus(auth?.role || "", brand.key, {
    canViewStorePayroll: auth?.canViewStorePayroll === true,
  })

  if (!allowed) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <div className="rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 p-6 text-center max-w-md">
          <p className="font-semibold text-amber-800 dark:text-amber-200">{t("adminHrSalesBonus")}</p>
          <p className="mt-2 text-sm text-muted-foreground">{t("hrSalesBonus_no_access")}</p>
        </div>
      </div>
    )
  }

  return (
    <HrPageShell icon={Gift} title={t("adminHrSalesBonus")} subtitle={t("adminHrSalesBonusSub")}>
      <div className="space-y-6">
        <HrSalesBonusBatchPanel />
        <div className="border-t pt-4">
          <HrSalesBonusContent />
        </div>
      </div>
    </HrPageShell>
  )
}
