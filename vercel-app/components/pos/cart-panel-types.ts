import type { PosAppliedCoupon } from '@/lib/api-client'
import type { PosExistingOrderCheckoutDiscount } from '@/lib/pos-existing-order-checkout-discount'
import type { PosExistingOrderCheckoutMember } from '@/lib/pos-existing-order-checkout-member'
import type { PosPaymentOtherBreakdown } from '@/lib/pos-payment-other-breakdown'
import type { PosSplitPresettled } from '@/lib/pos-split-step-settlement'

export type CartOrderType = 'dine-in' | 'delivery' | 'takeout'
export type CartDeliveryApp = 'grab' | 'lineman' | 'shopee' | (string & {})

/** printReceiptNow 첫 인자와 동일 스냅샷 (결제 모달 직전 홀 주문서 자동 인쇄 등) */
export type CartPanelBeforePaymentReceiptPayload = {
  orderNo: string
  storeCode: string
  orderType: string
  tableName?: string
  memo?: string
  items: { id: string; name: string; price: number; qty: number; note?: string; isAddon?: boolean }[]
  subtotal: number
  discountAmt: number
  total: number
  vatFeeAmt?: number
  vatFeeMode?: 'included' | 'separate'
  receiptExclusiveSubtotalDisplay?: number
  receiptVatDisplayAmt?: number
  receiptTaxableGrossForDisplay?: number
  serviceFeeAmt?: number
  serviceFeeMode?: 'included' | 'separate'
  vatRate?: number
  serviceRate?: number
  cardFeeAmt?: number
  cardFeeMode?: 'included' | 'separate'
  otherFeeAmt?: number
  otherFeeMode?: 'included' | 'separate'
  guestCount?: number
}

export type CartPanelPaymentPayload = {
  paymentCash: number
  paymentCard: number
  paymentQr: number
  paymentQrType?: 'THAI_QR' | 'CREDIT_CARD' | 'EDC'
  /** true = KBank API로 QR 생성 후 EDC 단말 표시 우선 (고객 모니터 없는 매장) */
  paymentQrShowOnEdc?: boolean
  paymentOther: number
  paymentOtherBreakdown?: PosPaymentOtherBreakdown
  paymentDeliveryApp?: number
  deliveryPaymentChannel?: string | null
  paymentCrypto?: number
  paymentCryptoMeta?: Record<string, unknown> | null
  paymentCashTendered?: number
  /**
   * EDC 기기에서 이미 승인된 뒤 POS만 마감 (LinkPOS 재호출 금지).
   * 승인번호 필수 — runLinkposPaymentIfNeeded 가 synthetic linkposPayment 생성.
   */
  manualEdcConfirm?: boolean
  manualEdcApprovalCode?: string
  manualEdcTraceNo?: string
  /** 더치페이 「일부 결제」에서 이미 EDC·KBank QR로 승인된 금액 — 최종 결제에서 재청구 금지 */
  splitPresettled?: PosSplitPresettled
}

export type CartPanelOrderLinePayload = {
  id: string
  name: string
  price: number
  quantity: number
  note?: string
  menuId?: string
  optionId?: string
  lineDiscountAmt?: number
}

export type CartPanelSplitReceiptPayload = {
  key: string
  label: string
  items: CartPanelOrderLinePayload[]
  subtotal: number
  discountAmt: number
  total: number
  payment?: CartPanelPaymentPayload
  member?: {
    memberId?: number
    memberNo?: string
    memberPhone?: string
    memberTierCode?: string
    collabJoined?: boolean
  }
}

export type CartPanelAddItemPayload = {
  id: string
  name: string
  price: number
  note?: string
  menuId?: string
  /** 반반 맛1·맛2 (부모 menuId와 별도) */
  menuId1?: string
  menuId2?: string
  optionId?: string | null
  optionCode?: string | null
  promoId?: string
  promoCode?: string
  promoItems?: {
    menuId: string
    optionId: string | null
    optionCode?: string | null
    quantity: number
    optionName?: string | null
  }[]
}

export type CartPanelOrderCompleteResult = boolean | Promise<boolean>

export interface CartPanelHandle {
  addItem: (item: CartPanelAddItemPayload) => void
  clearCart: () => void
  openDineInPaymentFromOrder: (payload: {
    tableName: string
    orderNo?: string
    existingOrderId?: number | null
    /** 오픈(접수) 시각 — overnight 결제 확인 */
    createdAt?: string | null
    items: { id: string; name: string; price: number; quantity: number; note?: string; menuId?: string; menuId1?: string }[]
    orderDiscount?: PosExistingOrderCheckoutDiscount
    orderMember?: PosExistingOrderCheckoutMember
    orderMemo?: string
    depositAmt?: number
    /** 손님 폰 QR로 이미 받은 부분 입금 — 카운터는 잔액만 받음 */
    prepaidQrAmt?: number
  }) => void
  openTakeoutPaymentFromOrder: (payload: {
    orderLabel: string
    items: { id: string; name: string; price: number; quantity: number; note?: string; menuId?: string; menuId1?: string }[]
    existingOrderId?: number | null
    createdAt?: string | null
    orderDiscount?: PosExistingOrderCheckoutDiscount
    orderMember?: PosExistingOrderCheckoutMember
    orderMemo?: string
    depositAmt?: number
  }) => void
  openDeliveryPaymentFromOrder: (payload: {
    orderLabel: string
    items: { id: string; name: string; price: number; quantity: number; note?: string; menuId?: string; menuId1?: string }[]
    existingOrderId?: number | null
    createdAt?: string | null
    orderDiscount?: PosExistingOrderCheckoutDiscount
    orderMember?: PosExistingOrderCheckoutMember
    orderMemo?: string
    depositAmt?: number
  }) => void
  /** QR 테이블 등 원격 결제 완료 시 열려 있는 결제 모달 닫기 */
  closePaymentModalIfOrderPaid: (orderId: number) => void
}
