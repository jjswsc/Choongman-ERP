import { NextResponse } from 'next/server'
import { canAccessSalesBonus, type PayrollAccessOpts } from '@/lib/permissions'
import { getAppBrandConfigFromEnv } from '@/lib/app-brand'

export type SalesBonusGateAuth = {
  role?: string | null
  canViewStorePayroll?: boolean | null
}

/** 매출 보너스 API — 비권한 403 (Omni 매장 매니저·가맹점주 포함) */
export function forbidUnlessSalesBonus(
  authOrRole: string | SalesBonusGateAuth | undefined | null,
  headers?: Headers
): NextResponse | null {
  const role =
    typeof authOrRole === 'string' || authOrRole == null
      ? String(authOrRole || '')
      : String(authOrRole.role || '')
  const opts: PayrollAccessOpts =
    typeof authOrRole === 'object' && authOrRole != null
      ? { canViewStorePayroll: authOrRole.canViewStorePayroll === true }
      : {}
  const brandKey = getAppBrandConfigFromEnv().key
  if (canAccessSalesBonus(role, brandKey, opts)) return null
  return NextResponse.json(
    {
      success: false,
      msg: '매출 보너스 권한이 없습니다.',
      message: '매출 보너스 권한이 없습니다.',
    },
    { status: 403, headers }
  )
}
