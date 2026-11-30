/**
 * 손님 QR — 휴대폰 시스템 뒤로가기(제스처/버튼)를 앱 내 ← 와 맞춤.
 * 오버레이·메뉴 화면에서는 한 단계씩 닫고, 진짜 첫 화면에서만 브라우저가 나가
 * (카메라·QR 스캔 등) 이전 화면으로 돌아가게 한다.
 */

export type QrGuestBackSnapshot = {
  optionMenu: boolean
  setMenu: boolean
  finalConfirmOpen: boolean
  cartSheetOpen: boolean
  memberLoginOpen: boolean
  billPayOpen: boolean
  billPaidOpen: boolean
  langSheetOpen: boolean
  historyOpen: boolean
  statusOpen: boolean
  orderDoneOpen: boolean
  callOpen: boolean
  /** step===menu 이고 카테고리 홈으로 돌아갈 수 있을 때 */
  canBackToCategoryHome: boolean
}

export type QrGuestBackAction =
  | 'closeOption'
  | 'closeSet'
  | 'closeFinalConfirm'
  | 'closeCart'
  | 'closeMemberLogin'
  | 'closeBillPay'
  | 'closeBillPaid'
  | 'closeLang'
  | 'closeHistory'
  | 'closeStatus'
  | 'closeOrderDone'
  | 'closeCall'
  | 'backToCategoryHome'

/** 위(안쪽)부터 닫는다. null이면 페이지 이탈 허용. */
export function resolveQrGuestBackAction(s: QrGuestBackSnapshot): QrGuestBackAction | null {
  if (s.optionMenu) return 'closeOption'
  if (s.setMenu) return 'closeSet'
  if (s.finalConfirmOpen) return 'closeFinalConfirm'
  if (s.cartSheetOpen) return 'closeCart'
  if (s.memberLoginOpen) return 'closeMemberLogin'
  if (s.billPayOpen) return 'closeBillPay'
  if (s.billPaidOpen) return 'closeBillPaid'
  if (s.langSheetOpen) return 'closeLang'
  if (s.historyOpen) return 'closeHistory'
  if (s.statusOpen) return 'closeStatus'
  if (s.orderDoneOpen) return 'closeOrderDone'
  if (s.callOpen) return 'closeCall'
  if (s.canBackToCategoryHome) return 'backToCategoryHome'
  return null
}

export function qrGuestShouldTrapHardwareBack(s: QrGuestBackSnapshot): boolean {
  return resolveQrGuestBackAction(s) != null
}

/** 이펙트 의존용 — 스냅샷이 바뀌면 문자열이 바뀐다. */
export function qrGuestHardwareBackKey(s: QrGuestBackSnapshot): string {
  return [
    s.optionMenu ? '1' : '0',
    s.setMenu ? '1' : '0',
    s.finalConfirmOpen ? '1' : '0',
    s.cartSheetOpen ? '1' : '0',
    s.memberLoginOpen ? '1' : '0',
    s.billPayOpen ? '1' : '0',
    s.billPaidOpen ? '1' : '0',
    s.langSheetOpen ? '1' : '0',
    s.historyOpen ? '1' : '0',
    s.statusOpen ? '1' : '0',
    s.orderDoneOpen ? '1' : '0',
    s.callOpen ? '1' : '0',
    s.canBackToCategoryHome ? '1' : '0',
  ].join('')
}
