import { isOfficeRole, isOfficeStore } from '@/lib/permissions'
import { stripTenantPrefixedStoreCode } from '@/lib/pos-operating-store-code'

function isOfficeSoldOutActor(params: { role?: string | null; authStore?: string | null }): boolean {
  return isOfficeRole(String(params.role || '')) || isOfficeStore(String(params.authStore || ''))
}

/** POS 품절·Grab 중지: 매장 직원은 자기 매장만. 본사는 Grab 연결 매장을 고를 수 있다. */
export function resolvePosOwnStoreCode(params: {
  requested?: string | null
  authStore?: string | null
  role?: string | null
}): { storeCode: string } | { error: string; status: number } {
  const authStore = stripTenantPrefixedStoreCode(params.authStore || '')
  const requested = stripTenantPrefixedStoreCode(params.requested || '')
  if (isOfficeSoldOutActor(params)) {
    const storeCode = requested || (!isOfficeStore(authStore) ? authStore : '')
    if (!storeCode || isOfficeStore(storeCode)) {
      return { error: '매장을 먼저 선택해 주세요.', status: 400 }
    }
    return { storeCode }
  }
  if (!authStore) {
    return { error: 'storeCode required', status: 400 }
  }
  if (requested && requested.toLowerCase() !== authStore.toLowerCase()) {
    return { error: '자기 매장의 메뉴만 변경할 수 있습니다.', status: 403 }
  }
  return { storeCode: authStore }
}
