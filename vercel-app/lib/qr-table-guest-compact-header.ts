import { isOfficeStore } from '@/lib/permissions'

/**
 * 손님 QR 헤더(테이블 + 멤버/주문/호출)를 한 줄로 압축.
 * 테스트용 — office(본사) 매장만. 확인 후 전 매장으로 넓힌다.
 */
export function isQrGuestCompactHeaderEnabled(storeCode?: string | null): boolean {
  return isOfficeStore(String(storeCode || '').trim())
}
