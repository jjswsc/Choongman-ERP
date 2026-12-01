"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { Gift } from "lucide-react"
import { HrPageShell } from "@/components/hr/hr-page-shell"
import { useLang } from "@/lib/lang-context"
import { useT } from "@/lib/i18n"

/** 매출 보너스는 급여 메뉴 탭으로 통합 */
export default function AdminHrSalesBonusPage() {
  const router = useRouter()
  const { lang } = useLang()
  const t = useT(lang)

  useEffect(() => {
    router.replace("/admin/payroll?tab=sales_bonus")
  }, [router])

  return (
    <HrPageShell icon={Gift} title={t("adminHrSalesBonus")}>
      <p className="text-sm text-muted-foreground">{t("loading")}</p>
    </HrPageShell>
  )
}
