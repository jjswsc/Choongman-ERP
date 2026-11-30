/**
 * 손님 QR 헤더(테이블 + 멤버/주문/호출)를 한 줄로 압축.
 * 예전에는 office(본사)만. 이제 전 매장 기본이다.
 */
export function isQrGuestCompactHeaderEnabled(_storeCode?: string | null): boolean {
  return true
}
