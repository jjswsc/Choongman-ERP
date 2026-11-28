/** Omni 매장 매니저 급여 조회 플래그 (employees.can_view_store_payroll) */

import {
  isAccountingRole,
  isFranchiseeRole,
  isNativeOfficeRole,
  isSupervisorRole,
  roleTextMatchesManager,
  type PermissionBrandKey,
} from '@/lib/permissions'
import { getAppBrandConfigFromEnv, normalizeBrandKey } from '@/lib/app-brand'

export function isEmployeeStorePayrollViewFlag(raw: unknown): boolean {
  return raw === true || raw === 'true' || raw === 1 || raw === '1'
}

export type StorePayrollAuth = {
  role?: string
  canViewStorePayroll?: boolean
}

/** Omni에서 점주·본사(실본사 역할)만 매니저 급여 조회 플래그 지정 */
export function canAssignStorePayrollView(
  actorRole: string,
  brandKey?: PermissionBrandKey
): boolean {
  const brand = brandKey
    ? normalizeBrandKey(String(brandKey))
    : getAppBrandConfigFromEnv().key
  if (brand !== 'omnifoodtech') return false
  return (
    isNativeOfficeRole(actorRole) ||
    isFranchiseeRole(actorRole) ||
    isAccountingRole(actorRole) ||
    isSupervisorRole(actorRole)
  )
}

/** 대상 직원이 매장 매니저 역할인지 (플래그 적용 대상) */
export function isStorePayrollViewTargetRole(role: string): boolean {
  return roleTextMatchesManager(role)
}
