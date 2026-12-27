'use client'
import { appAlert, appConfirm } from "@/lib/app-message"
import { getPosBusinessDateStr } from '@/lib/pos-business-day'
import { isOvernightBusinessPayment } from '@/lib/pos-unpaid-hall-guard'
import {
  buildSplitStepSettlement,
  canRestoreSplitSession,
  newSplitPaymentSessionId,
  splitStepMixesCardAndQr,
  splitStepNeedsExternalSettle,
  summarizeSplitPresettled,
  upsertSplitStepSettlement,
  type PosSplitExternalSettleResult,
  type PosSplitSessionState,
  type PosSplitStepSettlement,
} from '@/lib/pos-split-step-settlement'

import {
  Fragment,
  useState,
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useCallback,
  forwardRef,
  useImperativeHandle,
  type Dispatch,
  type SetStateAction,
  type ReactNode,
} from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  TooltipProvider,
} from '@/components/ui/tooltip'
import {
  ShoppingCart,
  Trash2,
  Tag,
  Minus,
  Plus,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Banknote,
  QrCode,
  Wallet,
  Users,
  X,
  Pencil,
  LayoutGrid,
  ArrowLeft,
  Bike,
  Bitcoin,
  Package,
  CircleDollarSign,
  Sparkles,
  Handshake,
  CheckCircle2,
  Clock3,
  Loader2,
} from 'lucide-react'
import type { Store, Table, OrderItem } from '@/lib/pos-types'
import { cn, formatBahtNum, formatBahtWhole, formatPosQtyCompact } from '@/lib/utils'
import { formatBahtAmountForField, formatBahtInputDisplay, formatIntegerInputDisplay, parseBahtAmount, parseIntegerInput, parsePosDiscountValueInput, selectionAfterBahtFormat } from '@/lib/baht-input-format'
import { PosPaymentBahtInput } from '@/components/pos/pos-payment-baht-input'
import { translatePosMenuLineForReceipt } from '@/lib/pos-print-translate'
import { useLang } from '@/lib/lang-context'
import { useT, tOr, tr as i18nTr } from '@/lib/i18n'
import { PosAdvanceDepositDialog, type PosAdvanceDepositSubmit } from '@/components/pos/pos-advance-deposit-dialog'
import { posOrderCollectableDue } from '@/lib/pos-deposit-domain'
import { useAuth } from '@/lib/auth-context'
import {
  getPosMenuOptions,
  getMembers,
  getPosCollabCampaigns,
  getPosMemberTierRates,
  getPosPaymentMethodItems,
  getPosDepositHistory,
  upsertPosTaxInvoiceRecipient,
  validatePosCoupons,
  getOpenPosOrderSplitPayments,
  recordPosOrderSplitPayment,
  closePosOrderSplitPaymentSession,
  type PosOrderSplitPaymentRow,
  type PosAppliedCoupon,
  type PosMenu,
  type PosMenuOption,
  type PosPaymentMethodItem,
} from '@/lib/api-client'
import type { MarketingCollabDetail } from '@/lib/marketing-collab-detail'
import {
  buildCartPanelLineDiscountAllocations,
  collabSupportsQuantityEntry,
  resolveCartLineMenuIdFromCatalog,
} from '@/lib/pos-collab-discount'
import {
  buildDiscountUnitKey,
  collectSelectedDiscountTargetKeys,
  computeManualLineDiscountAllocations,
  discountUnitCount,
  explodeLineDiscountPctsToUnits,
  isActiveDiscountSelectionKey,
  lineHasSelectedDiscount,
  nextDiscountModesForTargetChange,
  nextLineDiscountPctsAfterPercentTap,
  normalizeLineDiscountPct,
  parseDiscountUnitKey,
  selectedDiscountAmountForLine,
  summarizeLineDiscountPcts,
} from '@/lib/pos-manual-line-discount'
import {
  normalizeMemberTierCodeForDiscount,
  resolveMemberTierDisplayLabel,
} from '@/lib/member-tier-discount'
import {
  DEFAULT_MEMBER_TIER_DISCOUNT_POLICY,
  type MemberTierDiscountPolicy,
} from '@/lib/member-tier-discount-policy'
import {
  buildCouponDiscountLineAllocations,
  summarizeLegacyCouponFields,
} from '@/lib/pos-coupon-domain'
import { localizeApiMessage } from '@/lib/translate-api-message'
import {
  isLikelyIncompleteCouponQrScan,
  isMemberCouponQrPayload,
  isMemberCouponScanPayload,
  normalizeCouponScanDelimiters,
  parseLooseMemberCouponScanInput,
} from '@/lib/member-coupon-qr'
import {
  playPosScanBeep,
  POS_SCAN_FIELD_FLASH_MS,
  POS_SCAN_IDLE_REFOCUS_MS,
  POS_SCAN_IDLE_SUBMIT_MS,
  posScanFieldFlashClass,
  type PosScanFieldFlash,
} from '@/lib/pos-scan-feedback'
import { isMemberPosScanPayload, parseMemberPosScanInput } from '@/lib/member-pos-qr'
import { PosCouponQrScannerDialog } from '@/components/pos/pos-coupon-qr-scanner-dialog'
import {
  computePosPricing,
  receiptTaxDisplayFieldsFromPricing,
  resolvePaymentTotalRoundingMode,
  resolveReceiptSubtotalPrintAmount,
  resolveReceiptVatPrintAmount,
  resolveServiceRateForOrderType,
  roundSplitPaymentDuesToWholeBaht,
  type PosPricingAdjustments,
  type PosPricingResult,
} from '@/lib/pos-pricing'
import type { PosExistingOrderCheckoutDiscount } from '@/lib/pos-existing-order-checkout-discount'
import {
  seedCheckoutMemberFromExistingOrder,
  type PosExistingOrderCheckoutMember,
} from '@/lib/pos-existing-order-checkout-member'
import type { PosPaymentOtherBreakdown } from '@/lib/pos-payment-other-breakdown'
import {
  translateReceiptTableDisplayName,
  translateTakeoutOrderDisplayLabel,
} from '@/lib/pos-print-translate'
import { useScrollIntoViewOnFocus } from '@/hooks/use-scroll-into-view-on-focus'
import { getPosCartSessionKey } from '@/lib/pos-cart-session'
import { shouldShowEdcNativeQrPayTab } from '@/lib/pos-qr-display-mode'
import { mergeCartPanelAddItem } from '@/lib/pos-cart-merge'
import {
  computeAmountSplitDueWithCollabJoin,
  padSplitPersonFlags,
  padSplitPersonIds,
  pickPrimarySplitMemberId,
} from '@/lib/pos-split-person'
import { resolveCartLineQuantityForSave } from '@/lib/pos-order-item-map'
import { PosCollabQuantityControl } from '@/components/pos/pos-collab-quantity-control'
import { resolvePromoSublineOptionDisplayName } from '@/lib/pos-promo-subline-option-label'
import { usePosTour } from '@/lib/pos-tour'
import {
  resolveDefaultDeliveryPaymentChannel,
  resolveDeliveryPaymentChannelForSave,
  type ReceiptDeliveryChannelContext,
} from '@/lib/pos-delivery-platform'
import { Separator } from '@/components/ui/separator'
import {
  type CartPanelAddItemPayload,
  type CartPanelBeforePaymentReceiptPayload,
  type CartPanelHandle,
  type CartPanelOrderCompleteResult,
  type CartPanelOrderLinePayload,
  type CartPanelPaymentPayload,
  type CartPanelSplitReceiptPayload,
  type CartDeliveryApp,
  type CartOrderType,
} from '@/components/pos/cart-panel-types'
import { clonePosCartItems, peekPosCartItemsCache, readPosCartItemsCache, replacePosCartItemsCache, writePosCartItemsCache } from '@/lib/pos-cart-items-cache'

export type {
  CartPanelAddItemPayload,
  CartPanelBeforePaymentReceiptPayload,
  CartPanelHandle,
  CartPanelOrderCompleteResult,
  CartPanelOrderLinePayload,
  CartPanelPaymentPayload,
  CartPanelSplitReceiptPayload,
  CartDeliveryApp,
  CartOrderType,
} from '@/components/pos/cart-panel-types'
export { readPosCartItemsCache, writePosCartItemsCache } from '@/lib/pos-cart-items-cache'
import { cartPanelDeliveryChannelContext, deliveryAppBrandClasses } from '@/components/pos/cart-panel-delivery-brand'
import {
  PosPaymentModalAmountCard,
  type CartPanelMenuLineDiscountMode,
} from '@/components/pos/cart-panel-payment-modal-amount-card'
import { PosPaymentDiscountMenuPicker } from '@/components/pos/cart-panel-payment-discount-menu-picker'
import { PosMemberResultsSection, PosPaymentMemberBlock } from '@/components/pos/pos-payment-member-block'
import { buildPosMemberSearchOptionLabel } from '@/lib/pos-member-option-label'
import {
  buildPaymentPayloadForOrderSubmit,
  capCartPanelPaymentSnapshot,
  mergeSplitOrderPaymentForSubmit,
  paymentTabTourTarget,
  sumCartPanelPaymentSnapshot,
  type CartPanelPaymentMethodTab,
} from '@/lib/cart-panel-payment-utils'
import {
  buildCartPanelOrderMemoWithTaxInvoice,
  cartPanelTaxInvoiceUiSeedFromOrderMemo,
  isSyntheticTaxRegistryKey,
  normalizeTaxInvoiceFields,
  profileToTaxInvoiceSavePayload,
  taxRegistryLocalKey,
  validateTaxInvoiceFields,
  type TaxInvoiceProfile,
  type TaxSearchField,
} from '@/lib/cart-panel-tax-invoice-utils'
import { parsePosOrderMemo } from '@/lib/pos-tax-invoice'
import { formatMemberPortalReceiptMemo } from '@/lib/pos-member-portal-takeout-label'
import { searchCartPanelTaxInvoiceProfile } from '@/lib/cart-panel-tax-invoice-search'
import { CartPanelTaxInvoiceSection } from '@/components/pos/cart-panel-tax-invoice-section'
import { PosCryptoPayPanel, type CryptoDepositDisplay } from '@/components/pos/pos-crypto-pay-panel'
import { PosManualEdcConfirmDialog } from '@/components/pos/pos-manual-edc-confirm-dialog'
import { usePosCashDrawerOpen } from '@/components/pos/pos-drawer-pin-provider'
import {
  isPosCryptoPaymentTabVisible,
  type PosCryptoPaymentSettings,
} from '@/lib/payments/crypto-assets'
import { cryptoAttemptToOrderMeta } from '@/lib/payments/crypto-attempt-meta'
import {
  normalizeExistingPosOrderId,
  resetCheckoutDiscountUiState,
  seedCheckoutDiscountFromExistingOrder,
  resolveDineInTableNameForStorage,
} from '@/lib/cart-panel-checkout-helpers'
import {
  computeCartPanelCollabDiscountAmt,
  computeCartPanelTierDiscountAmt,
  computeCartPanelLineDiscountSnapshot,
  computeCartPanelOtherLineDiscountSnapshot,
  buildCartPanelPaymentDiscountReason,
} from '@/lib/cart-panel-discount-calcs'
import {
  buildCartPanelOrderItemPayload,
  buildCartPanelPaymentOtherBreakdown,
  buildCartPanelPaymentSnapshot,
} from '@/lib/cart-panel-payment-snapshot'
import {
  computeCartPanelMenuSplitBaseByPerson,
  computeCartPanelMenuSplitDiscountByPerson,
  computeCartPanelMenuSplitUnassignedQty,
  computeCartPanelMenuSplitDueByPerson,
  computeCartPanelMenuSplitPendingAmount,
  computeCartPanelMenuSplitItemStatuses,
  computeCartPanelAmountSplitPersonStatuses,
  computeCartPanelSplitSettledPersonCount,
  computeCartPanelDisplayedSplitTargetRemaining,
  computeCartPanelSplitCurrentPersonPaymentReady,
  computeCartPanelSplitOpenRemainders,
  computeCartPanelSplitReadyForComplete,
  buildCartPanelSplitReceiptPayloads,
} from '@/lib/cart-panel-split-calcs'

type PaymentMethodTab = CartPanelPaymentMethodTab
type MenuLineDiscountMode = CartPanelMenuLineDiscountMode

interface CartPanelProps {
  stores: Store[]
  currentStoreId: string
  selectedTable?: Table | null
  onStoreChange: (storeId: string) => void
  t?: (k: string) => string
  /** 터미널에서 진입 시 주문 타입 고정 (타입 선택 UI 숨김) */
  lockOrderType?: boolean
  orderType?: CartOrderType
  deliveryApp?: CartDeliveryApp
  /** 배달앱 표시명 (설정 기반, 없으면 code로 매핑) */
  deliveryAppName?: string
  /** 배달 주문 번호 (플랫폼 주문 ID, API 연동 전까지 수동 입력) */
  deliveryOrderNo?: string
  /** 포장 슬롯/회원명 식별값 (예: 포장 1, 홍길동) */
  takeoutLabel?: string
  /**
   * 홀(dine-in) 세션/브리지 키용 테이블 id. 부모의 selectedTableId를 넘기면
   * selectedTable 객체가 늦게 채워져도 키가 안 흔들림 (장바구니 초기화 방지).
   */
  cartSessionTableId?: string | null
  /** 2층 이상 테이블 배치 — 홀 주문 `table_name`에 층 접두(예: `2F-3`) 저장 */
  dineInMultiFloorLayout?: boolean
  /** 홀(테이블) 주문 시 플로어로 돌아가기 — 터미널에서 메뉴 상단과 중복 방지용 */
  onBackToTableSelection?: () => void
  /** 매장 POS 설정 — Thai QR 기본 탭 (Windows 하이브리드) */
  defaultQrPayType?: 'THAI_QR' | 'EDC'
  cryptoPaymentSettings?: PosCryptoPaymentSettings | null
  onCryptoDepositDisplayChange?: (payload: CryptoDepositDisplay | null) => void
  /** 부모에서 POS 저장 API 처리 중(중복 탭·이중 요청 방지) */
  posBackendActionInFlight?: boolean
  /** 홀 주문 전송 (주방 전달) - 부모에서 savePosOrder 호출 후 pendingOrderId 전달 */
  onOrderSubmit?: (payload: {
    items: {
      id: string
      name: string
      price: number
      quantity: number
      note?: string
      menuId?: string
      optionId?: string
      orderType?: string
      deliveryAppCode?: string
      promoId?: string
      promoCode?: string
      promoItems?: { menuId: string; optionId: string | null; quantity: number; optionName?: string | null }[]
    }[]
    tableName: string
    memo?: string
    discountAmt: number
    discountReason: string
    serviceAmt?: number
    serviceReason?: string
    memberId?: number
    memberNo?: string
    couponCode?: string
    couponDiscountAmt?: number
    appliedCoupons?: PosAppliedCoupon[]
    tierDiscountAmt?: number
    memberTierCode?: string
    collabDiscountAmt?: number
    collabCampaignId?: string
    pointUsed?: number
    /** 홀 주문 인원 (매출 분석용) */
    guestCount?: number
    /** 테이블에 이미 열린 주문이 있으면 해당 주문 id */
    existingOrderId?: number
  }) => void
  /** 홀·포장 예약금(메뉴 없이 금액만) */
  onAdvanceDeposit?: (payload: PosAdvanceDepositSubmit) => void | Promise<boolean | void>
  /** 포장 주문 결제 완료 시 (기존 주문에 결제 반영, 테이블과 동일 결제 모달) */
  onDeliveryOrderComplete?: (payload: {
    items: CartPanelOrderLinePayload[]
    orderLabel: string
    memo?: string
    discountAmt?: number
    discountReason?: string
    serviceAmt?: number
    serviceReason?: string
    payment?: CartPanelPaymentPayload
    splitReceipts?: CartPanelSplitReceiptPayload[]
    memberId?: number
    memberNo?: string
    couponCode?: string
    couponDiscountAmt?: number
    appliedCoupons?: PosAppliedCoupon[]
    tierDiscountAmt?: number
    memberTierCode?: string
    collabDiscountAmt?: number
    collabCampaignId?: string
    pointUsed?: number
    depositAmt?: number
    depositPhone?: string
  }, existingOrderId?: number) => CartPanelOrderCompleteResult
  /** 포장 주문 결제 완료 시 (기존 주문에 결제 반영, 테이블과 동일 결제 모달) */
  onTakeoutOrderComplete?: (payload: {
    items: CartPanelOrderLinePayload[]
    orderLabel: string
    memo?: string
    discountAmt?: number
    discountReason?: string
    serviceAmt?: number
    serviceReason?: string
    payment?: CartPanelPaymentPayload
    splitReceipts?: CartPanelSplitReceiptPayload[]
    memberId?: number
    memberNo?: string
    couponCode?: string
    couponDiscountAmt?: number
    appliedCoupons?: PosAppliedCoupon[]
    tierDiscountAmt?: number
    memberTierCode?: string
    collabDiscountAmt?: number
    collabCampaignId?: string
    pointUsed?: number
    depositAmt?: number
    depositPhone?: string
  }, existingOrderId?: number) => CartPanelOrderCompleteResult
  /** 홀 주문 결제 완료 시. existingOrderId 있으면 해당 주문에 결제만 반영(updatePosOrder) */
  onDineInOrderComplete?: (payload: {
    items: CartPanelOrderLinePayload[]
    tableName: string
    memo?: string
    discountAmt?: number
    discountReason?: string
    serviceAmt?: number
    serviceReason?: string
    payment?: CartPanelPaymentPayload
    splitReceipts?: CartPanelSplitReceiptPayload[]
    memberId?: number
    memberNo?: string
    couponCode?: string
    couponDiscountAmt?: number
    appliedCoupons?: PosAppliedCoupon[]
    tierDiscountAmt?: number
    memberTierCode?: string
    collabDiscountAmt?: number
    collabCampaignId?: string
    pointUsed?: number
    /** 선불: 결제 후 테이블 유지. 후불: 결제 시 테이블 초기화 */
    isPrepaid?: boolean
    guestCount?: number
    depositAmt?: number
    depositPhone?: string
    /** 손님 폰 QR 부분 입금 — 저장 시 payment_qr에 더함 */
    prepaidQrAmt?: number
  }, existingOrderId?: number) => CartPanelOrderCompleteResult
  /** 배달/포장 주문 결제 완료 시 */
  onNonDineOrderComplete?: (payload: {
    orderType: 'delivery' | 'takeout'
    orderLabel: string
    items: CartPanelOrderLinePayload[]
    memo?: string
    discountAmt?: number
    discountReason?: string
    serviceAmt?: number
    serviceReason?: string
    payment?: CartPanelPaymentPayload
    splitReceipts?: CartPanelSplitReceiptPayload[]
    memberId?: number
    memberNo?: string
    couponCode?: string
    couponDiscountAmt?: number
    appliedCoupons?: PosAppliedCoupon[]
    tierDiscountAmt?: number
    memberTierCode?: string
    collabDiscountAmt?: number
    collabCampaignId?: string
    pointUsed?: number
  }) => CartPanelOrderCompleteResult
  /** 주문 버튼으로 이미 전송된 주문 ID (결제 시 해당 주문에 결제 반영용) */
  pendingOrderId?: number | null
  /** 최종 가격 반영 옵션(부가세/서비스비/카드비/기타) */
  pricingAdjustments?: PosPricingAdjustments
  /**
   * 터미널 등: ref 외에 layout effect로 imperative API를 등록해
   * 태블릿에서 forwardRef 타이밍보다 먼저 메뉴 탭이 오는 경우에도 담기가 동작하도록 함.
   */
  onImperativeBridge?: (api: CartPanelHandle | null) => void
  debugOwner?: 'inline-mobile' | 'side-panel' | 'inline-delivery' | 'inline-takeout' | 'unknown'
  /** 터미널: 줄 단위 장바구니만 부모 단일 상태와 동기화 (좁은/넓은 패널 공유) */
  cartItems?: OrderItem[]
  setCartItems?: Dispatch<SetStateAction<OrderItem[]>>
  /** 협업 할인: 장바구니 줄·메뉴 대분류 매칭용 */
  posMenus?: PosMenu[]
  /** 터미널 고객 모니터: 결제 모달이 열려 있을 때 수단별 입력 금액 브로드캐스트 */
  onCustomerDisplayPaymentDraftChange?: (draft: CartPanelPaymentPayload | null) => void
  /** 결제 모달을 열기 직전 (최종 홀 주문서 자동 인쇄 등) */
  onBeforeOpenPayment?: (payload: CartPanelBeforePaymentReceiptPayload) => void | Promise<void>
  /** 터미널 투어: 결제 Dialog 열림 (데모) */
  onPaymentModalOpenChange?: (open: boolean) => void
  /** 터미널 투어: 결제 모달의 현재 탭 */
  onPaymentTabChange?: (tab: PaymentMethodTab) => void
  /** 터미널 투어: 세금계산서 토글 상태 */
  onTaxInvoiceToggleChange?: (enabled: boolean) => void
  /** 터미널 투어: 결제 완료 버튼이 실제 실행됨 */
  onPaymentComplete?: () => void
  /**
   * 더치·분할 결제에서 인원별 결제가 확정될 때(현금 포함 시).
   * 터미널에서 즉시 돈통을 열어 거스름돈을 받을 수 있게 함.
   */
  onSplitCashPaymentStep?: (payment: CartPanelPaymentPayload) => void
  /**
   * 더치페이 「일부 결제」 = 손님 1명분 즉시 결제.
   * 카드는 EDC 승인, QR은 KBank QR 입금 확인까지 기다린 뒤 결과를 돌려준다.
   * 지정 시 각 단계를 `pos_order_split_payments`에 기록하고 최종 결제에서 재청구하지 않는다.
   */
  onSplitStepExternalSettle?: (input: {
    payment: CartPanelPaymentPayload
    orderType?: string
    orderLabel?: string
  }) => Promise<PosSplitExternalSettleResult>
  /** 손님 1명분 QR 대기 중 취소 (은행 QR Cancel) */
  onSplitStepCancelQr?: () => void
  /**
   * LinkPOS 단말 승인 매장(수기 아님)일 때
   * 「EDC에서 결제 완료」수동 마감 버튼 표시.
   */
  linkposCardTerminalEnabled?: boolean
  /** 터미널 데모: 홀에서 손님 수가 0이면 지정 값으로(투어 주문 버튼) */
  posDineInDemoDefaultGuestCount?: number
  /**
   * 홀(테이블) 주문 시 손님 수 필수. 기본 true.
   * false면 guestCount 0이어도 주문 가능.
   */
  requireGuestCount?: boolean
  /** 터미널 투어 등: 홀 손님 수 변경 시 부모 동기 */
  onGuestCountChange?: (guestCount: number) => void
  /**
   * 터미널: 결제 후 거스름 안내를 부모(사이드 패널 언마운트 후에도 유지)에서 표시.
   * 지정 시 CartPanel 내부 다이얼로그는 렌더하지 않음.
   */
  onPostPaymentCashChange?: (baht: number | null) => void
}

type CartItem = OrderItem

export const CartPanel = forwardRef<CartPanelHandle, CartPanelProps>(function CartPanel({
  stores: _stores,
  currentStoreId,
  selectedTable,
  onStoreChange: _onStoreChange,
  t: tProp,
  lockOrderType,
  orderType: orderTypeProp,
  deliveryApp: deliveryAppProp,
  deliveryAppName: deliveryAppNameProp,
  deliveryOrderNo: deliveryOrderNoProp,
  takeoutLabel: takeoutLabelProp,
  cartSessionTableId: cartSessionTableIdProp,
  dineInMultiFloorLayout = false,
  onBackToTableSelection,
  defaultQrPayType,
  cryptoPaymentSettings = null,
  onCryptoDepositDisplayChange,
  posBackendActionInFlight = false,
  onOrderSubmit,
  onAdvanceDeposit,
  onTakeoutOrderComplete,
  onDeliveryOrderComplete,
  onDineInOrderComplete,
  onNonDineOrderComplete,
  pendingOrderId,
  pricingAdjustments,
  onImperativeBridge,
  debugOwner = 'unknown',
  cartItems: cartItemsProp,
  setCartItems: setCartItemsProp,
  posMenus,
  onCustomerDisplayPaymentDraftChange,
  onBeforeOpenPayment,
  onPaymentModalOpenChange,
  onPaymentTabChange,
  onTaxInvoiceToggleChange,
  onPaymentComplete,
  onSplitCashPaymentStep,
  onSplitStepExternalSettle,
  onSplitStepCancelQr,
  linkposCardTerminalEnabled = false,
  posDineInDemoDefaultGuestCount,
  requireGuestCount = true,
  onGuestCountChange,
  onPostPaymentCashChange,
}, ref) {
  const { currentStep, showTourStepOverlay } = usePosTour()
  const { auth } = useAuth()
  const { lang } = useLang()
  const tDefault = useT(lang)
  const t = tProp ?? tDefault
  const { requestDrawerPinAuth } = usePosCashDrawerOpen()
  const scrollIntoViewOnFocus = useScrollIntoViewOnFocus()
  const tr = (key: string, fallback: string) => {
    const v = t(key)
    return !v || v === key ? fallback : v
  }
  const trMenuLine = (s: string) => translatePosMenuLineForReceipt(s, t)

  const [orderTypeInternal, setOrderTypeInternal] = useState<CartOrderType>('dine-in')
  const orderType = lockOrderType && orderTypeProp != null ? orderTypeProp : orderTypeInternal
  const canSubmit =
    !lockOrderType ||
    (orderType === 'dine-in'
      ? !!selectedTable
      : orderType === 'delivery'
        ? !!deliveryAppProp && !!String(deliveryOrderNoProp || '').trim()
        : true)
  const tableIdForCartSessionKey =
    orderType === 'dine-in'
      ? (cartSessionTableIdProp ?? selectedTable?.id ?? '')
      : (selectedTable?.id ?? '')
  const cartItemsCacheKey = getPosCartSessionKey({
    currentStoreId,
    orderType,
    selectedTableId: tableIdForCartSessionKey,
    deliveryApp: deliveryAppProp,
    deliveryOrderNo: deliveryOrderNoProp,
    takeoutLabel: takeoutLabelProp,
  })
  const isCartControlled = cartItemsProp !== undefined && setCartItemsProp !== undefined
  /** 터미널: 배달/포장 상세 패널 → 카트 전환 시 `pendingOrderId` prop 한 틱 늦음·effect 미실행 대비 */
  const checkoutExistingPosOrderIdRef = useRef<number | null>(null)
  /** 기존 주문 오픈 시각 — overnight 결제 확인용 */
  const checkoutOrderCreatedAtRef = useRef<string | null>(null)
  /** 기존 pos_orders 행에 매장 결제 등 → 전체 결제 UI(현금/카드). 신규 배달(플랫폼 결제)만 단순 안내 다이얼로그 */
  const [isExistingOrderCheckout, setIsExistingOrderCheckout] = useState(false)
  const [internalCartItems, setInternalCartItems] = useState<CartItem[]>(() => {
    if (cartItemsProp !== undefined && setCartItemsProp !== undefined) return []
    return clonePosCartItems(peekPosCartItemsCache(cartItemsCacheKey) ?? [])
  })
  const cartItems = isCartControlled ? cartItemsProp! : internalCartItems
  const setCartItems = isCartControlled ? setCartItemsProp! : setInternalCartItems
  const [takeoutSlot, setTakeoutSlot] = useState<string>('1')
  const [takeoutMemberName, setTakeoutMemberName] = useState('')
  const [selectedMemberId, setSelectedMemberId] = useState('')
  const [memberKeyword, setMemberKeyword] = useState('')
  const [memberOptions, setMemberOptions] = useState<{ value: string; label: string }[]>([])
  const [memberMap, setMemberMap] = useState<Record<string, { id: number; memberNo: string; name: string; phone: string; email: string; tierCode: string }>>({})
  const [tierDiscountRates, setTierDiscountRates] = useState<Record<string, number>>({})
  const [tierNames, setTierNames] = useState<Record<string, string>>({})
  const [tierDiscountPolicy, setTierDiscountPolicy] = useState<MemberTierDiscountPolicy>(
    DEFAULT_MEMBER_TIER_DISCOUNT_POLICY
  )
  const [, setRecentMemberIds] = useState<string[]>([])
  const [membersLoading, setMembersLoading] = useState(false)
  const [guestCount, setGuestCount] = useState(0)
  const [guestDirectOpen, setGuestDirectOpen] = useState(false)
  const [guestDirectValue, setGuestDirectValue] = useState('10')
  const [customerMemo, setCustomerMemo] = useState('')
  const displayCustomerMemo = useMemo(
    () => formatMemberPortalReceiptMemo(customerMemo, t, lang),
    [customerMemo, t, lang]
  )
  const [customerMemoDraft, setCustomerMemoDraft] = useState('')
  const [couponCode, setCouponCode] = useState('')
  const pendingMemberCouponQrRawRef = useRef<string | null>(null)
  const lastScanBeepAtRef = useRef(0)
  const couponUsbScanBufferRef = useRef({ chars: '', lastAt: 0 })
  const memberScanInputRef = useRef<HTMLInputElement>(null)
  const paymentMemberScanInputRef = useRef<HTMLInputElement>(null)
  const couponScanInputRef = useRef<HTMLInputElement>(null)
  const [memberScanFlash, setMemberScanFlash] = useState<PosScanFieldFlash>(null)
  const [couponScanFlash, setCouponScanFlash] = useState<PosScanFieldFlash>(null)
  const scanFieldFlashTimerRef = useRef<number | null>(null)
  const lastPosActivityRef = useRef(Date.now())
  const memberScanAutoSubmitRef = useRef<string | null>(null)
  const couponScanAutoSubmitRef = useRef<string | null>(null)
  const memberFieldCouponAutoRef = useRef<string | null>(null)
  const [couponQuantityInput, setCouponQuantityInput] = useState('1')
  const couponQuantity = Math.max(1, Math.min(99, parseIntegerInput(couponQuantityInput, 1)))
  const [appliedCoupons, setAppliedCoupons] = useState<PosAppliedCoupon[]>([])
  const [couponQrScannerOpen, _setCouponQrScannerOpen] = useState(false)
  const couponQrScannerOpenRef = useRef(false)
  const couponQrScannerClosingRef = useRef(false)
  const setCouponQrScannerOpen = useCallback((open: boolean) => {
    if (!open && couponQrScannerOpenRef.current) {
      couponQrScannerClosingRef.current = true
      couponQrScannerOpenRef.current = false
      _setCouponQrScannerOpen(false)
      window.setTimeout(() => {
        couponQrScannerClosingRef.current = false
      }, 350)
      return
    }
    couponQrScannerOpenRef.current = open
    _setCouponQrScannerOpen(open)
  }, [])
  const isCouponQrScannerOverlayActive = useCallback(
    () => couponQrScannerOpenRef.current || couponQrScannerClosingRef.current,
    []
  )
  const [pointUsed, setPointUsed] = useState('')
  const [couponMessage, setCouponMessage] = useState('')
  const [discountType, setDiscountType] = useState<'percent' | 'fixed'>('percent')
  const [discountValueInput, setDiscountValueInput] = useState('')
  const discountValue = parsePosDiscountValueInput(discountValueInput, discountType)
  const [discountReason, setDiscountReason] = useState('')
  const [lineDiscountModeByItemId, setLineDiscountModeByItemId] = useState<Record<string, MenuLineDiscountMode>>({})
  const [lineDiscountPctByItemId, setLineDiscountPctByItemId] = useState<Record<string, number>>({})
  const [lastDiscountTargetId, setLastDiscountTargetId] = useState<string | null>(null)
  const lastDiscountTargetIdRef = useRef<string | null>(null)
  const manualDiscountCardRef = useRef<HTMLDivElement | null>(null)
  /** 결제 모달 금액·할인·포인트 입력 중 자동 합계 덮어쓰기·스캔 포커스가 키보드를 끊지 않도록 */
  const paymentAmountInputFocusedRef = useRef(false)
  /**
   * 금액 입력을 한 번이라도 시작하면 스캔 autofocus를 세션 락.
   * (타이머 grace만으로는 OSK/리렌더 레이스에 뚫려 한 글자마다 끊김이 재발함)
   * 회원·쿠폰 스캔 칸을 직접 포커스하면 해제.
   */
  const paymentAmountLocksScanRef = useRef(false)
  const paymentAmountInputBlurTimerRef = useRef<number | null>(null)
  const activePaymentAmountInputRef = useRef<HTMLInputElement | null>(null)
  const lastPaymentAmountInputAtRef = useRef(0)
  const PAYMENT_AMOUNT_INPUT_BLUR_MS = 320
  const PAYMENT_AMOUNT_TYPING_GRACE_MS = 800
  const isPaymentAmountInputEl = useCallback(
    (el: Element | null | undefined): el is HTMLInputElement =>
      el instanceof HTMLInputElement && el.dataset.posPaymentAmount === '1',
    []
  )
  const [discountPaymentSyncTick, setDiscountPaymentSyncTick] = useState(0)
  const bumpDiscountPaymentSync = useCallback(() => {
    setDiscountPaymentSyncTick((t) => t + 1)
  }, [])
  const markPaymentAmountInputFocused = useCallback((el?: HTMLInputElement | null) => {
    if (paymentAmountInputBlurTimerRef.current != null) {
      window.clearTimeout(paymentAmountInputBlurTimerRef.current)
      paymentAmountInputBlurTimerRef.current = null
    }
    if (el) activePaymentAmountInputRef.current = el
    lastPaymentAmountInputAtRef.current = Date.now()
    paymentAmountInputFocusedRef.current = true
    paymentAmountLocksScanRef.current = true
  }, [])
  const isActivelyEditingPaymentAmount = useCallback(() => {
    if (paymentAmountInputFocusedRef.current) return true
    if (Date.now() - lastPaymentAmountInputAtRef.current < PAYMENT_AMOUNT_TYPING_GRACE_MS) return true
    return isPaymentAmountInputEl(document.activeElement)
  }, [isPaymentAmountInputEl])
  /** 스캔 자동 focus 호출 금지 — 세션 락 + 타이핑 가드 (하드 락) */
  const blockScanAutofocusNow = useCallback(() => {
    if (paymentAmountLocksScanRef.current) return true
    if (paymentAmountInputFocusedRef.current) return true
    if (Date.now() - lastPaymentAmountInputAtRef.current < PAYMENT_AMOUNT_TYPING_GRACE_MS) return true
    return isPaymentAmountInputEl(document.activeElement)
  }, [isPaymentAmountInputEl])
  const releasePaymentAmountScanLock = useCallback(() => {
    paymentAmountLocksScanRef.current = false
  }, [])
  const restorePaymentAmountInputFocus = useCallback((el: HTMLInputElement) => {
    window.requestAnimationFrame(() => {
      if (document.activeElement !== el) {
        el.focus({ preventScroll: true })
      }
    })
  }, [])
  const handlePaymentBahtInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>, apply: (formatted: string) => void) => {
      const el = e.currentTarget
      markPaymentAmountInputFocused(el)
      const raw = e.target.value
      const caret = el.selectionStart ?? raw.length
      const formatted = formatBahtInputDisplay(raw)
      const nextCaret = selectionAfterBahtFormat(raw, caret, formatted)
      apply(formatted)
      window.requestAnimationFrame(() => {
        if (document.activeElement !== el) {
          el.focus({ preventScroll: true })
        }
        try {
          el.setSelectionRange(nextCaret, nextCaret)
        } catch {
          /* ignore */
        }
      })
    },
    [markPaymentAmountInputFocused]
  )
  const handlePaymentIntegerInputChange = useCallback(
    (
      e: React.ChangeEvent<HTMLInputElement>,
      apply: (formatted: string) => void,
      maxDigits = 6
    ) => {
      const el = e.currentTarget
      markPaymentAmountInputFocused(el)
      apply(formatIntegerInputDisplay(e.target.value, maxDigits))
      restorePaymentAmountInputFocus(el)
    },
    [markPaymentAmountInputFocused, restorePaymentAmountInputFocus]
  )
  const bindPaymentAmountInputFocus = useCallback(
    (opts?: { syncPaymentOnBlur?: boolean }) => ({
      'data-pos-payment-amount': '1' as const,
      onPointerDown: (e: React.PointerEvent<HTMLInputElement>) => {
        markPaymentAmountInputFocused(e.currentTarget)
      },
      onFocus: (e: React.FocusEvent<HTMLInputElement>) => {
        markPaymentAmountInputFocused(e.currentTarget)
      },
      onBlur: () => {
        if (paymentAmountInputBlurTimerRef.current != null) {
          window.clearTimeout(paymentAmountInputBlurTimerRef.current)
        }
        // 태블릿·OSK·윈도우 POS: Dialog/가상키보드 blur 직후 합계 덮어쓰기·스캔 포커스가 끊기지 않게
        paymentAmountInputBlurTimerRef.current = window.setTimeout(() => {
          paymentAmountInputBlurTimerRef.current = null
          if (isPaymentAmountInputEl(document.activeElement)) return
          const recentlyTyping =
            Date.now() - lastPaymentAmountInputAtRef.current < PAYMENT_AMOUNT_TYPING_GRACE_MS
          if (recentlyTyping) {
            const el = activePaymentAmountInputRef.current
            if (el) {
              el.focus({ preventScroll: true })
              return
            }
          }
          activePaymentAmountInputRef.current = null
          paymentAmountInputFocusedRef.current = false
          if (opts?.syncPaymentOnBlur) bumpDiscountPaymentSync()
        }, PAYMENT_AMOUNT_INPUT_BLUR_MS)
      },
    }),
    [bumpDiscountPaymentSync, isPaymentAmountInputEl, markPaymentAmountInputFocused]
  )

  const triggerScanFieldFeedback = useCallback(
    (field: 'member' | 'coupon', outcome: 'success' | 'error') => {
      playPosScanBeep(outcome, lastScanBeepAtRef)
      const setter = field === 'member' ? setMemberScanFlash : setCouponScanFlash
      setter(outcome)
      if (scanFieldFlashTimerRef.current != null) {
        window.clearTimeout(scanFieldFlashTimerRef.current)
      }
      scanFieldFlashTimerRef.current = window.setTimeout(() => {
        setter(null)
        scanFieldFlashTimerRef.current = null
      }, POS_SCAN_FIELD_FLASH_MS)
    },
    []
  )
  const paymentMethodSectionRef = useRef<HTMLDivElement | null>(null)
  const dutchMenuPanelRef = useRef<HTMLDivElement | null>(null)
  const splitModePrevRef = useRef<'amount' | 'menu'>('amount')
  const manualDiscountFlashTimerRef = useRef<number | null>(null)
  const [manualDiscountFlash, setManualDiscountFlash] = useState(false)
  const [collabOptions, setCollabOptions] = useState<
    { id: string; topic: string; campaignNo?: string; collabDetail: MarketingCollabDetail }[]
  >([])
  const [appliedCollabId, setAppliedCollabId] = useState<string | null>(null)
  const [collabQuantity, setCollabQuantity] = useState(1)
  const [showPaymentModal, setShowPaymentModal] = useState(false)

  /** 금액 입력 세션 락: 스캔칸 직접 포커스 시 해제 / 모달 닫히면 해제 */
  useEffect(() => {
    if (!showPaymentModal) {
      paymentAmountLocksScanRef.current = false
      return
    }
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target
      if (!(t instanceof HTMLElement)) return
      if (t.closest('[data-pos-member-scan="1"], [data-pos-coupon-scan="1"]')) {
        releasePaymentAmountScanLock()
      }
    }
    document.addEventListener('focusin', onFocusIn, true)
    return () => document.removeEventListener('focusin', onFocusIn, true)
  }, [releasePaymentAmountScanLock, showPaymentModal])

  const refocusActiveScanInput = useCallback(() => {
    window.setTimeout(() => {
      if (couponQrScannerOpenRef.current) return
      if (blockScanAutofocusNow()) return
      if (showPaymentModal) couponScanInputRef.current?.focus()
      else memberScanInputRef.current?.focus()
    }, 60)
  }, [blockScanAutofocusNow, showPaymentModal])
  const finishMemberScanInput = useCallback(
    (outcome: 'success' | 'error') => {
      triggerScanFieldFeedback('member', outcome)
      setMemberKeyword('')
      memberScanAutoSubmitRef.current = null
      pendingMemberCouponQrRawRef.current = null
      couponUsbScanBufferRef.current = { chars: '', lastAt: 0 }
      refocusActiveScanInput()
    },
    [refocusActiveScanInput, triggerScanFieldFeedback]
  )
  const finishCouponScanInput = useCallback(
    (outcome: 'success' | 'error') => {
      triggerScanFieldFeedback('coupon', outcome)
      couponScanAutoSubmitRef.current = null
      pendingMemberCouponQrRawRef.current = null
      couponUsbScanBufferRef.current = { chars: '', lastAt: 0 }
      if (outcome === 'success') setCouponCode('')
      refocusActiveScanInput()
    },
    [refocusActiveScanInput, triggerScanFieldFeedback]
  )
  /** 결제 확정 직후: 현금 거스름 안내(확인 버튼으로만 닫음). 터미널은 onPostPaymentCashChange로 부모에 위임 */
  const [postPaymentCashChangeBaht, setPostPaymentCashChangeBaht] = useState<number | null>(null)
  const [paymentSubmitInFlight, setPaymentSubmitInFlight] = useState(false)
  const setPostPaymentCashChange = useCallback(
    (baht: number | null) => {
      if (onPostPaymentCashChange) onPostPaymentCashChange(baht)
      else setPostPaymentCashChangeBaht(baht)
    },
    [onPostPaymentCashChange]
  )
  useEffect(() => {
    onPaymentModalOpenChange?.(showPaymentModal)
  }, [showPaymentModal, onPaymentModalOpenChange])
  const [activePaymentTab, setActivePaymentTab] = useState<PaymentMethodTab>('cash')
  const [showManualEdcDialog, setShowManualEdcDialog] = useState(false)
  const [manualEdcSubmitInFlight, setManualEdcSubmitInFlight] = useState(false)
  /** handlePaymentComplete 직전에만 설정 — LinkPOS 재호출 없이 마감 */
  const manualEdcPendingRef = useRef<{ approvalCode: string; traceNo?: string } | null>(null)
  const [payCash, setPayCash] = useState('')
  const [cashTendered, setCashTendered] = useState('')
  /** capture/스냅샷 시 setState 직후 값 누락 방지(더치·일부결제) */
  const cashTenderedRef = useRef('')
  const cashTenderedInputRef = useRef<HTMLInputElement>(null)
  const [payCard, setPayCard] = useState('')
  const [payTrueMoney, setPayTrueMoney] = useState('')
  const [payWeChat, setPayWeChat] = useState('')
  const [payAlipay, setPayAlipay] = useState('')
  const [payUnionPay, setPayUnionPay] = useState('')
  const [payPromptPay, setPayPromptPay] = useState('')
  const [payQrType, setPayQrType] = useState<'THAI_QR' | 'CREDIT_CARD' | 'EDC'>(() => 'THAI_QR')
  useEffect(() => {
    if (defaultQrPayType === 'THAI_QR' || defaultQrPayType === 'EDC') {
      setPayQrType(defaultQrPayType)
    }
  }, [defaultQrPayType, currentStoreId])
  const [payLinePay, setPayLinePay] = useState('')
  const [payShopeePay, setPayShopeePay] = useState('')
  const [payCrypto, setPayCrypto] = useState('')
  const [cryptoMeta, setCryptoMeta] = useState<Record<string, unknown> | null>(null)
  const cryptoTabVisible = isPosCryptoPaymentTabVisible(cryptoPaymentSettings || undefined)
  const [payOther, setPayOther] = useState('')
  const [payDeliveryApp, setPayDeliveryApp] = useState('')
  const [deliveryPaymentChannel, setDeliveryPaymentChannel] = useState<'grab' | 'lineman' | 'shopee'>('grab')
  const [showOtherPayments, setShowOtherPayments] = useState(false)
  /** 관리자 POS 설정 > 결제 관리(pos_payment_method_items)의 qr·other 분류 — POS 기타 세부와 연동 */
  const [posPaymentMethodItems, setPosPaymentMethodItems] = useState<PosPaymentMethodItem[]>([])
  const [posMenuOptions, setPosMenuOptions] = useState<PosMenuOption[]>([])
  const [payAdminLineAmounts, setPayAdminLineAmounts] = useState<Record<string, string>>({})
  const [needTaxInvoice, setNeedTaxInvoice] = useState(false)
  const [showTaxInvoiceDetails, setShowTaxInvoiceDetails] = useState(true)
  const [invoiceCustomerType, setInvoiceCustomerType] = useState<'person' | 'company'>('person')
  const [taxSearchField, setTaxSearchField] = useState<TaxSearchField>('memberNo')
  const [taxSearchKeyword, setTaxSearchKeyword] = useState('')
  const [taxSearchMessage, setTaxSearchMessage] = useState('')
  const [taxMemberNo, setTaxMemberNo] = useState('')
  const [taxMemberRegistry, setTaxMemberRegistry] = useState<Record<string, TaxInvoiceProfile>>({})
  const [taxName, setTaxName] = useState('')
  const [taxId, setTaxId] = useState('')
  const [taxBranchNo, setTaxBranchNo] = useState('')
  const [taxPhone, setTaxPhone] = useState('')
  const [taxEmail, setTaxEmail] = useState('')
  const [taxAddress, setTaxAddress] = useState('')
  const [splitCount, setSplitCount] = useState(2)
  const [splitCountDraft, setSplitCountDraft] = useState<string | null>(null)
  const [splitPaidSteps, setSplitPaidSteps] = useState(0)
  const [showSplit, setShowSplit] = useState(false)
  const [splitMode, setSplitMode] = useState<'amount' | 'menu'>('amount')
  const [amountSplitTargetPerson, setAmountSplitTargetPerson] = useState(0)
  const [amountSplitPaidByPerson, setAmountSplitPaidByPerson] = useState<number[]>([])
  const [menuSplitTargetPerson, setMenuSplitTargetPerson] = useState(0)
  const [menuSplitAssigned, setMenuSplitAssigned] = useState<Record<string, number[]>>({})
  /** 메뉴 기준 1단계: 인원 확정 전 선택 수량(메뉴 → 명 → 결제) */
  const [menuSplitPendingQty, setMenuSplitPendingQty] = useState<Record<string, number>>({})
  const [menuSplitPaidByPerson, setMenuSplitPaidByPerson] = useState<number[]>([])
  const menuSplitAutoAppliedKeyRef = useRef<string>('')
  const splitPaymentsByPersonRef = useRef<(CartPanelPaymentPayload | undefined)[]>([])
  const [splitMemberIdByPerson, setSplitMemberIdByPerson] = useState<string[]>([])
  const [splitCollabJoinByPerson, setSplitCollabJoinByPerson] = useState<boolean[]>([])
  const [splitCaptureTick, setSplitCaptureTick] = useState(0)
  const splitDraftAssignedRef = useRef<{ target: MoveTarget; amount: number; personIdx: number | null } | null>(null)
  /** 더치 손님별 즉시 결제(카드 EDC·QR 그 자리 승인) — 결제된 손님이 있으면 인원·모드 변경 잠금 */
  const splitImmediateSettleEnabled = Boolean(onSplitStepExternalSettle)
  const splitSessionIdRef = useRef('')
  const splitStepsRef = useRef<PosSplitStepSettlement[]>([])
  const splitLockedRef = useRef(false)
  const [splitSettledStepCount, setSplitSettledStepCount] = useState(0)
  const [splitStepInFlight, setSplitStepInFlight] = useState<null | 'card' | 'qr'>(null)
  const splitStepBusyRef = useRef(false)
  const splitPersistPendingRef = useRef<Promise<unknown>[]>([])
  const splitRestoreCheckedForOrderRef = useRef<number | null>(null)
  const splitSessionLocked = splitImmediateSettleEnabled && splitSettledStepCount > 0
  const [menuNameTooltipOpen, setMenuNameTooltipOpen] = useState<string | null>(null)
  const [editingNoteItemId, setEditingNoteItemId] = useState<string | null>(null)
  const [editingCustomerMemo, setEditingCustomerMemo] = useState(false)
  const [paymentTableNameOverride, setPaymentTableNameOverride] = useState<string | null>(null)
  const [isPrepaid, setIsPrepaid] = useState(false)
  const [showAdvanceDepositDialog, setShowAdvanceDepositDialog] = useState(false)
  /** 예약금은 메뉴 없이 따로 받는 돈 — 기존 주문에 추가 주문 중에는 숨긴다 */
  const showDineInDepositButton =
    orderType === 'dine-in' &&
    Boolean(onAdvanceDeposit) &&
    normalizeExistingPosOrderId(selectedTable?.order?.id) == null &&
    normalizeExistingPosOrderId(pendingOrderId) == null
  const [checkoutDepositAmt, setCheckoutDepositAmt] = useState(0)
  const [checkoutPrepaidQrAmt, setCheckoutPrepaidQrAmt] = useState(0)
  const [checkoutDepositPhone, setCheckoutDepositPhone] = useState('')
  const prevSelectedTableIdRef = useRef<string | null>(selectedTable?.id ?? null)
  const instanceIdRef = useRef(`cart-${Math.random().toString(36).slice(2, 10)}`)
  const cartItemsRef = useRef<CartItem[]>(cartItems)
  cartItemsRef.current = cartItems
  /** 기존 주문 결제 모달: setCartItems 직후·플로어 복귀 effect로 카트가 비어도 제출 품목 유지 */
  const checkoutItemsSnapshotRef = useRef<CartItem[]>([])
  const captureCheckoutItemsSnapshot = (lines: CartItem[]) => {
    if (Array.isArray(lines) && lines.length > 0) {
      checkoutItemsSnapshotRef.current = lines
    }
  }
  const resolveCheckoutItemsForSubmit = (): CartItem[] => {
    if (cartItems.length > 0) return cartItems
    return checkoutItemsSnapshotRef.current
  }

  useEffect(() => {
    if (!showPaymentModal) return
    onPaymentTabChange?.(activePaymentTab)
  }, [showPaymentModal, activePaymentTab, onPaymentTabChange])

  useEffect(() => {
    if (!showPaymentModal) return
    onTaxInvoiceToggleChange?.(needTaxInvoice)
  }, [showPaymentModal, needTaxInvoice, onTaxInvoiceToggleChange])

  const adminQrLines = useMemo(
    () =>
      posPaymentMethodItems
        .filter((i) => i.category === 'qr' && !i.hidden)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [posPaymentMethodItems]
  )
  const adminOtherLines = useMemo(
    () =>
      posPaymentMethodItems
        .filter((i) => i.category === 'other' && !i.hidden)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [posPaymentMethodItems]
  )
  const adminPaymentLines = useMemo(() => [...adminQrLines, ...adminOtherLines], [adminQrLines, adminOtherLines])
  const useAdminPaymentLines = adminPaymentLines.length > 0
  const adminPaymentLinesRef = useRef(adminPaymentLines)
  adminPaymentLinesRef.current = adminPaymentLines

  useEffect(() => {
    if (!currentStoreId?.trim()) {
      setPosPaymentMethodItems([])
      return
    }
    getPosPaymentMethodItems({ storeCode: currentStoreId })
      .then((list) => setPosPaymentMethodItems(Array.isArray(list) ? list : []))
      .catch(() => setPosPaymentMethodItems([]))
  }, [currentStoreId])

  useEffect(() => {
    if (!showPaymentModal || !currentStoreId?.trim()) return
    let cancelled = false
    getPosCollabCampaigns({ storeCode: currentStoreId })
      .then((rows) => {
        if (cancelled) return
        setCollabOptions(rows)
        setAppliedCollabId((prev) => (prev && rows.some((r) => r.id === prev) ? prev : null))
      })
      .catch(() => {
        if (!cancelled) setCollabOptions([])
      })
    return () => {
      cancelled = true
    }
  }, [showPaymentModal, currentStoreId])

  useEffect(() => {
    setPayAdminLineAmounts((prev) => {
      const next: Record<string, string> = {}
      for (const i of adminPaymentLines) next[i.id] = prev[i.id] ?? '0'
      return next
    })
  }, [adminPaymentLines])

  /** 비제어 모드: 패널 전환 시 캐시에 즉시 반영 (제어 모드는 부모가 진실) */
  useLayoutEffect(() => {
    if (isCartControlled) return
    const key = cartItemsCacheKey
    return () => {
      replacePosCartItemsCache(key, clonePosCartItems(cartItemsRef.current))
    }
  }, [cartItemsCacheKey, isCartControlled])

  useEffect(() => {
    if (isCartControlled) return
    if (orderType !== 'dine-in') {
      setCartItems(clonePosCartItems(peekPosCartItemsCache(cartItemsCacheKey) ?? []))
      return
    }
    const fromNew = clonePosCartItems(peekPosCartItemsCache(cartItemsCacheKey) ?? [])
    if (fromNew.length > 0) {
      setCartItems(fromNew)
      return
    }
    const dineInWithTakeoutTail = `${currentStoreId}|dine-in|${tableIdForCartSessionKey}|||${takeoutLabelProp ?? ''}`
    const fromTakeoutTail = clonePosCartItems(peekPosCartItemsCache(dineInWithTakeoutTail) ?? [])
    if (fromTakeoutTail.length > 0) {
      setCartItems(fromTakeoutTail)
      return
    }
    const legacyKey = `${currentStoreId}|dine-in|${tableIdForCartSessionKey}|${deliveryAppProp ?? ''}|${deliveryOrderNoProp ?? ''}|${takeoutLabelProp ?? ''}`
    if (legacyKey === cartItemsCacheKey) {
      setCartItems(fromNew)
      return
    }
    setCartItems(clonePosCartItems(peekPosCartItemsCache(legacyKey) ?? []))
  }, [
    cartItemsCacheKey,
    orderType,
    currentStoreId,
    tableIdForCartSessionKey,
    deliveryAppProp,
    deliveryOrderNoProp,
    takeoutLabelProp,
    isCartControlled,
  ])

  useEffect(() => {
    if (isCartControlled) return
    replacePosCartItemsCache(cartItemsCacheKey, clonePosCartItems(cartItems))
  }, [cartItemsCacheKey, cartItems, isCartControlled])

  useEffect(() => {
    if (showPaymentModal && orderType === 'dine-in') {
      const hasExistingOrder =
        isExistingOrderCheckout || normalizeExistingPosOrderId(pendingOrderId) != null
      setIsPrepaid(!hasExistingOrder)
    }
  }, [showPaymentModal, orderType, pendingOrderId, isExistingOrderCheckout])

  const subtotal = cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0)
  const subtotalRef = useRef(subtotal)
  subtotalRef.current = subtotal
  useEffect(() => {
    const migrateUnitKeyToLine = (
      key: string,
      value: string | number
    ): { key: string; value: string | number } | null => {
      if (isActiveDiscountSelectionKey(key, cartItems)) return { key, value }
      const parsed = parseDiscountUnitKey(key)
      if (parsed.unitIndex !== 0) return null
      const item = cartItems.find((row) => row.id === parsed.itemId)
      if (!item) return null
      if (discountUnitCount(item.quantity) > 1) return null
      return { key: parsed.itemId, value }
    }
    setLineDiscountModeByItemId((prev) => {
      let changed = false
      const next: Record<string, MenuLineDiscountMode> = {}
      for (const [id, mode] of Object.entries(prev)) {
        const migrated = migrateUnitKeyToLine(id, mode)
        if (!migrated) {
          changed = true
          continue
        }
        if (migrated.key !== id) changed = true
        next[migrated.key] = migrated.value as MenuLineDiscountMode
      }
      return changed ? next : prev
    })
    setLineDiscountPctByItemId((prev) => {
      let changed = false
      const next: Record<string, number> = {}
      for (const [id, pct] of Object.entries(prev)) {
        const migrated = migrateUnitKeyToLine(id, pct)
        if (!migrated) {
          changed = true
          continue
        }
        if (migrated.key !== id) changed = true
        next[migrated.key] = Number(migrated.value) || 0
      }
      return changed ? next : prev
    })
  }, [cartItems])
  const setLineDiscountModeForItem = useCallback((itemId: string, nextMode: MenuLineDiscountMode) => {
    const parsed = parseDiscountUnitKey(itemId)
    const lineId = parsed.itemId || itemId
    const line = cartItems.find((row) => row.id === lineId)
    const unitCount = discountUnitCount(line?.quantity ?? 1)
    setLineDiscountModeByItemId((prev) =>
      nextDiscountModesForTargetChange({
        prev,
        targetKey: itemId,
        nextMode,
        itemId: lineId,
        unitCount,
      })
    )
    if (nextMode === 'discount') {
      lastDiscountTargetIdRef.current = itemId
      setLastDiscountTargetId(itemId)
      const brush = discountType === 'percent' ? normalizeLineDiscountPct(discountValue) : 0
      setLineDiscountPctByItemId((prev) => {
        let next = prev
        if (parsed.unitIndex != null && unitCount > 1) {
          next = explodeLineDiscountPctsToUnits(next, lineId, unitCount)
        }
        if (brush > 0 && normalizeLineDiscountPct(next[itemId]) <= 0) {
          if (next === prev) next = { ...prev }
          next[itemId] = brush
        }
        return next
      })
      return
    }
    setLineDiscountPctByItemId((prev) => {
      let next = prev
      if (parsed.unitIndex != null && unitCount > 1) {
        next = explodeLineDiscountPctsToUnits(next, lineId, unitCount)
      }
      if (!(itemId in next) && !(lineId in next)) return next
      const copy = { ...next }
      delete copy[itemId]
      if (parsed.unitIndex == null) {
        for (let i = 0; i < Math.max(unitCount, 1); i++) {
          delete copy[buildDiscountUnitKey(lineId, i)]
        }
        delete copy[lineId]
      }
      return copy
    })
    if (lastDiscountTargetIdRef.current === itemId) {
      lastDiscountTargetIdRef.current = null
      setLastDiscountTargetId(null)
    }
  }, [cartItems, discountType, discountValue])
  const serviceDiscountAmt = useMemo(() => {
    return cartItems.reduce((sum, item) => {
      if ((lineDiscountModeByItemId[item.id] ?? 'none') !== 'service') return sum
      return sum + Math.max(0, Number(item.price) || 0) * Math.max(0, Number(item.quantity) || 0)
    }, 0)
  }, [cartItems, lineDiscountModeByItemId])
  const cancelledLineAmt = useMemo(() => {
    return cartItems.reduce((sum, item) => {
      if ((lineDiscountModeByItemId[item.id] ?? 'none') !== 'cancel') return sum
      return sum + Math.max(0, Number(item.price) || 0) * Math.max(0, Number(item.quantity) || 0)
    }, 0)
  }, [cartItems, lineDiscountModeByItemId])
  const selectedDiscountSubtotal = useMemo(() => {
    return cartItems.reduce((sum, item) => sum + selectedDiscountAmountForLine(item, lineDiscountModeByItemId), 0)
  }, [cartItems, lineDiscountModeByItemId])
  const selectedDiscountLineCount = useMemo(() => {
    return collectSelectedDiscountTargetKeys(cartItems, lineDiscountModeByItemId).length
  }, [cartItems, lineDiscountModeByItemId])
  const selectedServiceLineCount = useMemo(() => {
    return cartItems.filter((item) => (lineDiscountModeByItemId[item.id] ?? 'none') === 'service').length
  }, [cartItems, lineDiscountModeByItemId])
  const selectedCancelledLineCount = useMemo(() => {
    return cartItems.filter((item) => (lineDiscountModeByItemId[item.id] ?? 'none') === 'cancel').length
  }, [cartItems, lineDiscountModeByItemId])
  const hasSelectedDiscountScope = selectedDiscountLineCount > 0
  const subtotalAfterCancel = Math.max(0, subtotal - cancelledLineAmt)
  const clearLineDiscountSelection = useCallback(() => {
    setLineDiscountModeByItemId((prev) => {
      let changed = false
      const next: Record<string, MenuLineDiscountMode> = {}
      for (const [id, mode] of Object.entries(prev)) {
        if (mode === 'discount') {
          changed = true
          continue
        }
        next[id] = mode
      }
      return changed ? next : prev
    })
    setLineDiscountPctByItemId({})
    lastDiscountTargetIdRef.current = null
    setLastDiscountTargetId(null)
  }, [])
  const perLineManualDiscount = useMemo(() => {
    if (discountType !== 'percent' || !hasSelectedDiscountScope) return null
    return computeManualLineDiscountAllocations({
      lines: cartItems.map((item) => ({
        id: String(item.id ?? ''),
        price: Number(item.price ?? 0),
        quantity: resolveCartLineQuantityForSave(item as { quantity?: unknown; qty?: unknown }),
      })),
      lineDiscountModeByItemId,
      lineDiscountPctByItemId,
      fallbackPct: discountValue,
    })
  }, [cartItems, discountType, discountValue, hasSelectedDiscountScope, lineDiscountModeByItemId, lineDiscountPctByItemId])
  const mixedLineDiscountPcts = useMemo(
    () =>
      hasSelectedDiscountScope
        ? summarizeLineDiscountPcts(
            cartItems,
            lineDiscountModeByItemId,
            lineDiscountPctByItemId,
            discountType === 'percent' ? discountValue : 0
          )
        : [],
    [
      cartItems,
      discountType,
      discountValue,
      hasSelectedDiscountScope,
      lineDiscountModeByItemId,
      lineDiscountPctByItemId,
    ]
  )
  const applyPercentToSelectedLines = useCallback(
    (pct: number) => {
      const rate = normalizeLineDiscountPct(pct)
      setDiscountType('percent')
      setDiscountValueInput(rate > 0 ? String(rate) : '')
      if (rate > 0) {
        setLineDiscountPctByItemId((prev) => {
          const selectedIds = collectSelectedDiscountTargetKeys(cartItems, lineDiscountModeByItemId)
          if (selectedIds.length === 0) return prev
          return nextLineDiscountPctsAfterPercentTap({
            selectedIds,
            currentPcts: prev,
            lastFocusedId: lastDiscountTargetIdRef.current,
            pct: rate,
          })
        })
      }
      bumpDiscountPaymentSync()
    },
    [bumpDiscountPaymentSync, cartItems, lineDiscountModeByItemId]
  )
  const discountScopeSubtotal = hasSelectedDiscountScope
    ? selectedDiscountSubtotal
    : Math.max(0, subtotalAfterCancel - serviceDiscountAmt)
  const manualDiscountInputAmt =
    discountType === 'percent' && perLineManualDiscount
      ? perLineManualDiscount.total
      : discountType === 'percent'
        ? Math.floor((discountScopeSubtotal * discountValue) / 100)
        : discountValue
  const manualDiscountAmt = Math.min(Math.max(0, manualDiscountInputAmt), Math.max(0, subtotalAfterCancel - serviceDiscountAmt))
  const menuByIdForCollab = useMemo(() => {
    if (!posMenus?.length) return new Map<string, PosMenu>()
    return new Map(posMenus.map((m) => [String(m.id), m]))
  }, [posMenus])
  const optionById = useMemo(() => {
    if (!posMenuOptions.length) return new Map<string, PosMenuOption>()
    return new Map(posMenuOptions.map((o) => [String(o.id), o]))
  }, [posMenuOptions])
  const optionByCode = useMemo(() => {
    if (!posMenuOptions.length) return new Map<string, PosMenuOption>()
    const map = new Map<string, PosMenuOption>()
    for (const opt of posMenuOptions) {
      const code = String(opt.optionCode ?? '').trim()
      if (!code) continue
      map.set(code, opt)
    }
    return map
  }, [posMenuOptions])
  const optionsByMenuIdForOrder = useMemo(() => {
    const sellKey: keyof PosMenuOption =
      orderType === 'dine-in' ? 'sellHall' : orderType === 'delivery' ? 'sellDelivery' : 'sellPackaging'
    const m = new Map<string, PosMenuOption[]>()
    for (const o of posMenuOptions) {
      if (o[sellKey] === false) continue
      const mid = String(o.menuId)
      if (!m.has(mid)) m.set(mid, [])
      m.get(mid)!.push(o)
    }
    return m
  }, [posMenuOptions, orderType])
  const appliedCollab = useMemo(
    () => collabOptions.find((c) => c.id === appliedCollabId) ?? null,
    [collabOptions, appliedCollabId]
  )
  const collabDiscountAmt = useMemo(() => {
    return computeCartPanelCollabDiscountAmt({
      appliedCollab,
      menuByIdForCollab,
      lineDiscountModeByItemId,
      lineDiscountPctByItemId,
      discountType,
      discountValue,
      splitCollabJoinByPerson,
      splitCount,
      cartItems,
      hasSelectedDiscountScope,
      menuSplitAssigned,
      showSplit,
      splitMode,
      collabQuantity,
    })
  }, [
    appliedCollab,
    cartItems,
    collabQuantity,
    discountType,
    discountValue,
    hasSelectedDiscountScope,
    lineDiscountModeByItemId,
    lineDiscountPctByItemId,
    menuByIdForCollab,
    menuSplitAssigned,
    showSplit,
    splitCollabJoinByPerson,
    splitCount,
    splitMode,
  ])
  const selectedMemberTierDiscountRate = useMemo(() => {
    if (!selectedMemberId) return 0
    const tierCode = normalizeMemberTierCodeForDiscount(memberMap[selectedMemberId]?.tierCode || 'BRONZE')
    return Math.max(0, Number(tierDiscountRates[tierCode] ?? 0))
  }, [memberMap, selectedMemberId, tierDiscountRates])
  const selectedMemberTierLabel = useMemo(() => {
    if (!selectedMemberId) return ''
    return resolveMemberTierDisplayLabel(memberMap[selectedMemberId]?.tierCode || 'BRONZE', tierNames)
  }, [memberMap, selectedMemberId, tierNames])
  const tierDiscountAmt = useMemo(() => {
    return computeCartPanelTierDiscountAmt({
      selectedMemberId,
      selectedMemberTierDiscountRate,
      cartItems,
      menuByIdForCollab,
      tierDiscountPolicy,
      lineDiscountModeByItemId,
      lineDiscountPctByItemId,
      discountType,
      discountValue,
      hasSelectedDiscountScope,
      manualDiscountAmt,
      appliedCollab,
      appliedCoupons,
      orderType,
    })
  }, [
    appliedCollab,
    appliedCoupons.length,
    cartItems,
    discountType,
    discountValue,
    hasSelectedDiscountScope,
    lineDiscountModeByItemId,
    lineDiscountPctByItemId,
    manualDiscountAmt,
    menuByIdForCollab,
    orderType,
    selectedMemberId,
    selectedMemberTierDiscountRate,
    tierDiscountPolicy,
  ])
  const manualLineAlloc = perLineManualDiscount?.lineAlloc
  const couponDiscountTotal = useMemo(
    () =>
      Math.round(
        appliedCoupons.reduce((sum, row) => sum + Math.max(0, Number(row.discountAmt ?? 0) || 0), 0) * 100
      ) / 100,
    [appliedCoupons]
  )
  const buildCouponCartLines = useCallback(
    () =>
      cartItems.map((item) => {
        const rawMenuId = String((item as { menuId?: string }).menuId ?? '').trim()
        const resolvedMenuId =
          (rawMenuId && menuByIdForCollab.has(rawMenuId) ? rawMenuId : '') ||
          resolveCartLineMenuIdFromCatalog(
            {
              id: String((item as { id?: string }).id ?? ''),
              name: String(item.name ?? ''),
              menuId: rawMenuId || undefined,
              menuId1: String((item as { menuId1?: string }).menuId1 ?? '').trim() || undefined,
              menuId2: String((item as { menuId2?: string }).menuId2 ?? '').trim() || undefined,
            },
            menuByIdForCollab
          ) ||
          rawMenuId
        const menuId = resolvedMenuId.trim() || undefined
        const menu = menuId ? menuByIdForCollab.get(menuId) : undefined
        const categoryCode =
          String((item as { categoryCode?: string }).categoryCode ?? '').trim() ||
          String(menu?.category ?? menu?.categoryMain ?? '').trim() ||
          undefined
        return {
          menuId,
          menuCode: String(menu?.code ?? '').trim() || undefined,
          categoryCode,
          quantity: Math.max(1, Number(item.quantity || 1)),
          lineSubtotal: Math.max(0, Number(item.price || 0) * Math.max(1, Number(item.quantity || 1))),
        }
      }),
    [cartItems, menuByIdForCollab]
  )
  const couponLineAlloc = useMemo(
    () => buildCouponDiscountLineAllocations(buildCouponCartLines(), appliedCoupons),
    [appliedCoupons, buildCouponCartLines]
  )
  const couponPayloadFields = useMemo(() => {
    const legacy = summarizeLegacyCouponFields(appliedCoupons)
    return {
      appliedCoupons: appliedCoupons.length ? appliedCoupons : undefined,
      couponCode: legacy.couponCode || undefined,
      couponDiscountAmt: legacy.couponDiscountAmt || undefined,
    }
  }, [appliedCoupons])
  const tierOrderFields = useMemo(
    () => ({
      ...(tierDiscountAmt > 0.0001 ? { tierDiscountAmt } : {}),
      ...(selectedMemberId
        ? {
            memberTierCode: normalizeMemberTierCodeForDiscount(
              memberMap[selectedMemberId]?.tierCode || 'BRONZE'
            ),
          }
        : {}),
    }),
    [memberMap, selectedMemberId, tierDiscountAmt]
  )
  const collabOrderFields = useMemo(
    () => ({
      ...(appliedCollabId ? { collabCampaignId: appliedCollabId } : {}),
      ...(appliedCollab && collabDiscountAmt > 0.0001 ? { collabDiscountAmt } : {}),
    }),
    [appliedCollab, appliedCollabId, collabDiscountAmt]
  )
  const baseDiscount = cancelledLineAmt + serviceDiscountAmt + manualDiscountAmt + couponDiscountTotal + tierDiscountAmt
  const discount = Math.min(subtotal, baseDiscount + collabDiscountAmt)
  const discountExpectedTotal = Math.min(subtotal, cancelledLineAmt + serviceDiscountAmt + manualDiscountAmt + couponDiscountTotal + tierDiscountAmt + collabDiscountAmt)
  const lineDiscountSnapshot = useMemo(() => {
    return computeCartPanelLineDiscountSnapshot({
      discount,
      cartItems,
      menuByIdForCollab,
      lineDiscountModeByItemId,
      hasSelectedDiscountScope,
      appliedCollab,
      collabDiscountAmt,
      serviceDiscountAmt,
      cancelledLineAmt,
      tierDiscountAmt,
      manualDiscountAmt,
      couponLineAlloc,
      manualLineAlloc,
    })
  }, [
    appliedCollab,
    cancelledLineAmt,
    cartItems,
    collabDiscountAmt,
    tierDiscountAmt,
    couponLineAlloc,
    discount,
    hasSelectedDiscountScope,
    lineDiscountModeByItemId,
    manualDiscountAmt,
    manualLineAlloc,
    menuByIdForCollab,
    serviceDiscountAmt,
  ])
  const otherLineDiscountSnapshot = useMemo(() => {
    return computeCartPanelOtherLineDiscountSnapshot({
      cartItems,
      menuByIdForCollab,
      lineDiscountModeByItemId,
      hasSelectedDiscountScope,
      serviceDiscountAmt,
      cancelledLineAmt,
      tierDiscountAmt,
      manualDiscountAmt,
      couponLineAlloc,
      manualLineAlloc,
    })
  }, [
    cancelledLineAmt,
    cartItems,
    couponLineAlloc,
    hasSelectedDiscountScope,
    lineDiscountModeByItemId,
    manualDiscountAmt,
    manualLineAlloc,
    menuByIdForCollab,
    serviceDiscountAmt,
    tierDiscountAmt,
  ])

  const mapCartItemToOrderPayload = (
    i: CartItem,
    quantityOverride?: number,
    lineIdx?: number,
    lineDiscountAmtOverride?: number
  ) => {
    return buildCartPanelOrderItemPayload({
      orderType,
      i,
      quantityOverride,
      lineDiscountAmtOverride,
      lineIdx,
      lineDiscountSnapshot,
      deliveryAppProp,
    })
  }

  const paymentDiscountReason = useMemo(() => {
    return buildCartPanelPaymentDiscountReason({
      discountReason,
      appliedCollab,
      t,
      collabQuantity,
      tierDiscountAmt,
      tr,
      memberMap,
      selectedMemberId,
      selectedMemberTierDiscountRate,
      appliedCoupons,
      cartItems,
      lineDiscountModeByItemId,
      selectedCancelledLineCount,
    })
  }, [
    appliedCollab,
    appliedCoupons,
    cartItems,
    collabQuantity,
    discountReason,
    lineDiscountModeByItemId,
    memberMap,
    selectedCancelledLineCount,
    selectedMemberId,
    selectedMemberTierDiscountRate,
    t,
    tierDiscountAmt,
  ])
  const paymentServiceReason = useMemo(() => {
    if (selectedServiceLineCount <= 0) return ''
    return `${tr('posServiceHandled', '서비스처리')} ${selectedServiceLineCount}${tr('posMenuLineUnit', '건')}`
  }, [selectedServiceLineCount, t])
  const pointUsedNum = Math.max(0, parseIntegerInput(pointUsed, 0))
  const pricing = computePosPricing({
    subtotal,
    discountAmt: discount + pointUsedNum,
    cardPaymentAmount: parseBahtAmount(payCard) || 0,
    orderType,
    adjustments: pricingAdjustments,
  })
  const total = pricing.finalTotal
  const collectableDue = posOrderCollectableDue(total, checkoutDepositAmt + checkoutPrepaidQrAmt)
  const round2 = (n: number) => Math.round(n * 100) / 100
  const receiptSubtotalForUi = resolveReceiptSubtotalPrintAmount({
    subtotal,
    vatFeeMode: pricing.vatFeeMode,
    receiptExclusiveSubtotalDisplay: pricing.receiptExclusiveSubtotalDisplay,
    receiptTaxableGrossForDisplay: pricing.baseTotal,
  })
  const receiptVatForUi = resolveReceiptVatPrintAmount({
    vatFeeAmt: pricing.vatFeeAmt,
    receiptVatDisplayAmt: pricing.receiptVatDisplayAmt,
  })
  const scrollToPaymentMethods = useCallback(() => {
    if (!showPaymentModal) return
    const run = () => {
      const el = paymentMethodSectionRef.current
      if (!el) return
      el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
    requestAnimationFrame(() => requestAnimationFrame(run))
  }, [showPaymentModal])

  const focusManualDiscountCard = useCallback(() => {
    const target = manualDiscountCardRef.current
    if (!target) return
    target.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setManualDiscountFlash(true)
    if (manualDiscountFlashTimerRef.current != null) {
      window.clearTimeout(manualDiscountFlashTimerRef.current)
    }
    manualDiscountFlashTimerRef.current = window.setTimeout(() => {
      setManualDiscountFlash(false)
      manualDiscountFlashTimerRef.current = null
    }, 1200)
  }, [])
  useEffect(
    () => () => {
      if (manualDiscountFlashTimerRef.current != null) {
        window.clearTimeout(manualDiscountFlashTimerRef.current)
      }
      if (scanFieldFlashTimerRef.current != null) {
        window.clearTimeout(scanFieldFlashTimerRef.current)
      }
      if (paymentAmountInputBlurTimerRef.current != null) {
        window.clearTimeout(paymentAmountInputBlurTimerRef.current)
      }
    },
    []
  )

  useEffect(() => {
    let cancelled = false
    void getPosMenuOptions({ storeCode: currentStoreId || undefined })
      .then((rows) => {
        if (cancelled) return
        setPosMenuOptions(rows || [])
      })
      .catch(() => {
        if (cancelled) return
        setPosMenuOptions([])
      })
    return () => {
      cancelled = true
    }
  }, [currentStoreId])

  const confirmGuestDirect = () => {
    const v = parseIntegerInput(guestDirectValue, 0)
    if (v > 0) setGuestCount(Math.max(1, Math.min(99, v)))
    setGuestDirectOpen(false)
  }

  const legacyWalletPaymentSum =
    (parseBahtAmount(payTrueMoney) || 0) +
    (parseBahtAmount(payWeChat) || 0) +
    (parseBahtAmount(payAlipay) || 0) +
    (parseBahtAmount(payUnionPay) || 0) +
    (parseBahtAmount(payLinePay) || 0) +
    (parseBahtAmount(payShopeePay) || 0) +
    (parseBahtAmount(payOther) || 0)
  const adminConfiguredWalletSum = adminPaymentLines.reduce(
    (s, i) => s + (parseBahtAmount(payAdminLineAmounts[i.id] || '0') || 0),
    0
  )
  const paymentSum =
    (parseBahtAmount(payCash) || 0) +
    (parseBahtAmount(payCard) || 0) +
    (parseBahtAmount(payPromptPay) || 0) +
    (useAdminPaymentLines ? adminConfiguredWalletSum : legacyWalletPaymentSum) +
    (parseBahtAmount(payDeliveryApp) || 0) +
    (parseBahtAmount(payCrypto) || 0)
  const SPLIT_AMOUNT_EPS = 0.02
  const paymentTotalsReconcile = (entered: number, due: number) =>
    Math.abs(round2(entered) - round2(due)) <= SPLIT_AMOUNT_EPS ||
    Math.round(entered) === Math.round(due)
  /** 더치페이: 일부 결제로 확정된 인원 합 + 현재 입력란 */
  const splitCapturedPaymentSum = useMemo(() => {
    if (!showSplit) return 0
    let sum = 0
    for (const snap of splitPaymentsByPersonRef.current) {
      if (snap) sum += sumCartPanelPaymentSnapshot(snap)
    }
    return Math.round(sum * 100) / 100
  }, [showSplit, splitPaidSteps, splitCaptureTick, paymentSum])
  const displayPaymentSum = showSplit
    ? paymentTotalsReconcile(splitCapturedPaymentSum, collectableDue)
      ? splitCapturedPaymentSum
      : Math.round((splitCapturedPaymentSum + paymentSum) * 100) / 100
    : paymentSum
  const nonCashPaymentSum =
    (parseBahtAmount(payCard) || 0) +
    (parseBahtAmount(payPromptPay) || 0) +
    (useAdminPaymentLines ? adminConfiguredWalletSum : legacyWalletPaymentSum) +
    (parseBahtAmount(payDeliveryApp) || 0) +
    (parseBahtAmount(payCrypto) || 0)
  const cryptoPaymentConfirmed =
    (parseBahtAmount(payCrypto) || 0) <= 0.005 || Boolean(cryptoMeta)
  const cashRequiredAmount = Math.max(0, collectableDue - nonCashPaymentSum)
  const cashTenderedNum = parseBahtAmount(cashTendered)
  const _cashChangeAmount = Math.max(0, cashTenderedNum - cashRequiredAmount)
  const _cashShortAmount = Math.max(0, cashRequiredAmount - cashTenderedNum)
  const paymentEnteredSum = showSplit ? displayPaymentSum : paymentSum
  const paymentSumMatch = paymentTotalsReconcile(paymentEnteredSum, collectableDue)

  const buildPaymentOtherBreakdownSnapshot = useCallback((): PosPaymentOtherBreakdown | undefined => {
    return buildCartPanelPaymentOtherBreakdown({
      useAdminPaymentLines,
      adminPaymentLines,
      payAdminLineAmounts,
      payTrueMoney,
      payWeChat,
      payAlipay,
      payUnionPay,
      payLinePay,
      payShopeePay,
      payOther,
    })
  }, [
    useAdminPaymentLines,
    adminPaymentLines,
    payAdminLineAmounts,
    payTrueMoney,
    payWeChat,
    payAlipay,
    payUnionPay,
    payLinePay,
    payShopeePay,
    payOther,
  ])

  const buildPaymentSnapshot = useCallback((): CartPanelPaymentPayload => {
    return buildCartPanelPaymentSnapshot({
      payDeliveryApp,
      deliveryAppProp,
      deliveryOrderNoProp,
      paymentTableNameOverride,
      customerMemo,
      deliveryPaymentChannel,
      useAdminPaymentLines,
      adminConfiguredWalletSum,
      legacyWalletPaymentSum,
      buildPaymentOtherBreakdownSnapshot,
      payCash,
      cashTenderedRef,
      cashTendered,
      payCard,
      payPromptPay,
      payCrypto,
      payQrType,
      cryptoMeta,
    })
  }, [
    payCash,
    payCard,
    payPromptPay,
    payQrType,
    payDeliveryApp,
    deliveryPaymentChannel,
    deliveryAppProp,
    deliveryOrderNoProp,
    paymentTableNameOverride,
    customerMemo,
    useAdminPaymentLines,
    adminConfiguredWalletSum,
    legacyWalletPaymentSum,
    buildPaymentOtherBreakdownSnapshot,
    cashTendered,
    payCrypto,
    cryptoMeta,
  ])

  const paymentSnapshotHasAmount = (snap: CartPanelPaymentPayload) => {
    const eps = 0.005
    return (
      snap.paymentCash > eps ||
      snap.paymentCard > eps ||
      snap.paymentQr > eps ||
      snap.paymentOther > eps ||
      (snap.paymentDeliveryApp ?? 0) > eps
    )
  }

  const captureSplitPaymentForPerson = useCallback(
    (personIdx: number, maxAmount?: number) => {
      let snap = buildPaymentSnapshot()
      if (!paymentSnapshotHasAmount(snap)) return
      if (maxAmount != null && maxAmount > 0.005) {
        snap = capCartPanelPaymentSnapshot(snap, maxAmount)
      }
      const arr = [...splitPaymentsByPersonRef.current]
      while (arr.length <= personIdx) arr.push(undefined)
      arr[personIdx] = snap
      splitPaymentsByPersonRef.current = arr
      setSplitCaptureTick((t) => t + 1)
      if ((snap.paymentCash || 0) > 0.005) {
        onSplitCashPaymentStep?.(snap)
      }
    },
    [buildPaymentSnapshot, onSplitCashPaymentStep]
  )

  const buildOrderPaymentFromSplit = useCallback((): CartPanelPaymentPayload => {
    const captures: CartPanelPaymentPayload[] = []
    for (const snap of splitPaymentsByPersonRef.current) {
      if (snap && paymentSnapshotHasAmount(snap)) captures.push(snap)
    }
    const merged = mergeSplitOrderPaymentForSubmit({
      captures,
      current: buildPaymentSnapshot(),
      orderTotal: total,
    })
    const splitPresettled = summarizeSplitPresettled(splitSessionIdRef.current, splitStepsRef.current)
    return splitPresettled ? { ...merged, splitPresettled } : merged
  }, [buildPaymentSnapshot, total])

  /** 고객용 모니터·터미널 상위 리렌더가 결제 입력 포커스를 끊지 않도록: 타이핑 중 push 보류 */
  useEffect(() => {
    if (!showPaymentModal) {
      onCustomerDisplayPaymentDraftChange?.(null)
      return
    }
    const id = window.setTimeout(() => {
      // 세션 락(blockScan)과 달리, 실제 타이핑 중에만 보류 — 입력 끝나면 모니터 갱신
      if (isActivelyEditingPaymentAmount()) return
      onCustomerDisplayPaymentDraftChange?.(buildPaymentSnapshot())
    }, 400)
    return () => window.clearTimeout(id)
  }, [showPaymentModal, buildPaymentSnapshot, onCustomerDisplayPaymentDraftChange, isActivelyEditingPaymentAmount])
  /** 더치페이·일부 결제 단계가 실제로 진행 중일 때만 금액 누적(add) 입력 */
  const activeDutchSplitFlow = showSplit || splitPaidSteps > 0
  /** UI 표시용: 합계 불일치 시에도 잔액·진행 바 등 강조 (금액 입력은 activeDutchSplitFlow일 때만 add) */
  const splitFlowForInputs = activeDutchSplitFlow || (total > 0 && !paymentSumMatch)
  /** 더치 패널: 인원 고정. 그 외: 일부 결제 단계에 맞춰 인원수를 가정(최소 2) */
  const effectiveDutchCount = showSplit
    ? Math.max(1, Number(splitCount) || 1)
    : Math.max(splitPaidSteps + 1, 2)
  const menuSplitBaseByPerson = useMemo(() => {
    return computeCartPanelMenuSplitBaseByPerson({
      splitCount,
      cartItems,
      menuSplitAssigned,
      round2,
    })
  }, [cartItems, menuSplitAssigned, splitCount])
  const menuSplitDiscountByPerson = useMemo(() => {
    return computeCartPanelMenuSplitDiscountByPerson({
      splitCount,
      splitCollabJoinByPerson,
      cartItems,
      menuSplitAssigned,
      otherLineDiscountSnapshot,
      round2,
      lineDiscountSnapshot,
    })
  }, [
    cartItems,
    lineDiscountSnapshot,
    menuSplitAssigned,
    otherLineDiscountSnapshot,
    round2,
    splitCollabJoinByPerson,
    splitCount,
  ])
  const menuSplitUnassignedQty = useMemo(() => {
    return computeCartPanelMenuSplitUnassignedQty({ cartItems, menuSplitAssigned, round2 })
  }, [cartItems, menuSplitAssigned])
  const menuSplitDueByPerson = useMemo(() => {
    return computeCartPanelMenuSplitDueByPerson({
      menuSplitBaseByPerson,
      round2,
      menuSplitDiscountByPerson,
      subtotal,
      discount,
      total,
      pricingAdjustments,
      menuSplitUnassignedQty,
    })
  }, [
    menuSplitBaseByPerson,
    menuSplitDiscountByPerson,
    menuSplitUnassignedQty,
    pricingAdjustments,
    round2,
    subtotal,
    discount,
    total,
  ])
  const menuSplitRemainingByPerson = useMemo(() => {
    const count = Math.max(1, Number(splitCount) || 1)
    return Array.from({ length: count }, (_, i) =>
      round2(Math.max(0, Number(menuSplitDueByPerson[i] || 0) - Number(menuSplitPaidByPerson[i] || 0)))
    )
  }, [menuSplitDueByPerson, menuSplitPaidByPerson, splitCount])
  const menuSplitPendingQtyTotal = useMemo(() => {
    let sum = 0
    for (const item of cartItems) {
      sum += Math.max(0, Number(menuSplitPendingQty[item.id] || 0))
    }
    return round2(sum)
  }, [cartItems, menuSplitPendingQty])
  const menuSplitPendingAmount = useMemo(() => {
    return computeCartPanelMenuSplitPendingAmount({
      cartItems,
      menuSplitPendingQty,
      lineDiscountSnapshot,
      round2,
      subtotal,
      discount,
      total,
    })
  }, [cartItems, discount, lineDiscountSnapshot, menuSplitPendingQty, subtotal, total])
  const menuSplitItemStatuses = useMemo(() => {
    return computeCartPanelMenuSplitItemStatuses({
      cartItems,
      menuSplitAssigned,
      menuSplitPendingQty,
      menuSplitDueByPerson,
      menuSplitRemainingByPerson,
    })
  }, [
    cartItems,
    menuSplitAssigned,
    menuSplitPendingQty,
    menuSplitDueByPerson,
    menuSplitRemainingByPerson,
  ])
  const menuSplitSettledItemCount = useMemo(
    () => menuSplitItemStatuses.filter((s) => s.settled).length,
    [menuSplitItemStatuses]
  )
  const dutchUnitAmount =
    total <= 0 ? 0 : Math.max(0, Math.round((total / Math.max(1, effectiveDutchCount)) * 100) / 100)
  const menuSplitTargetPersonIndex = Math.min(
    Math.max(0, Number(menuSplitTargetPerson) || 0),
    Math.max(0, Math.max(1, Number(splitCount) || 1) - 1)
  )
  const amountSplitTargetPersonIndex = Math.min(
    Math.max(0, Number(amountSplitTargetPerson) || 0),
    Math.max(0, Math.max(1, Number(splitCount) || 1) - 1)
  )
  const currentSplitPersonIndex =
    splitMode === 'menu' ? menuSplitTargetPersonIndex : amountSplitTargetPersonIndex
  const checkoutMemberId = showSplit
    ? String(pickPrimarySplitMemberId(splitMemberIdByPerson) || selectedMemberId || '')
    : selectedMemberId
  const applyMemberToCurrentSplitPerson = useCallback(
    (memberId: string) => {
      setSelectedMemberId(memberId)
      if (!showSplit) return
      const count = Math.max(1, Number(splitCount) || 1)
      const idx = Math.min(
        Math.max(0, splitMode === 'menu' ? menuSplitTargetPersonIndex : amountSplitTargetPersonIndex),
        count - 1
      )
      setSplitMemberIdByPerson((prev) => {
        const next = padSplitPersonIds(prev, count)
        next[idx] = memberId
        return next
      })
    },
    [amountSplitTargetPersonIndex, menuSplitTargetPersonIndex, showSplit, splitCount, splitMode]
  )
  const amountSplitDueByPerson = useMemo(() => {
    const count = Math.max(1, Number(splitCount) || 1)
    const joinFlags = padSplitPersonFlags(splitCollabJoinByPerson, count, true)
    const raw = computeAmountSplitDueWithCollabJoin({
      total,
      collabDiscountAmt: appliedCollab ? collabDiscountAmt : 0,
      joinByPerson: joinFlags,
      round2,
    })
    return roundSplitPaymentDuesToWholeBaht(
      raw,
      resolvePaymentTotalRoundingMode(pricingAdjustments),
      total
    )
  }, [
    appliedCollab,
    collabDiscountAmt,
    pricingAdjustments,
    round2,
    splitCollabJoinByPerson,
    splitCount,
    total,
  ])
  const amountSplitRemainingByPerson = useMemo(() => {
    const count = Math.max(1, Number(splitCount) || 1)
    return Array.from({ length: count }, (_, i) =>
      round2(Math.max(0, Number(amountSplitDueByPerson[i] || 0) - Number(amountSplitPaidByPerson[i] || 0)))
    )
  }, [amountSplitDueByPerson, amountSplitPaidByPerson, splitCount])

  const amountSplitPersonStatuses = useMemo(() => {
    return computeCartPanelAmountSplitPersonStatuses({
      splitCount,
      amountSplitDueByPerson,
      amountSplitRemainingByPerson,
      amountSplitPaidByPerson,
      amountSplitTargetPersonIndex,
    })
  }, [
    splitCount,
    amountSplitDueByPerson,
    amountSplitRemainingByPerson,
    amountSplitPaidByPerson,
    amountSplitTargetPersonIndex,
  ])
  const amountSplitPaidPersonCount = useMemo(
    () => amountSplitPersonStatuses.filter((p) => p.isPaid).length,
    [amountSplitPersonStatuses]
  )
  /** 일부 결제 확정(캡처) 완료 인원 — splitPaidSteps와 별도로 실제 잔액 기준 */
  const splitSettledPersonCount = useMemo(() => {
    return computeCartPanelSplitSettledPersonCount({
      showSplit,
      splitCount,
      splitMode,
      menuSplitDueByPerson,
      menuSplitRemainingByPerson,
      amountSplitPaidPersonCount,
    })
  }, [
    showSplit,
    splitMode,
    splitCount,
    menuSplitDueByPerson,
    menuSplitRemainingByPerson,
    amountSplitPaidPersonCount,
  ])
  const currentSplitTargetAmount =
    showSplit && splitMode === 'menu'
      ? Math.max(0, Number(menuSplitRemainingByPerson[menuSplitTargetPersonIndex] || 0))
      : showSplit && splitMode === 'amount'
        ? Math.max(0, Number(amountSplitRemainingByPerson[amountSplitTargetPersonIndex] || 0))
        : dutchUnitAmount
  /** 메뉴 선택 중(pending)에는 인원 배정 전 금액만 표시 — 전체 합계가 움직이지 않게 */
  const displayedSplitTargetAmount =
    showSplit && splitMode === 'menu' && menuSplitPendingQtyTotal > 0.009
      ? menuSplitPendingAmount
      : currentSplitTargetAmount
  /** 결제 대상 손님 잔액 — 상단 진행 바에 강조 */
  const displayedSplitTargetRemaining = useMemo(() => {
    return computeCartPanelDisplayedSplitTargetRemaining({
      showSplit,
      round2,
      total,
      paymentSum,
      splitMode,
      menuSplitPendingQtyTotal,
      menuSplitPendingAmount,
      menuSplitTargetPersonIndex,
      amountSplitTargetPersonIndex,
      menuSplitRemainingByPerson,
      amountSplitRemainingByPerson,
    })
  }, [
    showSplit,
    splitMode,
    menuSplitPendingQtyTotal,
    menuSplitPendingAmount,
    menuSplitTargetPersonIndex,
    amountSplitTargetPersonIndex,
    menuSplitRemainingByPerson,
    amountSplitRemainingByPerson,
    total,
    paymentSum,
    round2,
  ])
  const cashRequiredForTendered = activeDutchSplitFlow ? currentSplitTargetAmount : cashRequiredAmount
  const cashChangeAmountForTendered = Math.max(0, cashTenderedNum - cashRequiredForTendered)
  const cashShortAmountForTendered = Math.max(0, cashRequiredForTendered - cashTenderedNum)
  /** 더치·일부 결제 단계: 현금 확정 직후 거스름 안내(최종 결제 완료와 동일 UX) */
  const showPostCashChangeForSplitStepIfNeeded = useCallback(() => {
    const cashPay = parseBahtAmount(payCash) || 0
    if (cashPay <= 0.001) return
    const tenderedRaw = parseBahtAmount(cashTenderedRef.current) || parseBahtAmount(cashTendered)
    if (tenderedRaw <= 0.001) return
    const change = round2(Math.max(0, tenderedRaw - cashRequiredForTendered))
    if (change > 0.001) {
      setPostPaymentCashChange(change)
    }
  }, [payCash, cashTendered, cashRequiredForTendered, setPostPaymentCashChange, round2])

  /** 더치: 현재 손님 결제 입력을 영수증용 스냅샷에 반영(인원 탭 전환·일부 결제 공통) */
  const tryCommitCurrentSplitGuestPaymentCapture = useCallback((): boolean => {
    if (!showSplit || !showPaymentModal) return false
    // 즉시 결제 모드: 카드·QR 승인 없이 탭 전환만으로 결제 확정되면 안 됨 — 「일부 결제」로만 확정
    if (splitImmediateSettleEnabled) return false
    const count = Math.max(1, Number(splitCount) || 1)
    const idx =
      splitMode === 'menu' ? menuSplitTargetPersonIndex : amountSplitTargetPersonIndex
    const remaining =
      splitMode === 'menu'
        ? Math.max(0, Number(menuSplitRemainingByPerson[idx] || 0))
        : Math.max(0, Number(amountSplitRemainingByPerson[idx] || 0))
    if (remaining <= SPLIT_AMOUNT_EPS) return false
    if (splitMode === 'menu' && menuSplitPendingQtyTotal > 0.009) return false
    const snap = buildPaymentSnapshot()
    if (!paymentSnapshotHasAmount(snap)) return false
    const snapSum = round2(sumCartPanelPaymentSnapshot(snap))
    if (snapSum < remaining - SPLIT_AMOUNT_EPS) return false
    const paidThisStep = round2(Math.min(remaining, snapSum))
    captureSplitPaymentForPerson(idx, paidThisStep)
    showPostCashChangeForSplitStepIfNeeded()
    resetPaymentInputs()
    splitDraftAssignedRef.current = null
    if (splitMode === 'menu') {
      setMenuSplitPaidByPerson((prev) => {
        const next = Array.from({ length: count }, (_, i) => Math.max(0, Number(prev[i] || 0)))
        next[idx] = round2(Number(prev[idx] || 0) + paidThisStep)
        return next
      })
    } else {
      setAmountSplitPaidByPerson((prev) => {
        const next = Array.from({ length: count }, (_, i) => Math.max(0, Number(prev[i] || 0)))
        next[idx] = round2(Number(prev[idx] || 0) + paidThisStep)
        return next
      })
    }
    setSplitCaptureTick((t) => t + 1)
    return true
  }, [
    showSplit,
    showPaymentModal,
    splitCount,
    splitMode,
    menuSplitTargetPersonIndex,
    amountSplitTargetPersonIndex,
    menuSplitRemainingByPerson,
    amountSplitRemainingByPerson,
    menuSplitPendingQtyTotal,
    buildPaymentSnapshot,
    captureSplitPaymentForPerson,
    showPostCashChangeForSplitStepIfNeeded,
    splitImmediateSettleEnabled,
  ])

  /** 현재 인원 분이 결제 입력에 반영됐는지(수단 전환 후 remaining=0이어도 일부 결제 가능해야 함) */
  const splitCurrentPersonPaymentReady = useMemo(() => {
    return computeCartPanelSplitCurrentPersonPaymentReady({
      showSplit,
      total,
      splitMode,
      menuSplitPendingQtyTotal,
      menuSplitTargetPersonIndex,
      amountSplitTargetPersonIndex,
      menuSplitDueByPerson,
      amountSplitDueByPerson,
      menuSplitRemainingByPerson,
      amountSplitRemainingByPerson,
      SPLIT_AMOUNT_EPS,
      paymentSum,
    })
  }, [
    showSplit,
    total,
    splitMode,
    menuSplitPendingQtyTotal,
    menuSplitTargetPersonIndex,
    amountSplitTargetPersonIndex,
    menuSplitDueByPerson,
    amountSplitDueByPerson,
    menuSplitRemainingByPerson,
    amountSplitRemainingByPerson,
    paymentSum,
  ])
  /** 인원별 미결제 잔액(>ε) 목록 — 금액·메뉴 공통 */
  const splitOpenRemainders = useMemo(() => {
    return computeCartPanelSplitOpenRemainders({
      showSplit,
      splitCount,
      splitMode,
      menuSplitRemainingByPerson,
      amountSplitRemainingByPerson,
      SPLIT_AMOUNT_EPS,
    })
  }, [
    showSplit,
    splitMode,
    splitCount,
    menuSplitRemainingByPerson,
    amountSplitRemainingByPerson,
  ])
  /**
   * 더치페이 결제 완료 가능:
   * - 입력 합계(확정+현재란)가 주문 합계와 일치
   * - 전원 일부 결제 확정(잔액 0) 또는
   * - 마지막 1명만 미확정이고 현재란에 그 인원분 이상 입력됨(일부 결제 생략 허용)
   */
  const splitAllGuestsSettled = useMemo(() => {
    if (!showSplit) return false
    const count = Math.max(1, Number(splitCount) || 1)
    return splitSettledPersonCount >= count
  }, [showSplit, splitCount, splitSettledPersonCount])
  const splitReadyForComplete = useMemo(() => {
    return computeCartPanelSplitReadyForComplete({
      showSplit,
      paymentSumMatch,
      cryptoPaymentConfirmed,
      splitMode,
      menuSplitUnassignedQty,
      splitAllGuestsSettled,
      paymentTotalsReconcile,
      splitCapturedPaymentSum,
      collectableDue,
      splitOpenRemainders,
      paymentSum,
      SPLIT_AMOUNT_EPS,
    })
  }, [
    showSplit,
    paymentSumMatch,
    splitMode,
    menuSplitUnassignedQty,
    splitOpenRemainders,
    paymentSum,
    splitAllGuestsSettled,
    splitCapturedPaymentSum,
    cryptoPaymentConfirmed,
    total,
  ])
  /** 전원 확정·합계 일치 시에만 일부 결제 비활성(마지막 1명 입력만 된 경우는 일부 결제·결제 완료 둘 다 허용) */
  const partialPayDisabled = showSplit
    ? (splitOpenRemainders.length === 0 && paymentSumMatch) || !splitCurrentPersonPaymentReady
    : total <= 0 || paymentSumMatch
  const DISCOUNT_PRESETS = [5, 10, 15, 20, 25, 30, 50]
  const paymentTabs: { id: PaymentMethodTab; label: string; icon: typeof Banknote }[] = [
    { id: 'cash', label: t('posPaymentCash') || '현금', icon: Banknote },
    { id: 'card', label: t('posPaymentCard') || '카드', icon: CreditCard },
    { id: 'qr', label: tr('posPaymentQrCode', 'QR Code'), icon: QrCode },
    { id: 'delivery_app', label: t('posPaymentDeliveryApp') || '배달앱', icon: Bike },
    { id: 'other', label: t('posPaymentOther') || '기타', icon: Wallet },
    ...(cryptoTabVisible
      ? [{ id: 'crypto' as const, label: t('posPaymentCrypto') || '암호화폐', icon: Bitcoin }]
      : []),
  ]
  const isMemberOrder = selectedMemberId !== ''
  const selectedMemberDetail = memberMap[selectedMemberId]
  const memberSearchEmpty = !membersLoading && memberKeyword.trim().length >= 2 && memberOptions.length === 0
  const normalizedTaxFields = normalizeTaxInvoiceFields({
    taxName,
    taxId,
    taxBranchNo,
    taxPhone,
    taxEmail,
    taxAddress,
    invoiceCustomerType,
  })
  const taxBranchRequired = invoiceCustomerType === 'company'
  const { errors: taxInvoiceValidationErrors, invalid: taxInvoiceInvalid } = validateTaxInvoiceFields({
    needTaxInvoice,
    normalized: normalizedTaxFields,
    invoiceCustomerType,
  })
  const deliveryAppLabel =
    deliveryAppNameProp && deliveryAppNameProp.trim()
      ? deliveryAppNameProp.trim()
      : deliveryAppProp === 'grab'
        ? t('posDeliveryAppGrab')
        : deliveryAppProp === 'lineman'
          ? t('posDeliveryAppLineMan')
          : deliveryAppProp === 'shopee'
            ? t('posDeliveryAppShopee')
            : deliveryAppProp || ''
  const deliveryBrand = deliveryAppBrandClasses(deliveryAppProp)

  const loadMembers = async (
    keyword?: string,
    opts?: { autoSelectExactMemberNo?: string }
  ) => {
    setMembersLoading(true)
    try {
      const rawKeyword = String(keyword || '').trim()
      const normalizedPhoneKeyword = rawKeyword.replace(/[^\d+]/g, '')
      const q = normalizedPhoneKeyword.length >= 4 ? normalizedPhoneKeyword : rawKeyword
      const rows = await getMembers({ q, limit: 20 })
      const options = rows
        .filter((row) => row.status !== 'inactive')
        .map((row) => ({
          value: String(row.id),
          label: buildPosMemberSearchOptionLabel(row),
        }))
      const map: Record<string, { id: number; memberNo: string; name: string; phone: string; email: string; tierCode: string }> = {}
      for (const row of rows) {
        map[String(row.id)] = {
          id: row.id,
          memberNo: row.memberNo || '',
          name: row.name || '',
          phone: row.phone || '',
          email: row.email || '',
          tierCode: row.tierCode || 'BRONZE',
        }
      }
      setMemberOptions((prev) => {
        const seen = new Set(options.map((o) => o.value))
        return [...options, ...prev.filter((o) => !seen.has(o.value))]
      })
      setMemberMap((prev) => ({ ...prev, ...map }))

      const exactMemberNo = String(opts?.autoSelectExactMemberNo || '').trim().toUpperCase()
      if (exactMemberNo) {
        const exact = rows.find(
          (row) => String(row.memberNo || '').trim().toUpperCase() === exactMemberNo
        )
        if (exact?.id) {
          applyMemberToCurrentSplitPerson(String(exact.id))
          finishMemberScanInput('success')
        } else {
          finishMemberScanInput('error')
        }
      }
    } catch (e) {
      console.error('getMembers:', e)
      if (!showSplit) {
        setMemberOptions([])
        setMemberMap({})
      }
    } finally {
      setMembersLoading(false)
    }
  }

  const linkMemberByMemberNo = useCallback(
    async (
      memberNo: string,
      _opts?: { beep?: boolean }
    ): Promise<{ id: number; name: string } | null> => {
      const keyword = String(memberNo || '').trim()
      if (!keyword) return null
      const rows = await getMembers({ q: keyword, limit: 20 })
      const match = (rows || []).find(
        (row) => String(row.memberNo || '').trim().toUpperCase() === keyword.toUpperCase()
      )
      if (!match?.id) return null
      const value = String(match.id)
      const name = match.name || match.memberNo || keyword
      applyMemberToCurrentSplitPerson(value)
      setMemberKeyword(match.memberNo || keyword)
      setMemberOptions((prev) => {
        const label = buildPosMemberSearchOptionLabel(match)
        if (prev.some((row) => row.value === value)) return prev
        return [{ value, label }, ...prev]
      })
      setMemberMap((prev) => ({
        ...prev,
        [value]: {
          id: match.id,
          memberNo: match.memberNo || '',
          name: match.name || '',
          phone: match.phone || '',
          email: match.email || '',
          tierCode: match.tierCode || 'BRONZE',
        },
      }))
      return { id: match.id, name }
    },
    [applyMemberToCurrentSplitPerson]
  )

  const linkMemberById = useCallback(
    async (memberId: number): Promise<{ id: number; name: string } | null> => {
      const id = Math.max(0, Math.trunc(Number(memberId) || 0))
      if (!id) return null
      const rows = await getMembers({ q: String(id), limit: 20 })
      const match = (rows || []).find((row) => Number(row.id) === id)
      if (!match?.id) return null
      const value = String(match.id)
      const name = match.name || match.memberNo || String(id)
      applyMemberToCurrentSplitPerson(value)
      setMemberKeyword(match.memberNo || String(id))
      setMemberOptions((prev) => {
        const label = buildPosMemberSearchOptionLabel(match)
        if (prev.some((row) => row.value === value)) return prev
        return [{ value, label }, ...prev]
      })
      setMemberMap((prev) => ({
        ...prev,
        [value]: {
          id: match.id,
          memberNo: match.memberNo || '',
          name: match.name || '',
          phone: match.phone || '',
          email: match.email || '',
          tierCode: match.tierCode || 'BRONZE',
        },
      }))
      return { id: match.id, name }
    },
    [applyMemberToCurrentSplitPerson]
  )

  const handleMemberSearch = useCallback(
    async (rawOverride?: string, opts?: { fromScan?: boolean }): Promise<boolean> => {
      const raw = normalizeCouponScanDelimiters(String(rawOverride ?? memberKeyword).trim())
      if (!raw) return false
      const fromScan = opts?.fromScan === true

      if (isMemberCouponScanPayload(raw)) {
        const couponParsed = parseLooseMemberCouponScanInput(raw)
        if (couponParsed?.memberNo) {
          const linked = await linkMemberByMemberNo(couponParsed.memberNo, { beep: false })
          if (linked) {
            if (fromScan) finishMemberScanInput('success')
            return true
          }
          if (fromScan) finishMemberScanInput('error')
          return false
        }
      }

      const memberParsed = parseMemberPosScanInput(raw)
      if (memberParsed) {
        const linked = await linkMemberByMemberNo(memberParsed.memberNo, { beep: false })
        if (linked) {
          if (fromScan) finishMemberScanInput('success')
          return true
        }
        if (fromScan) finishMemberScanInput('error')
        return false
      }

      const searchKey = raw
      setMemberKeyword(searchKey)
      await loadMembers(searchKey, { autoSelectExactMemberNo: undefined })
      return false
    },
    [finishMemberScanInput, linkMemberByMemberNo, memberKeyword]
  )

  const handleMemberKeywordInput = (next: string) => {
    const sanitized = normalizeCouponScanDelimiters(String(next ?? '').replace(/[^\x20-\x7E\uFF5E\u223C\u02DC\u2053]/g, ''))
    const memberParsed = parseMemberPosScanInput(sanitized)
    if (memberParsed) {
      setMemberKeyword(memberParsed.memberNo)
      return
    }
    if (isMemberCouponScanPayload(sanitized)) {
      // 쿠폰 QR/loose 페이로드는 회원번호만 남기지 않고 전체를 유지한다.
      // → 회원란에 잘못 스캔돼도 idle/Enter에서 쿠폰 적용으로 라우팅할 수 있다.
      setMemberKeyword(sanitized)
      return
    }
    setMemberKeyword(sanitized)
  }

  useEffect(() => {
    getPosMemberTierRates()
      .then((res) => {
        if (res.success && res.rates) setTierDiscountRates(res.rates)
        if (res.success && res.names) setTierNames(res.names)
        if (res.success && res.discountPolicy) setTierDiscountPolicy(res.discountPolicy)
      })
      .catch(() => {})
  }, [])

  const buildSplitReceiptPayloads = (): CartPanelSplitReceiptPayload[] | undefined => {
    return buildCartPanelSplitReceiptPayloads({
      showSplit,
      splitCount,
      splitCollabJoinByPerson,
      splitMemberIdByPerson,
      memberMap,
      appliedCollab,
      splitMode,
      cartItems,
      menuSplitAssigned,
      otherLineDiscountSnapshot,
      lineDiscountSnapshot,
      mapCartItemToOrderPayload,
      menuSplitDueByPerson,
      menuSplitDiscountByPerson,
      tr,
      splitPaymentsByPersonRef,
      amountSplitDueByPerson,
    })
  }

  useEffect(() => {
    try {
      const raw = localStorage.getItem('pos-recent-member-ids')
      if (!raw) return
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        setRecentMemberIds(parsed.map((x) => String(x || '')).filter(Boolean).slice(0, 6))
      }
    } catch {
      setRecentMemberIds([])
    }
  }, [])

  useEffect(() => {
    if (!selectedMemberId) return
    setRecentMemberIds((prev) => {
      const next = [selectedMemberId, ...prev.filter((x) => x !== selectedMemberId)].slice(0, 6)
      try {
        localStorage.setItem('pos-recent-member-ids', JSON.stringify(next))
      } catch {
        // ignore storage failures
      }
      return next
    })
  }, [selectedMemberId])

  useEffect(() => {
    if (!selectedMemberId) return
    const detail = selectedMemberDetail
    if (!detail) return
    if (!taxMemberNo.trim()) setTaxMemberNo(detail.memberNo || selectedMemberId)
    if (!taxName.trim()) setTaxName(detail.name || '')
    if (detail?.phone && !taxPhone.trim()) setTaxPhone(detail.phone)
    if (detail?.email && !taxEmail.trim()) setTaxEmail(detail.email)
  }, [selectedMemberId, selectedMemberDetail, taxName, taxMemberNo, taxPhone, taxEmail])

  useEffect(() => {
    const memberId = Number(selectedMemberId || 0)
    if (!memberId || !currentStoreId) {
      return
    }
    let cancelled = false
    void getPosDepositHistory({ storeCode: currentStoreId, memberId, limit: 20 }).then((res) => {
      if (cancelled) return
      const held = Math.max(0, Number(res.heldBalance) || 0)
      setCheckoutDepositAmt(held)
      const phone = String(memberMap[selectedMemberId]?.phone ?? '').trim()
      if (phone) setCheckoutDepositPhone(phone)
    })
    return () => {
      cancelled = true
    }
  }, [selectedMemberId, currentStoreId, memberMap])

  useEffect(() => {
    try {
      const raw = localStorage.getItem('pos-tax-member-registry')
      if (!raw) return
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') {
        setTaxMemberRegistry(parsed as Record<string, TaxInvoiceProfile>)
      }
    } catch {
      setTaxMemberRegistry({})
    }
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem('pos-tax-member-registry', JSON.stringify(taxMemberRegistry))
    } catch {
      // ignore storage failures
    }
  }, [taxMemberRegistry])

  const fillTaxFieldsFromProfile = (profile: TaxInvoiceProfile) => {
    setInvoiceCustomerType(profile.type === 'corporate' ? 'company' : 'person')
    setTaxName(profile.name || '')
    setTaxId(profile.taxId || '')
    setTaxBranchNo(profile.branchCode || '')
    setTaxPhone(profile.phone || '')
    setTaxEmail(profile.email || '')
    setTaxAddress(profile.address || '')
  }

  /** registryKey: localStorage 객체 키(회원번호 또는 taxId_branch) */
  const applyTaxProfile = (registryKey: string, profile: TaxInvoiceProfile) => {
    setTaxMemberNo(isSyntheticTaxRegistryKey(registryKey) ? '' : registryKey)
    fillTaxFieldsFromProfile(profile)
  }

  const handleTaxProfileSearch = async () => {
    const result = await searchCartPanelTaxInvoiceProfile({
      keyword: taxSearchKeyword,
      taxSearchField,
      taxMemberRegistry,
      authStore: auth?.store,
      authRole: auth?.role,
      currentStoreId,
    })
    if (!result.ok) {
      setTaxSearchMessage(t(result.messageKey))
      return
    }
    applyTaxProfile(result.registryKey, result.profile)
    setTaxMemberNo(result.memberNo)
    if (result.messageKey === 'posTaxSearchLoadedServer') {
      setTaxMemberRegistry((prev) => ({ ...prev, [result.registryKey]: result.profile }))
    }
    if (result.messageKey === 'posTaxSearchLoadedServer') {
      setTaxSearchMessage(t('posTaxSearchLoadedServer'))
    } else {
      setTaxSearchMessage(t('posTaxSearchLoaded').replace('{no}', result.displayNo || result.registryKey))
    }
  }

  useEffect(() => {
    cashTenderedRef.current = cashTendered
  }, [cashTendered])

  /** 현금 권종 버튼: 누적 합산(100+100=200). 터치 POS에서 입력 포커스 유지 */
  const addCashTenderedAmount = useCallback(
    (amount: number) => {
      const el = cashTenderedInputRef.current
      markPaymentAmountInputFocused(el)
      const next = formatBahtAmountForField((parseBahtAmount(cashTenderedRef.current) || 0) + amount)
      cashTenderedRef.current = next
      setCashTendered(next)
      if (el) restorePaymentAmountInputFocus(el)
    },
    [markPaymentAmountInputFocused, restorePaymentAmountInputFocus]
  )

  const resetPaymentInputs = () => {
    setPayCash('')
    cashTenderedRef.current = ''
    setCashTendered('')
    setPayCard('')
    setPayPromptPay('')
    setPayQrType('THAI_QR')
    setPayTrueMoney('0')
    setPayWeChat('0')
    setPayAlipay('0')
    setPayUnionPay('0')
    setPayLinePay('0')
    setPayShopeePay('0')
    setPayOther('0')
    setPayDeliveryApp('0')
    setPayCrypto('')
    setCryptoMeta(null)
    const lines = adminPaymentLinesRef.current
    setPayAdminLineAmounts(Object.fromEntries(lines.map((i) => [i.id, '0'])))
  }

  const selectMenuSplitTargetPerson = useCallback(
    (personIdx: number) => {
      if (!showSplit || splitMode !== 'menu') return
      const count = Math.max(1, Number(splitCount) || 1)
      const safeIdx = Math.min(Math.max(0, personIdx), count - 1)
      tryCommitCurrentSplitGuestPaymentCapture()
      const fillAmount = Math.max(0, Number(menuSplitRemainingByPerson[safeIdx] || 0))
      setMenuSplitTargetPerson(safeIdx)
      const personMember = padSplitPersonIds(splitMemberIdByPerson, count)[safeIdx] || ''
      setSelectedMemberId(personMember)
      setMemberKeyword(personMember ? memberMap[personMember]?.memberNo || '' : '')
      resetPaymentInputs()
      menuSplitAutoAppliedKeyRef.current = ''
      if (fillAmount > 0.009) {
        applyMenuSplitPersonPayment(fillAmount, safeIdx)
      } else {
        splitDraftAssignedRef.current = null
      }
      scrollToPaymentMethods()
    },
    [
      showSplit,
      splitMode,
      splitCount,
      menuSplitRemainingByPerson,
      activePaymentTab,
      scrollToPaymentMethods,
      tryCommitCurrentSplitGuestPaymentCapture,
      splitMemberIdByPerson,
      memberMap,
    ]
  )

  const selectAmountSplitTargetPerson = useCallback(
    (personIdx: number) => {
      if (!showSplit || splitMode !== 'amount') return
      const count = Math.max(1, Number(splitCount) || 1)
      const safeIdx = Math.min(Math.max(0, personIdx), count - 1)
      tryCommitCurrentSplitGuestPaymentCapture()
      const fillAmount = Math.max(0, Number(amountSplitRemainingByPerson[safeIdx] || 0))
      setAmountSplitTargetPerson(safeIdx)
      const personMember = padSplitPersonIds(splitMemberIdByPerson, count)[safeIdx] || ''
      setSelectedMemberId(personMember)
      setMemberKeyword(personMember ? memberMap[personMember]?.memberNo || '' : '')
      resetPaymentInputs()
      splitDraftAssignedRef.current = null
      menuSplitAutoAppliedKeyRef.current = ''
      if (fillAmount > 0.009) {
        applyMenuSplitPersonPayment(fillAmount, safeIdx)
      }
      scrollToPaymentMethods()
    },
    [
      showSplit,
      splitMode,
      splitCount,
      amountSplitRemainingByPerson,
      activePaymentTab,
      scrollToPaymentMethods,
      tryCommitCurrentSplitGuestPaymentCapture,
      splitMemberIdByPerson,
      memberMap,
    ]
  )

  /** 결제 세션마다 초기화: 이전 주문·취소 건의 세금계산서 ON/필드가 다음 주문 memo·버튼 활성에 남지 않도록 */
  const resetTaxInvoiceUiState = () => {
    setNeedTaxInvoice(false)
    setShowTaxInvoiceDetails(true)
    setInvoiceCustomerType('person')
    setTaxSearchField('memberNo')
    setTaxSearchKeyword('')
    setTaxSearchMessage('')
    setTaxMemberNo('')
    setTaxName('')
    setTaxId('')
    setTaxBranchNo('')
    setTaxPhone('')
    setTaxEmail('')
    setTaxAddress('')
  }

  const moveAllAmountTo = (target: 'cash' | 'card' | 'qr' | 'delivery_app' | 'other' | 'crypto' | 'truemoney' | 'wechat' | 'alipay' | 'unionpay' | 'linepay' | 'shopeepay') => {
    const amount = Math.max(0, round2(collectableDue))
    resetPaymentInputs()
    const lines = adminPaymentLinesRef.current
    const walletToAdmin =
      lines.length > 0 &&
      (target === 'other' ||
        target === 'truemoney' ||
        target === 'wechat' ||
        target === 'alipay' ||
        target === 'unionpay' ||
        target === 'linepay' ||
        target === 'shopeepay')
    if (walletToAdmin) {
      const firstOther = lines.find((li) => li.category === 'other')
      const targetLine = target === 'other' && firstOther ? firstOther : lines[0]
      setPayAdminLineAmounts(
        Object.fromEntries(lines.map((li) => [li.id, li.id === targetLine?.id ? formatBahtAmountForField(amount) : '0']))
      )
      return
    }
    if (target === 'cash') setPayCash(formatBahtAmountForField(amount))
    if (target === 'card') setPayCard(formatBahtAmountForField(amount))
    if (target === 'qr') setPayPromptPay(formatBahtAmountForField(amount))
    if (target === 'delivery_app') {
      setPayDeliveryApp(formatBahtAmountForField(amount))
      setDeliveryPaymentChannel(
        resolveDefaultDeliveryPaymentChannel(
          cartPanelDeliveryChannelContext({
            deliveryAppProp,
            deliveryOrderNoProp,
            paymentTableNameOverride,
            customerMemo,
          })
        )
      )
    }
    if (target === 'other') setPayOther(formatBahtAmountForField(amount))
    if (target === 'crypto') return
    if (target === 'truemoney') setPayTrueMoney(formatBahtAmountForField(amount))
    if (target === 'wechat') setPayWeChat(formatBahtAmountForField(amount))
    if (target === 'alipay') setPayAlipay(formatBahtAmountForField(amount))
    if (target === 'unionpay') setPayUnionPay(formatBahtAmountForField(amount))
    if (target === 'linepay') setPayLinePay(formatBahtAmountForField(amount))
    if (target === 'shopeepay') setPayShopeePay(formatBahtAmountForField(amount))
  }

  type MoveTarget =
    | 'cash'
    | 'card'
    | 'qr'
    | 'delivery_app'
    | 'other'
    | 'truemoney'
    | 'wechat'
    | 'alipay'
    | 'unionpay'
    | 'linepay'
    | 'shopeepay'
    | 'crypto'

  const isWalletMoveTarget = (target: MoveTarget) =>
    target === 'other' ||
    target === 'truemoney' ||
    target === 'wechat' ||
    target === 'alipay' ||
    target === 'unionpay' ||
    target === 'linepay' ||
    target === 'shopeepay'

  const splitDraftBadgeText = (() => {
    const draft = splitDraftAssignedRef.current
    if (!draft || draft.amount <= 0.0001) return ''
    return `${tr('posDutchDraftAssigned', '임시 배정')} ${formatBahtWhole(draft.amount)}`
  })()

  const renderSplitGuestAmountRows = (
    primaryAmount: number,
    paidAmount: number,
    primaryLabelKey: 'posSplitCardAssign' | 'posSplitCardShare',
    primaryFallback: string,
    paidComplete?: boolean
  ) => (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-1.5 gap-y-0.5 leading-tight">
      <span className="truncate text-[11px] text-muted-foreground">
        {tr(primaryLabelKey, primaryFallback)}
      </span>
      <span className="text-right text-sm font-bold tabular-nums">{formatBahtWhole(primaryAmount)}</span>
      <span className="truncate text-[11px] text-muted-foreground">{tr('posSplitCardPaid', '결제')}</span>
      <span
        className={cn(
          'text-right text-sm font-bold tabular-nums',
          paidComplete && 'text-emerald-700 dark:text-emerald-300'
        )}
      >
        {formatBahtWhole(paidAmount)}
      </span>
    </div>
  )

  const applyDeltaToTarget = (target: MoveTarget, delta: number) => {
    if (!Number.isFinite(delta) || Math.abs(delta) < 0.0001) return
    const lines = adminPaymentLinesRef.current
    const walletTarget = isWalletMoveTarget(target)
    if (lines.length > 0 && walletTarget) {
      setShowOtherPayments(true)
      const firstOther = lines.find((li) => li.category === 'other')
      const focusId =
        target === 'other' && firstOther
          ? firstOther.id
          : lines.find((li) => li.category === 'qr')?.id ?? lines[0].id
      setPayAdminLineAmounts((prev) => {
        const next: Record<string, string> = {}
        for (const li of lines) next[li.id] = String(Math.max(0, parseFloat(prev[li.id] || '0') || 0))
        next[focusId] = String(Math.max(0, (parseFloat(next[focusId]) || 0) + delta))
        return next
      })
      return
    }
    if (target === 'cash') setPayCash((p) => formatBahtAmountForField(Math.max(0, parseBahtAmount(p) + delta)))
    if (target === 'card') setPayCard((p) => formatBahtAmountForField(Math.max(0, parseBahtAmount(p) + delta)))
    if (target === 'qr') setPayPromptPay((p) => formatBahtAmountForField(Math.max(0, parseBahtAmount(p) + delta)))
    if (target === 'delivery_app') setPayDeliveryApp((p) => String(Math.max(0, (parseFloat(p || '0') || 0) + delta)))
    if (target === 'other') {
      setShowOtherPayments(true)
      setPayOther((p) => String(Math.max(0, (parseFloat(p || '0') || 0) + delta)))
    }
    if (target === 'truemoney') { setShowOtherPayments(true); setPayTrueMoney((p) => String(Math.max(0, (parseFloat(p || '0') || 0) + delta))) }
    if (target === 'wechat') { setShowOtherPayments(true); setPayWeChat((p) => String(Math.max(0, (parseFloat(p || '0') || 0) + delta))) }
    if (target === 'alipay') { setShowOtherPayments(true); setPayAlipay((p) => String(Math.max(0, (parseFloat(p || '0') || 0) + delta))) }
    if (target === 'unionpay') { setShowOtherPayments(true); setPayUnionPay((p) => String(Math.max(0, (parseFloat(p || '0') || 0) + delta))) }
    if (target === 'linepay') { setShowOtherPayments(true); setPayLinePay((p) => String(Math.max(0, (parseFloat(p || '0') || 0) + delta))) }
    if (target === 'shopeepay') { setShowOtherPayments(true); setPayShopeePay((p) => String(Math.max(0, (parseFloat(p || '0') || 0) + delta))) }
    if (target === 'crypto') return
  }

  const activePaymentTabToMoveTarget = (tab: PaymentMethodTab): MoveTarget =>
    tab === 'delivery_app' ? 'delivery_app' : tab === 'other' ? 'other' : tab

  /** 더치페이: 손님 확정 후 현재 결제 탭에 해당 인원분만 입력(메뉴·금액 공통) */
  const applyMenuSplitPersonPayment = (amount: number, personIdx: number) => {
    const amt = round2(Math.max(0, amount))
    if (amt <= 0.009 || !showSplit) return
    if (splitMode === 'menu' && menuSplitPendingQtyTotal > 0.009) return
    const target = activePaymentTabToMoveTarget(activePaymentTab)
    applyDeltaToTarget(target, amt)
    splitDraftAssignedRef.current = {
      target,
      amount: amt,
      personIdx,
    }
  }

  /** 탭/라벨 클릭 시: 1인 금액만 해당 수단에 반영 (replace 모드면 기존 임시 배정분을 이동) */
  const addDutchAmountOnly = (target: MoveTarget, opts?: { replaceCurrentDraft?: boolean }) => {
    if (showSplit && splitMode === 'menu' && menuSplitPendingQtyTotal > 0.009) return
    const replaceCurrentDraft = opts?.replaceCurrentDraft === true
    const count = effectiveDutchCount
    const prevDraft = replaceCurrentDraft ? splitDraftAssignedRef.current : null
    let perPerson = showSplit && splitMode === 'menu'
      ? Math.max(0, Number(menuSplitRemainingByPerson[menuSplitTargetPersonIndex] || 0))
      : showSplit && splitMode === 'amount'
        ? Math.max(0, Number(amountSplitRemainingByPerson[amountSplitTargetPersonIndex] || 0))
        : currentSplitTargetAmount
    if (replaceCurrentDraft) {
      if (prevDraft && prevDraft.amount > 0) {
        applyDeltaToTarget(prevDraft.target, -prevDraft.amount)
        if (showSplit && splitMode === 'menu') {
          perPerson = Math.max(0, Number(menuSplitRemainingByPerson[menuSplitTargetPersonIndex] || 0))
        }
        if (showSplit && splitMode === 'amount' && prevDraft.personIdx != null) {
          perPerson = Math.max(0, Number(amountSplitRemainingByPerson[amountSplitTargetPersonIndex] || 0))
        }
      }
    }
    const adminLineSum = adminPaymentLines.reduce(
      (s, i) => s + (parseBahtAmount(payAdminLineAmounts[i.id] || '0') || 0),
      0
    )
    const legacyWalletSum =
      (parseBahtAmount(payTrueMoney) || 0) +
      (parseBahtAmount(payWeChat) || 0) +
      (parseBahtAmount(payAlipay) || 0) +
      (parseBahtAmount(payUnionPay) || 0) +
      (parseBahtAmount(payLinePay) || 0) +
      (parseBahtAmount(payShopeePay) || 0) +
      (parseBahtAmount(payOther) || 0)
    const paymentFieldSum =
      (parseBahtAmount(payCash) || 0) +
      (parseBahtAmount(payCard) || 0) +
      (parseBahtAmount(payPromptPay) || 0) +
      (useAdminPaymentLines ? adminLineSum : legacyWalletSum) +
      (parseBahtAmount(payDeliveryApp) || 0)
    const draftRemoved =
      replaceCurrentDraft && prevDraft && prevDraft.amount > 0 ? prevDraft.amount : 0
    const remain = Math.max(0, total - Math.max(0, paymentFieldSum - draftRemoved))
    const addAmount =
      showSplit && (splitMode === 'menu' || splitMode === 'amount')
        ? Math.min(perPerson, remain)
        : splitPaidSteps >= count - 1
          ? remain
          : Math.min(perPerson, remain)
    if (addAmount <= 0) {
      if (replaceCurrentDraft && prevDraft && prevDraft.amount > 0) {
        applyDeltaToTarget(prevDraft.target, prevDraft.amount)
        splitDraftAssignedRef.current = prevDraft
      }
      return
    }
    applyDeltaToTarget(target, addAmount)
    if (replaceCurrentDraft) {
      splitDraftAssignedRef.current = {
        target,
        amount: addAmount,
        personIdx:
          showSplit && splitMode === 'menu'
            ? menuSplitTargetPersonIndex
            : showSplit && splitMode === 'amount'
              ? amountSplitTargetPersonIndex
              : null,
      }
    }
  }

  const applyFullAmountToSingleAdminLine = (lineId: string) => {
    const amount = Math.max(0, round2(collectableDue))
    resetPaymentInputs()
    const lines = adminPaymentLinesRef.current
    setPayAdminLineAmounts(Object.fromEntries(lines.map((li) => [li.id, li.id === lineId ? formatBahtAmountForField(amount) : '0'])))
  }

  const addDutchAmountToAdminLine = (lineId: string) => {
    const count = effectiveDutchCount
    const perPerson =
      showSplit && splitMode === 'menu'
        ? Math.max(0, Number(menuSplitRemainingByPerson[menuSplitTargetPersonIndex] || 0))
        : showSplit && splitMode === 'amount'
          ? Math.max(0, Number(amountSplitRemainingByPerson[amountSplitTargetPersonIndex] || 0))
          : currentSplitTargetAmount
    const adminLineSum = adminPaymentLines.reduce(
      (s, i) => s + (parseBahtAmount(payAdminLineAmounts[i.id] || '0') || 0),
      0
    )
    const legacyWalletSum =
      (parseBahtAmount(payTrueMoney) || 0) +
      (parseBahtAmount(payWeChat) || 0) +
      (parseBahtAmount(payAlipay) || 0) +
      (parseBahtAmount(payUnionPay) || 0) +
      (parseBahtAmount(payLinePay) || 0) +
      (parseBahtAmount(payShopeePay) || 0) +
      (parseBahtAmount(payOther) || 0)
    const currentSum =
      (parseBahtAmount(payCash) || 0) +
      (parseBahtAmount(payCard) || 0) +
      (parseBahtAmount(payPromptPay) || 0) +
      (useAdminPaymentLines ? adminLineSum : legacyWalletSum) +
      (parseBahtAmount(payDeliveryApp) || 0)
    const remain = Math.max(0, total - currentSum)
    const addAmount =
      showSplit && (splitMode === 'menu' || splitMode === 'amount')
        ? Math.min(perPerson, remain)
        : splitPaidSteps >= count - 1
          ? remain
          : Math.min(perPerson, remain)
    if (addAmount <= 0) return
    setShowOtherPayments(true)
    setPayAdminLineAmounts((prev) => {
      const lines = adminPaymentLinesRef.current
      const next: Record<string, string> = {}
      for (const li of lines) next[li.id] = String(parseFloat(prev[li.id] || '0') || 0)
      next[lineId] = String((parseFloat(next[lineId]) || 0) + addAmount)
      return next
    })
  }

  const adjustMenuSplitPendingQty = (itemId: string, delta: number) => {
    if (!showSplit || splitMode !== 'menu' || !Number.isFinite(delta) || delta === 0) return
    const targetItem = cartItems.find((it) => it.id === itemId)
    if (!targetItem) return
    const qtyTotal = Math.max(0, Number(targetItem.quantity) || 0)
    setMenuSplitPendingQty((prevPending) => {
      const row = Array.isArray(menuSplitAssigned[itemId]) ? menuSplitAssigned[itemId] : []
      const assigned = row.reduce((s, v) => s + Math.max(0, Number(v || 0)), 0)
      const currentPending = Math.max(0, Number(prevPending[itemId] || 0))
      const pickable = Math.max(0, qtyTotal - assigned - currentPending)
      if (delta > 0) {
        if (pickable <= 0) return prevPending
        const nextPending = round2(currentPending + Math.min(pickable, delta))
        return { ...prevPending, [itemId]: nextPending }
      }
      const nextPending = round2(Math.max(0, currentPending + delta))
      if (nextPending <= 0.009) {
        const { [itemId]: _removed, ...rest } = prevPending
        return rest
      }
      return { ...prevPending, [itemId]: nextPending }
    })
    splitDraftAssignedRef.current = null
    menuSplitAutoAppliedKeyRef.current = ''
  }

  const commitMenuPendingToPerson = useCallback(
    (personIdx: number) => {
      if (!showSplit || splitMode !== 'menu') return
      const count = Math.max(1, Number(splitCount) || 1)
      const safeIdx = Math.min(Math.max(0, personIdx), count - 1)
      // 이미 즉시 결제한 손님에게 메뉴를 더 얹으면 승인 기록이 덮어써진다
      if (splitStepsRef.current.some((s) => s.personIndex === safeIdx)) {
        void appAlert(
          tr('posSplitStepPersonAlreadyPaid', '이미 결제를 마친 손님입니다. 다른 손님에게 메뉴를 지정해 주세요.')
        )
        return
      }
      const pendingSnapshot = { ...menuSplitPendingQty }
      const pendingFillAmount = menuSplitPendingAmount
      let committed = false
      setMenuSplitAssigned((prev) => {
        const next: Record<string, number[]> = { ...prev }
        for (const item of cartItems) {
          const addQty = Math.max(0, Number(pendingSnapshot[item.id] || 0))
          if (addQty <= 0) continue
          const qtyTotal = Math.max(0, Number(item.quantity) || 0)
          const row = Array.from({ length: count }, (_, i) =>
            Math.max(0, Number((prev[item.id] || [])[i] || 0))
          )
          const others = row.reduce((s, v, i) => (i === safeIdx ? s : s + Math.max(0, Number(v || 0))), 0)
          const canAdd = Math.min(addQty, Math.max(0, qtyTotal - others - row[safeIdx]))
          if (canAdd <= 0) continue
          committed = true
          row[safeIdx] = round2(row[safeIdx] + canAdd)
          next[item.id] = row
        }
        return next
      })
      if (committed) setMenuSplitPendingQty({})
      setMenuSplitTargetPerson(safeIdx)
      resetPaymentInputs()
      menuSplitAutoAppliedKeyRef.current = ''
      const fillAmount = committed
        ? pendingFillAmount
        : Math.max(0, Number(menuSplitRemainingByPerson[safeIdx] || 0))
      if (fillAmount > 0.009) {
        applyMenuSplitPersonPayment(fillAmount, safeIdx)
      } else {
        splitDraftAssignedRef.current = null
      }
      scrollToPaymentMethods()
    },
    [
      showSplit,
      splitMode,
      splitCount,
      cartItems,
      menuSplitPendingQty,
      menuSplitPendingAmount,
      menuSplitRemainingByPerson,
      activePaymentTab,
      scrollToPaymentMethods,
    ]
  )

  useEffect(() => {
    setMenuSplitTargetPerson((prev) => {
      const maxIdx = Math.max(0, Math.max(1, Number(splitCount) || 1) - 1)
      return Math.min(Math.max(0, prev), maxIdx)
    })
    setAmountSplitTargetPerson((prev) => {
      const maxIdx = Math.max(0, Math.max(1, Number(splitCount) || 1) - 1)
      return Math.min(Math.max(0, prev), maxIdx)
    })
  }, [splitCount])

  /** 금액 더치: 결제 대상 인원 잔액이 0이면 다음 미결제 인원으로 자동 전환 */
  useEffect(() => {
    if (!showPaymentModal || !showSplit || splitMode !== 'amount') return
    const currentRemaining = Math.max(
      0,
      Number(amountSplitRemainingByPerson[amountSplitTargetPersonIndex] || 0)
    )
    if (currentRemaining > 0.009) return
    const nextIdx = amountSplitRemainingByPerson.findIndex((r) => Math.max(0, Number(r || 0)) > 0.009)
    if (nextIdx >= 0 && nextIdx !== amountSplitTargetPersonIndex) {
      setAmountSplitTargetPerson(nextIdx)
    }
  }, [
    showPaymentModal,
    showSplit,
    splitMode,
    amountSplitRemainingByPerson,
    amountSplitTargetPersonIndex,
  ])

  /** 메뉴 더치: 결제 대상 인원 잔액이 0이면 다음 미결제 인원으로 자동 전환 */
  useEffect(() => {
    if (!showPaymentModal || !showSplit || splitMode !== 'menu') return
    if (menuSplitPendingQtyTotal > 0.009) return
    const currentRemaining = Math.max(
      0,
      Number(menuSplitRemainingByPerson[menuSplitTargetPersonIndex] || 0)
    )
    if (currentRemaining > 0.009) return
    const nextIdx = menuSplitRemainingByPerson.findIndex((r) => Math.max(0, Number(r || 0)) > 0.009)
    if (nextIdx >= 0 && nextIdx !== menuSplitTargetPersonIndex) {
      setMenuSplitTargetPerson(nextIdx)
    }
  }, [
    showPaymentModal,
    showSplit,
    splitMode,
    menuSplitPendingQtyTotal,
    menuSplitRemainingByPerson,
    menuSplitTargetPersonIndex,
  ])

  /**
   * 즉시 결제 모드: 손님 1명분 카드는 EDC, QR은 KBank 승인까지 그 자리에서 받는다.
   * 승인 실패·취소면 ok:false — 호출부는 단계 진행을 멈춘다.
   */
  const settleSplitGuestPayment = async (
    personIdx: number,
    cap: number
  ): Promise<{ ok: boolean; step?: PosSplitStepSettlement }> => {
    if (!splitImmediateSettleEnabled) return { ok: true }
    let snap = buildPaymentSnapshot()
    if (!paymentSnapshotHasAmount(snap)) return { ok: true }
    if (cap > 0.005) snap = capCartPanelPaymentSnapshot(snap, cap)
    if (splitStepMixesCardAndQr(snap)) {
      await appAlert(
        tr(
          'posSplitStepCardQrMixed',
          '한 손님이 카드와 QR을 함께 낼 수는 없습니다. 인원을 나누어 따로 결제해 주세요.'
        )
      )
      return { ok: false }
    }
    let external: Extract<PosSplitExternalSettleResult, { ok: true }> | null = null
    if (splitStepNeedsExternalSettle(snap) && onSplitStepExternalSettle) {
      splitStepBusyRef.current = true
      setSplitStepInFlight((Number(snap.paymentQr) || 0) > 0.005 ? 'qr' : 'card')
      try {
        const res = await onSplitStepExternalSettle({
          payment: snap,
          orderType: orderType === 'dine-in' ? 'dine_in' : orderType,
          orderLabel: paymentTableNameOverride || selectedTable?.name || '',
        })
        if (!res.ok) {
          if (res.message === 'kbank_qr_not_paid') {
            await appAlert(
              tr('posSplitStepQrNotPaid', 'QR 결제가 완료되지 않았습니다. 이 손님은 아직 미결제입니다.')
            )
          }
          return { ok: false }
        }
        external = res
      } finally {
        splitStepBusyRef.current = false
        setSplitStepInFlight(null)
      }
    }
    if (!splitSessionIdRef.current) splitSessionIdRef.current = newSplitPaymentSessionId()
    const step = buildSplitStepSettlement({ personIndex: personIdx, snapshot: snap, external })
    splitStepsRef.current = upsertSplitStepSettlement(splitStepsRef.current, step)
    splitLockedRef.current = true
    setSplitSettledStepCount(splitStepsRef.current.length)
    return { ok: true, step }
  }

  /** 단계 결제 1건을 DB에 남긴다 — 새로고침 후 같은 주문을 열면 이어서 진행 */
  const persistSplitStep = (
    step: PosSplitStepSettlement,
    next: { menuPaid: number[]; amountPaid: number[]; paidSteps: number },
    alertOnFail = true
  ) => {
    if (!splitImmediateSettleEnabled || !currentStoreId) return
    const sessionId = splitSessionIdRef.current
    if (!sessionId) return
    const count = Math.max(1, Number(splitCount) || 1)
    const splitState: PosSplitSessionState = {
      splitMode,
      splitCount: count,
      splitPaidSteps: next.paidSteps,
      menuSplitAssigned,
      menuSplitPaidByPerson: next.menuPaid,
      amountSplitPaidByPerson: next.amountPaid,
      splitPaymentsByPerson: splitPaymentsByPersonRef.current.map((p) => p ?? null),
      splitMemberIdByPerson: padSplitPersonIds(splitMemberIdByPerson, count),
      splitCollabJoinByPerson: padSplitPersonFlags(splitCollabJoinByPerson, count, true),
      cartItemIds: cartItemsRef.current.map((i) => i.id),
      total: subtotal,
    }
    const snapshot = splitPaymentsByPersonRef.current[step.personIndex] ?? null
    const pending = recordPosOrderSplitPayment({
      storeCode: currentStoreId,
      orderId: normalizeExistingPosOrderId(checkoutExistingPosOrderIdRef.current),
      orderLabel: paymentTableNameOverride || selectedTable?.name || '',
      sessionId,
      personIndex: step.personIndex,
      personCount: count,
      splitMode,
      amount: step.amount,
      paymentCash: step.paymentCash,
      paymentCard: step.paymentCard,
      paymentQr: step.paymentQr,
      paymentOther: step.paymentOther,
      paymentSnapshot: snapshot,
      linkposPayment: step.linkposPayment ?? null,
      kbankPartnerTxnId: step.kbankPartnerTxnId,
      kbankTxnNo: step.kbankTxnNo,
      splitState,
    }).then(async (res) => {
      if (res.success) {
        step.recordId = res.id ?? null
        return
      }
      if (String(res.message || '').includes('table missing')) {
        console.warn('[pos split] pos_order_split_payments 테이블 없음 — 단계 결제 복원 불가')
        return
      }
      if (!alertOnFail) return
      await appAlert(
        tr(
          'posSplitStepRecordFailed',
          '결제는 완료됐지만 진행 기록 저장에 실패했습니다. 이 창을 닫지 말고 나머지 손님 결제를 이어서 끝내 주세요.'
        )
      )
    })
    splitPersistPendingRef.current = [...splitPersistPendingRef.current, pending]
  }

  const nextSplitPaidArray = (prev: number[], idx: number, paid: number) => {
    const count = Math.max(1, Number(splitCount) || 1)
    const next = Array.from({ length: count }, (_, i) => Math.max(0, Number(prev[i] || 0)))
    next[idx] = round2(Number(prev[idx] || 0) + paid)
    return next
  }

  /** 더치페이 「일부 결제」: 진행만 누적 (금액은 탭 클릭으로 이미 입력됨). 패널 없이도 일부 결제만으로 단계 증가 가능 */
  const confirmSplitStep = async () => {
    if (splitStepBusyRef.current) return
    if (showSplit) {
      const count = Math.max(1, Number(splitCount) || 1)
      if (splitPaidSteps >= count) return
      if (splitMode === 'menu') {
        if (menuSplitPendingQtyTotal > 0.009) return
        const idx = menuSplitTargetPersonIndex
        const remaining = Math.max(0, Number(menuSplitRemainingByPerson[idx] || 0))
        const due = Math.max(0, Number(menuSplitDueByPerson[idx] || 0))
        if (due <= 0.009 || paymentSum < remaining - 0.009) return
        const paidThisStep = round2(Math.min(remaining, paymentSum))
        const settled = await settleSplitGuestPayment(idx, paidThisStep)
        if (!settled.ok) return
        captureSplitPaymentForPerson(idx, paidThisStep)
        showPostCashChangeForSplitStepIfNeeded()
        const nextMenuPaid = nextSplitPaidArray(menuSplitPaidByPerson, idx, paidThisStep)
        const nextFillIdx = nextMenuPaid.findIndex(
          (_, i) =>
            round2(Math.max(0, Number(menuSplitDueByPerson[i] || 0) - Number(nextMenuPaid[i] || 0))) > 0.009
        )
        const nextFillAmount =
          nextFillIdx >= 0
            ? round2(
                Math.max(
                  0,
                  Number(menuSplitDueByPerson[nextFillIdx] || 0) - Number(nextMenuPaid[nextFillIdx] || 0)
                )
              )
            : 0
        setMenuSplitPaidByPerson(nextMenuPaid)
        if (nextFillIdx >= 0) setMenuSplitTargetPerson(nextFillIdx)
        if (settled.step) {
          persistSplitStep(settled.step, {
            menuPaid: nextMenuPaid,
            amountPaid: amountSplitPaidByPerson,
            paidSteps: Math.min(count, splitPaidSteps + 1),
          })
        }
        resetPaymentInputs()
        setSplitPaidSteps((prev) => Math.min(count, prev + 1))
        setMenuSplitPendingQty({})
        menuSplitAutoAppliedKeyRef.current = ''
        if (nextFillIdx >= 0 && nextFillAmount > 0.009) {
          applyMenuSplitPersonPayment(nextFillAmount, nextFillIdx)
        } else {
          splitDraftAssignedRef.current = null
        }
        scrollToPaymentMethods()
        return
      }
      const completedIdx = amountSplitTargetPersonIndex
      const remaining = Math.max(0, Number(amountSplitRemainingByPerson[completedIdx] || 0))
      const due = Math.max(0, Number(amountSplitDueByPerson[completedIdx] || 0))
      if (due <= 0.009) return
      if (remaining <= 0.009) {
        const pendingIdx = amountSplitRemainingByPerson.findIndex(
          (r) => Math.max(0, Number(r || 0)) > 0.009
        )
        if (pendingIdx >= 0) {
          setAmountSplitTargetPerson(pendingIdx)
          const nextFill = Math.max(0, Number(amountSplitRemainingByPerson[pendingIdx] || 0))
          if (nextFill > 0.009) applyMenuSplitPersonPayment(nextFill, pendingIdx)
        }
        return
      }
      if (paymentSum < remaining - 0.009) return
      const paidThisStep = round2(Math.min(remaining, paymentSum))
      const settled = await settleSplitGuestPayment(completedIdx, paidThisStep)
      if (!settled.ok) return
      captureSplitPaymentForPerson(completedIdx, paidThisStep)
      showPostCashChangeForSplitStepIfNeeded()
      const nextAmountPaid = nextSplitPaidArray(amountSplitPaidByPerson, completedIdx, paidThisStep)
      const nextFillIdx = nextAmountPaid.findIndex(
        (_, i) =>
          round2(Math.max(0, Number(amountSplitDueByPerson[i] || 0) - Number(nextAmountPaid[i] || 0))) > 0.009
      )
      const nextFillAmount =
        nextFillIdx >= 0
          ? round2(
              Math.max(
                0,
                Number(amountSplitDueByPerson[nextFillIdx] || 0) - Number(nextAmountPaid[nextFillIdx] || 0)
              )
            )
          : 0
      setAmountSplitPaidByPerson(nextAmountPaid)
      if (nextFillIdx >= 0) setAmountSplitTargetPerson(nextFillIdx)
      if (settled.step) {
        persistSplitStep(settled.step, {
          menuPaid: menuSplitPaidByPerson,
          amountPaid: nextAmountPaid,
          paidSteps: Math.min(count, splitPaidSteps + 1),
        })
      }
      resetPaymentInputs()
      setSplitPaidSteps((prev) => Math.min(count, prev + 1))
      splitDraftAssignedRef.current = null
      menuSplitAutoAppliedKeyRef.current = ''
      if (nextFillIdx >= 0 && nextFillAmount > 0.009) {
        applyMenuSplitPersonPayment(nextFillAmount, nextFillIdx)
      }
      scrollToPaymentMethods()
      return
    } else {
      const snap = buildPaymentSnapshot()
      if ((snap.paymentCash || 0) > 0.005) {
        onSplitCashPaymentStep?.(snap)
        showPostCashChangeForSplitStepIfNeeded()
      }
      splitDraftAssignedRef.current = null
      setSplitPaidSteps((prev) => prev + 1)
    }
  }

  const finalizeSplitPaymentForPerson = (personIdx: number) => {
    const count = Math.max(1, Number(splitCount) || 1)
    const safeIdx = Math.min(Math.max(0, personIdx), count - 1)
    const existing = splitPaymentsByPersonRef.current[safeIdx]
    if (existing && paymentSnapshotHasAmount(existing)) return false
    const snap = buildPaymentSnapshot()
    if (!paymentSnapshotHasAmount(snap)) return false
    const remaining =
      splitMode === 'menu'
        ? Math.max(0, Number(menuSplitRemainingByPerson[safeIdx] || 0))
        : Math.max(0, Number(amountSplitRemainingByPerson[safeIdx] || 0))
    if (remaining <= SPLIT_AMOUNT_EPS) return false
    const snapSum = round2(sumCartPanelPaymentSnapshot(snap))
    if (snapSum <= SPLIT_AMOUNT_EPS) return false
    const paidThisStep = round2(Math.min(remaining, snapSum))
    captureSplitPaymentForPerson(safeIdx, paidThisStep)
    if (splitMode === 'menu') {
      setMenuSplitPaidByPerson((prev) => {
        const next = Array.from({ length: count }, (_, i) => Math.max(0, Number(prev[i] || 0)))
        next[safeIdx] = round2(Number(prev[safeIdx] || 0) + paidThisStep)
        return next
      })
    } else {
      setAmountSplitPaidByPerson((prev) => {
        const next = Array.from({ length: count }, (_, i) => Math.max(0, Number(prev[i] || 0)))
        next[safeIdx] = round2(Number(prev[safeIdx] || 0) + paidThisStep)
        return next
      })
    }
    setSplitCaptureTick((t) => t + 1)
    return true
  }

  const finalizeSplitPaymentsForReceipt = () => {
    if (!showSplit) return
    const count = Math.max(1, Number(splitCount) || 1)
    const targetIdx =
      splitMode === 'menu'
        ? Math.min(menuSplitTargetPersonIndex, count - 1)
        : Math.min(amountSplitTargetPersonIndex, count - 1)
    finalizeSplitPaymentForPerson(targetIdx)
    const pendingIdx =
      splitMode === 'menu'
        ? menuSplitRemainingByPerson.findIndex((r) => Math.max(0, Number(r || 0)) > SPLIT_AMOUNT_EPS)
        : amountSplitRemainingByPerson.findIndex((r) => Math.max(0, Number(r || 0)) > SPLIT_AMOUNT_EPS)
    if (pendingIdx >= 0 && pendingIdx !== targetIdx) {
      finalizeSplitPaymentForPerson(pendingIdx)
    }
  }

  /**
   * 「결제 완료」에서 마지막 손님 입력분(일부 결제 생략)도 카드·QR이면 먼저 승인받는다.
   * 그래야 최종 저장 단계에서 EDC·QR을 다시 청구하지 않는다.
   */
  const settleLastSplitGuestBeforeComplete = async (): Promise<{
    ok: boolean
    step?: PosSplitStepSettlement
    next?: { menuPaid: number[]; amountPaid: number[]; paidSteps: number }
  }> => {
    if (!showSplit || !splitImmediateSettleEnabled) return { ok: true }
    const count = Math.max(1, Number(splitCount) || 1)
    const remainingOf = (i: number) =>
      splitMode === 'menu'
        ? Math.max(0, Number(menuSplitRemainingByPerson[i] || 0))
        : Math.max(0, Number(amountSplitRemainingByPerson[i] || 0))
    const hasCapture = (i: number) => {
      const c = splitPaymentsByPersonRef.current[i]
      return Boolean(c && paymentSnapshotHasAmount(c))
    }
    let idx =
      splitMode === 'menu'
        ? Math.min(menuSplitTargetPersonIndex, count - 1)
        : Math.min(amountSplitTargetPersonIndex, count - 1)
    if (hasCapture(idx) || remainingOf(idx) <= SPLIT_AMOUNT_EPS) {
      idx = Array.from({ length: count }, (_, i) => i).findIndex((i) => remainingOf(i) > SPLIT_AMOUNT_EPS)
    }
    if (idx < 0 || hasCapture(idx)) return { ok: true }
    const remaining = remainingOf(idx)
    if (remaining <= SPLIT_AMOUNT_EPS) return { ok: true }
    const snapSum = round2(sumCartPanelPaymentSnapshot(buildPaymentSnapshot()))
    if (snapSum <= SPLIT_AMOUNT_EPS) return { ok: true }
    const cap = round2(Math.min(remaining, snapSum))
    const settled = await settleSplitGuestPayment(idx, cap)
    if (!settled.ok) return { ok: false }
    if (!settled.step) return { ok: true }
    return {
      ok: true,
      step: settled.step,
      next: {
        menuPaid:
          splitMode === 'menu' ? nextSplitPaidArray(menuSplitPaidByPerson, idx, cap) : menuSplitPaidByPerson,
        amountPaid:
          splitMode === 'amount' ? nextSplitPaidArray(amountSplitPaidByPerson, idx, cap) : amountSplitPaidByPerson,
        paidSteps: Math.min(count, splitPaidSteps + 1),
      },
    }
  }

  useEffect(() => {
    if (!showPaymentModal) return
    // 이미 카드·QR로 결제된 손님이 있으면 진행 상태를 지우지 않는다(이중 청구 방지)
    if (splitLockedRef.current) return
    setSplitPaidSteps(0)
    splitPaymentsByPersonRef.current = []
    setAmountSplitPaidByPerson([])
    setMenuSplitPaidByPerson([])
    setMenuSplitPendingQty({})
    setSplitCaptureTick((t) => t + 1)
  }, [showPaymentModal, splitCount, total])

  /** 모달을 닫을 때 더치페이·일부 결제 진행 초기화 (다음 결제 시 전액 자동 입력과 충돌 방지) */
  useEffect(() => {
    if (!showPaymentModal) {
      resetPaymentInputs()
      setShowSplit(false)
      setSplitPaidSteps(0)
      setSplitMode('amount')
      setMenuSplitAssigned({})
      setMenuSplitPendingQty({})
      setMenuSplitPaidByPerson([])
      setAmountSplitPaidByPerson([])
      setAmountSplitTargetPerson(0)
      splitPaymentsByPersonRef.current = []
      splitDraftAssignedRef.current = null
      menuSplitAutoAppliedKeyRef.current = ''
      couponScanAutoSubmitRef.current = null
      memberFieldCouponAutoRef.current = null
      setSplitMemberIdByPerson([])
      setSplitCollabJoinByPerson([])
      splitSessionIdRef.current = ''
      splitStepsRef.current = []
      splitPersistPendingRef.current = []
      splitLockedRef.current = false
      splitRestoreCheckedForOrderRef.current = null
      setSplitSettledStepCount(0)
    }
  }, [showPaymentModal])

  const applySplitSessionRestore = (
    state: PosSplitSessionState,
    sessionId: string,
    rows: PosOrderSplitPaymentRow[]
  ) => {
    const count = Math.max(1, Number(state.splitCount) || 1)
    splitLockedRef.current = true
    splitSessionIdRef.current = sessionId
    splitStepsRef.current = rows.reduce<PosSplitStepSettlement[]>(
      (acc, r) =>
        upsertSplitStepSettlement(
          acc,
          buildSplitStepSettlement({
            personIndex: r.person_index,
            snapshot: {
              paymentCash: Number(r.payment_cash) || 0,
              paymentCard: Number(r.payment_card) || 0,
              paymentQr: Number(r.payment_qr) || 0,
              paymentOther: Number(r.payment_other) || 0,
            } as CartPanelPaymentPayload,
            external: {
              ok: true,
              linkposPayment: r.linkpos_payment,
              ...(r.kbank_partner_txn_id ? { kbankPartnerTxnId: r.kbank_partner_txn_id } : {}),
              ...(r.kbank_txn_no ? { kbankTxnNo: r.kbank_txn_no } : {}),
            },
            recordId: r.id,
          })
        ),
      []
    )
    setSplitSettledStepCount(splitStepsRef.current.length)
    const captures = (Array.isArray(state.splitPaymentsByPerson) ? state.splitPaymentsByPerson : []).map(
      (p) => p ?? undefined
    )
    splitPaymentsByPersonRef.current = captures
    const firstOpen = Array.from({ length: count }, (_, i) => i).find((i) => {
      const c = captures[i]
      return !(c && paymentSnapshotHasAmount(c))
    })
    splitModePrevRef.current = state.splitMode
    setShowSplit(true)
    setSplitMode(state.splitMode)
    setSplitCount(count)
    setSplitCountDraft(null)
    setMenuSplitAssigned(state.menuSplitAssigned || {})
    setMenuSplitPendingQty({})
    setMenuSplitPaidByPerson(Array.isArray(state.menuSplitPaidByPerson) ? state.menuSplitPaidByPerson : [])
    setAmountSplitPaidByPerson(Array.isArray(state.amountSplitPaidByPerson) ? state.amountSplitPaidByPerson : [])
    setSplitPaidSteps(Math.min(count, Math.max(0, Number(state.splitPaidSteps) || 0)))
    setSplitMemberIdByPerson(padSplitPersonIds(state.splitMemberIdByPerson || [], count))
    setSplitCollabJoinByPerson(padSplitPersonFlags(state.splitCollabJoinByPerson || [], count, true))
    if (firstOpen != null) {
      if (state.splitMode === 'menu') setMenuSplitTargetPerson(firstOpen)
      else setAmountSplitTargetPerson(firstOpen)
    }
    resetPaymentInputs()
    splitDraftAssignedRef.current = null
    menuSplitAutoAppliedKeyRef.current = ''
    setSplitCaptureTick((t) => t + 1)
  }

  /** 같은 주문에 저장된 단계 결제(카드·QR 승인 완료분)가 있으면 이어서 진행하도록 묻는다 */
  const restoreOpenSplitSession = async (orderId: number, isStale: () => boolean) => {
    if (!currentStoreId) return
    const rows = await getOpenPosOrderSplitPayments({ storeCode: currentStoreId, orderId })
    if (rows.length === 0 || isStale()) return
    const sessionId = rows[rows.length - 1].session_id
    const sessionRows = rows.filter((r) => r.session_id === sessionId)
    const methodLabel = (r: PosOrderSplitPaymentRow) => {
      if (Number(r.payment_card) > 0.005) return t('posPaymentCard') || 'Card'
      if (Number(r.payment_qr) > 0.005) return tr('posPaymentQrCode', 'QR Code')
      if (Number(r.payment_cash) > 0.005) return t('posPaymentCash') || 'Cash'
      return t('posPaymentOther') || 'Other'
    }
    const summary = sessionRows
      .map(
        (r) =>
          `${tr('posSplitResumeGuest', '손님')} ${r.person_index + 1} · ${methodLabel(r)} ฿${formatBahtAmountForField(Number(r.amount) || 0)}`
      )
      .join('\n')
    const state = [...sessionRows].reverse().find((r) => r.split_state)?.split_state as
      | PosSplitSessionState
      | undefined
    const canRestore = canRestoreSplitSession(state, {
      cartItemIds: cartItemsRef.current.map((i) => i.id),
      total: subtotalRef.current,
    })
    if (canRestore && state) {
      const ok = await appConfirm(
        `${tr('posSplitResumeConfirm', '이 주문에 이미 결제한 손님이 있습니다. 이어서 나머지 손님만 결제할까요?')}\n\n${summary}`
      )
      if (isStale()) return
      if (ok) {
        applySplitSessionRestore(state, sessionId, sessionRows)
        return
      }
    } else {
      await appAlert(
        `${tr(
          'posSplitResumeMismatch',
          '이 주문에 이미 결제한 손님이 있지만, 그 뒤 메뉴·금액이 바뀌어 이어서 진행할 수 없습니다.'
        )}\n\n${summary}`
      )
      if (isStale()) return
    }
    const hasExternal = sessionRows.some(
      (r) => Number(r.payment_card) > 0.005 || Number(r.payment_qr) > 0.005
    )
    const abandon = await appConfirm(
      hasExternal
        ? tr(
            'posSplitAbandonExternalConfirm',
            '처음부터 다시 결제할까요? 이미 승인된 카드·QR은 자동 취소되지 않습니다. 단말기·은행 앱에서 먼저 취소(환불)한 뒤 진행하세요.'
          )
        : tr('posSplitAbandonConfirm', '이전 일부 결제 기록을 닫고 처음부터 다시 결제할까요?')
    )
    if (isStale()) return
    if (abandon) {
      await closePosOrderSplitPaymentSession({
        storeCode: currentStoreId,
        sessionId,
        action: 'abandon',
        orderId,
      })
      return
    }
    setShowPaymentModal(false)
  }

  /** 카드·QR 승인 중이거나 이미 결제한 손님이 있으면 닫기 전에 확인 */
  const requestClosePaymentModal = async (): Promise<boolean> => {
    if (splitStepBusyRef.current) {
      await appAlert(
        tr(
          'posSplitStepBusyClose',
          '손님 결제(카드 단말기·QR)를 처리 중입니다. 완료되거나 QR을 취소한 뒤 닫아 주세요.'
        )
      )
      return false
    }
    if (splitImmediateSettleEnabled && splitStepsRef.current.length > 0) {
      const hasOrder = normalizeExistingPosOrderId(checkoutExistingPosOrderIdRef.current) != null
      const ok = await appConfirm(
        hasOrder
          ? tr(
              'posSplitCloseWithSettledConfirm',
              '이미 결제한 손님이 있습니다. 닫아도 기록은 남고, 이 주문을 다시 열면 이어서 결제할 수 있습니다. 닫을까요?'
            )
          : tr(
              'posSplitCloseWithSettledNewOrderConfirm',
              '이미 결제한 손님이 있습니다. 저장 전 주문이라 닫으면 이어서 진행할 수 없습니다. 그래도 닫을까요?'
            )
      )
      if (!ok) return false
    }
    return true
  }

  useEffect(() => {
    if (!showPaymentModal || !splitImmediateSettleEnabled || !currentStoreId) return
    const orderId = normalizeExistingPosOrderId(checkoutExistingPosOrderIdRef.current)
    if (orderId == null || splitRestoreCheckedForOrderRef.current === orderId) return
    let stale = false
    // 기존 주문 품목이 카트에 채워진 뒤 비교
    const timer = window.setTimeout(() => {
      splitRestoreCheckedForOrderRef.current = orderId
      void restoreOpenSplitSession(orderId, () => stale)
    }, 350)
    return () => {
      stale = true
      window.clearTimeout(timer)
    }
  }, [showPaymentModal, splitImmediateSettleEnabled, currentStoreId])

  useEffect(() => {
    if (!showSplit) return
    const n = Math.max(1, Number(splitCount) || 1)
    setSplitMemberIdByPerson((prev) => padSplitPersonIds(prev, n))
    setSplitCollabJoinByPerson((prev) => padSplitPersonFlags(prev, n, true))
  }, [showSplit, splitCount])

  /**
   * 더치페이 켜짐·인원 변경 시 결제 입력을 비움.
   * (모달 오픈 직후 전액이 현금 등에 채워진 뒤, CollapsibleTrigger asChild로 onClick이 누락되면 전액이 남는 문제 방지)
   */
  useEffect(() => {
    if (!showPaymentModal || !showSplit) return
    if (splitLockedRef.current) return
    resetPaymentInputs()
    setSplitPaidSteps(0)
    setMenuSplitPaidByPerson([])
    setMenuSplitPendingQty({})
    setAmountSplitPaidByPerson([])
    setAmountSplitTargetPerson(0)
    splitPaymentsByPersonRef.current = []
    splitDraftAssignedRef.current = null
    menuSplitAutoAppliedKeyRef.current = ''
  }, [showPaymentModal, showSplit, splitCount])

  /** 더치페이 모드 전환·메뉴 기준 동기화 */
  useEffect(() => {
    if (!showPaymentModal || !showSplit) {
      splitModePrevRef.current = splitMode
      return
    }
    const prevMode = splitModePrevRef.current
    splitModePrevRef.current = splitMode
    if (splitLockedRef.current) return
    if (prevMode !== 'amount' && splitMode === 'amount') {
      setAmountSplitPaidByPerson([])
      setAmountSplitTargetPerson(0)
      setSplitPaidSteps(0)
      resetPaymentInputs()
      splitPaymentsByPersonRef.current = []
      splitDraftAssignedRef.current = null
    }
    if (splitMode !== 'menu') return
    const enteredMenu = prevMode !== 'menu'
    if (enteredMenu) {
      setMenuSplitAssigned({})
      setMenuSplitPendingQty({})
      setMenuSplitPaidByPerson([])
      setMenuSplitTargetPerson(0)
      setSplitPaidSteps(0)
      resetPaymentInputs()
      splitPaymentsByPersonRef.current = []
      splitDraftAssignedRef.current = null
      menuSplitAutoAppliedKeyRef.current = ''
      return
    }
    const count = Math.max(1, Number(splitCount) || 1)
    setMenuSplitAssigned((prev) => {
      const next: Record<string, number[]> = {}
      for (const item of cartItems) {
        const oldRow = Array.isArray(prev[item.id]) ? prev[item.id] : []
        const row = Array.from({ length: count }, (_, i) => Math.max(0, Number(oldRow[i] || 0)))
        const qtyTotal = Math.max(0, Number(item.quantity) || 0)
        const sum = row.reduce((s, v) => s + Math.max(0, Number(v || 0)), 0)
        if (sum > qtyTotal + 0.009) {
          let excess = round2(sum - qtyTotal)
          for (let i = count - 1; i >= 0 && excess > 0.009; i -= 1) {
            const take = Math.min(row[i], excess)
            row[i] = round2(Math.max(0, row[i] - take))
            excess = round2(excess - take)
          }
        }
        next[item.id] = row
      }
      return next
    })
  }, [showPaymentModal, showSplit, splitMode, splitCount, cartItems])

  useEffect(() => {
    if (activePaymentTab !== 'other') {
      setShowOtherPayments(false)
    }
  }, [activePaymentTab])

  // 협업·수동 할인 등으로 합계가 바뀌면 일반 결제(더치 아님)는 입력 금액을 새 합계로 덮어씀
  useEffect(() => {
    if (!showPaymentModal || collectableDue <= 0 || showSplit || splitPaidSteps > 0) return
    if (isActivelyEditingPaymentAmount()) return
    const newTotal = round2(collectableDue)
    resetPaymentInputs()
    if (activePaymentTab === 'cash') {
      setPayCash(formatBahtAmountForField(newTotal))
      return
    }
    if (activePaymentTab === 'card') {
      setPayCard(formatBahtAmountForField(newTotal))
      return
    }
    if (activePaymentTab === 'qr') {
      setPayPromptPay(formatBahtAmountForField(newTotal))
      return
    }
    if (activePaymentTab === 'delivery_app') {
      setPayDeliveryApp(formatBahtAmountForField(newTotal))
      return
    }
    if (useAdminPaymentLines) {
      const firstLineId = adminPaymentLinesRef.current[0]?.id
      if (firstLineId) {
        setPayAdminLineAmounts({
          ...Object.fromEntries(adminPaymentLinesRef.current.map((line) => [line.id, '0'])),
          [firstLineId]: formatBahtAmountForField(newTotal),
        })
        return
      }
    }
    setPayOther(formatBahtAmountForField(newTotal))
  }, [
    showPaymentModal,
    total,
    collectableDue,
    discount,
    discountType,
    pointUsedNum,
    collabDiscountAmt,
    appliedCollabId,
    showSplit,
    splitPaidSteps,
    pricingAdjustments,
    activePaymentTab,
    useAdminPaymentLines,
    discountPaymentSyncTick,
    isActivelyEditingPaymentAmount,
  ])

  /** 더치 패널 없이 할인만 바뀐 경우: 일부 결제 단계·누적 입력 초기화 (협업 할인 후 금액 이중 합산 방지) */
  useEffect(() => {
    if (!showPaymentModal || showSplit) return
    if (splitPaidSteps <= 0) return
    setSplitPaidSteps(0)
    splitPaymentsByPersonRef.current = []
    splitDraftAssignedRef.current = null
    setSplitCaptureTick((t) => t + 1)
  }, [
    showPaymentModal,
    showSplit,
    discount,
    collabDiscountAmt,
    appliedCollabId,
    pointUsedNum,
  ])

  /**
   * 결제 모달을 연 직후에는 수단 금액을 비워 둠(위 할인·합계 동기화 effect가 현금 전액을 넣어
   * 「수단 선택 전 결제 완료」가 활성화되던 문제 방지). 동일 틱에서 할인 effect 다음에 실행.
   */
  useEffect(() => {
    if (!showPaymentModal) return
    resetPaymentInputs()
  }, [showPaymentModal])

  const buildOrderMemo = (
    baseMemo: string,
    /** 모달 직후 동기 콜백에서는 setState 반영 전이라, 명시적으로 세금 블록을 빼야 함 */
    opts?: { includeTaxInvoice?: boolean }
  ) => {
    const includeTax = opts?.includeTaxInvoice !== false && needTaxInvoice
    return buildCartPanelOrderMemoWithTaxInvoice({
      baseMemo,
      includeTaxInvoice: includeTax,
      taxMemberNo,
      invoiceCustomerType,
      normalized: normalizedTaxFields,
      isMemberOrder,
    })
  }

  const openPaymentModalWithAmount = async (
    amount: number,
    /** 기존 주문에서 결제 모달을 열 때 setCartItems 직후라 cartItems가 아직 비어 있음 → 스냅샷을 넘겨야 함 */
    receiptOpts?: {
      receiptLines?: Array<
        Pick<CartItem, 'id' | 'name' | 'price' | 'quantity' | 'note' | 'menuId' | 'promoId' | 'menuId1' | 'menuId2'>
      >
      receiptSubtotal?: number
      /** 미입력 시 현재 할인+포인트(상태) */
      receiptDiscountTotal?: number
      /** setState 반영 전 결제 진입 시 영수증 테이블명 고정 */
      receiptTableName?: string
      /** setState 반영 전 결제 진입 시 영수증 주문번호 고정 */
      receiptOrderNo?: string
      /** 기존 주문 memo — 세금계산서·고객 메모 복원 */
      orderMemo?: string
    }
  ) => {
    if (amount <= 0) return
    captureCheckoutItemsSnapshot(
      (receiptOpts?.receiptLines as CartItem[] | undefined) ?? cartItems
    )
    if (receiptOpts?.orderMemo != null) {
      const seed = cartPanelTaxInvoiceUiSeedFromOrderMemo(receiptOpts.orderMemo)
      if (seed) {
        setNeedTaxInvoice(seed.needTaxInvoice)
        setShowTaxInvoiceDetails(seed.showTaxInvoiceDetails)
        setInvoiceCustomerType(seed.invoiceCustomerType)
        setTaxMemberNo(seed.taxMemberNo)
        setTaxName(seed.taxName)
        setTaxId(seed.taxId)
        setTaxBranchNo(seed.taxBranchNo)
        setTaxPhone(seed.taxPhone)
        setTaxEmail(seed.taxEmail)
        setTaxAddress(seed.taxAddress)
        setTaxSearchField('memberNo')
        setTaxSearchKeyword('')
        setTaxSearchMessage('')
      } else {
        resetTaxInvoiceUiState()
      }
    } else {
      resetTaxInvoiceUiState()
    }
    if (onBeforeOpenPayment) {
      const deliveryLabelForPrint = [deliveryAppLabel, deliveryOrderNoProp?.trim() ? `#${deliveryOrderNoProp.trim()}` : '']
        .filter(Boolean)
        .join(' ')
      const dineInTableName = resolveDineInTableNameForStorage(
        selectedTable,
        receiptOpts?.receiptTableName || paymentTableNameOverride || '',
        dineInMultiFloorLayout
      )
      const orderTypeLabel =
        orderType === 'dine-in'
          ? t('posOrderTypeDineIn') || '매장'
          : orderType === 'delivery'
            ? t('posOrderTypeDelivery') || '배달'
            : t('posOrderTypeTakeout') || '포장'
      const orderNo =
        orderType === 'dine-in'
          ? String(
              receiptOpts?.receiptOrderNo ||
              selectedTable?.order?.orderNo ||
              ''
            ).trim()
          : ''
      let tableNameForPrint: string | undefined
      if (orderType === 'dine-in') {
        tableNameForPrint = dineInTableName || undefined
      } else if (orderType === 'delivery') {
        tableNameForPrint = deliveryLabelForPrint || undefined
      } else {
        tableNameForPrint = (takeoutLabelProp?.trim() || takeoutSlot || '').trim() || undefined
      }
      const memoStr = buildOrderMemo(customerMemo, { includeTaxInvoice: false })
      const linesForReceipt = receiptOpts?.receiptLines ?? cartItems
      const receiptSubtotal =
        receiptOpts?.receiptSubtotal ??
        linesForReceipt.reduce(
          (sum, i) => sum + Number(i.price ?? 0) * Math.max(1, Number(i.quantity ?? 1) || 1),
          0
        )
      const discountTotal =
        receiptOpts?.receiptDiscountTotal !== undefined
          ? receiptOpts.receiptDiscountTotal
          : discount + pointUsedNum
      const receiptLinesMatchCart =
        linesForReceipt.length === cartItems.length &&
        linesForReceipt.every((l, i) => String(l.id ?? '') === String(cartItems[i]?.id ?? ''))
      const lineDiscountAlloc =
        discountTotal > 0.0001
          ? receiptLinesMatchCart && Math.abs(discountTotal - discount) < 0.02
            ? lineDiscountSnapshot
            : (() => {
                const receiptCouponLines = linesForReceipt.map((i) => {
                  const menuId = String(i.menuId ?? '').trim() || undefined
                  const menu = menuId ? menuByIdForCollab.get(menuId) : undefined
                  const qty = Math.max(1, Number(i.quantity ?? 1) || 1)
                  return {
                    menuId,
                    menuCode: String(menu?.code ?? '').trim() || undefined,
                    categoryCode:
                      String(menu?.category ?? menu?.categoryMain ?? '').trim() || undefined,
                    quantity: qty,
                    lineSubtotal: Math.max(0, Number(i.price ?? 0) * qty),
                  }
                })
                const receiptCouponAlloc = buildCouponDiscountLineAllocations(
                  receiptCouponLines,
                  appliedCoupons
                )
                const receiptCouponSum = receiptCouponAlloc.reduce((sum, v) => sum + v, 0)
                const otherAmt = Math.max(
                  0,
                  discountTotal -
                    (appliedCollab ? collabDiscountAmt : 0) -
                    serviceDiscountAmt -
                    cancelledLineAmt
                )
                const manualPart = Math.max(0, otherAmt - tierDiscountAmt - receiptCouponSum)
                return buildCartPanelLineDiscountAllocations({
                  lines: linesForReceipt.map((i) => ({
                    id: String(i.id ?? ''),
                    name: String(i.name ?? ''),
                    price: Number(i.price ?? 0),
                    qty: Math.max(1, Number(i.quantity ?? 1) || 1),
                    ...(i.promoId ? { promoId: String(i.promoId) } : {}),
                    ...(i.menuId ? { menuId: String(i.menuId) } : {}),
                    ...(i.menuId1 != null
                      ? {
                          menuId1: i.menuId1,
                          menuId2: i.menuId2,
                        }
                      : {}),
                  })),
                  menuById: menuByIdForCollab,
                  lineModeById: lineDiscountModeByItemId,
                  hasSelectedDiscountScope,
                  collabDetail: appliedCollab?.collabDetail ?? null,
                  collabDiscountAmt: appliedCollab ? collabDiscountAmt : 0,
                  serviceDiscountAmt,
                  cancelledLineAmt,
                  tierDiscountAmt,
                  manualDiscountAmt: manualPart,
                  couponLineAlloc: receiptCouponAlloc,
                  ...(manualLineAlloc &&
                  manualLineAlloc.length === linesForReceipt.length &&
                  receiptLinesMatchCart
                    ? { manualLineAlloc }
                    : {}),
                })
              })()
          : []
      const receiptItems = linesForReceipt.map((i, idx) => ({
        id: String(i.id ?? ''),
        name: String(i.name ?? ''),
        price: Number(i.price ?? 0),
        qty: Math.max(1, Number(i.quantity ?? 1) || 1),
        ...(String(i.note ?? '').trim() ? { note: String(i.note).trim() } : {}),
        ...(lineDiscountAlloc[idx] > 0.0001 ? { lineDiscountAmt: lineDiscountAlloc[idx] } : {}),
      }))
      const pricingSnapshot = computePosPricing({
        subtotal: receiptSubtotal,
        discountAmt: discountTotal,
        cardPaymentAmount: 0,
        orderType,
        adjustments: pricingAdjustments,
      })
      await Promise.resolve(
        onBeforeOpenPayment({
          orderNo,
          storeCode: currentStoreId,
          orderType: orderTypeLabel,
          tableName: tableNameForPrint,
          memo: memoStr || undefined,
          items: receiptItems,
          subtotal: receiptSubtotal,
          discountAmt: discountTotal,
          total: pricingSnapshot.finalTotal,
          vatFeeAmt: pricingSnapshot.vatFeeAmt,
          vatFeeMode: pricingSnapshot.vatFeeMode,
          ...receiptTaxDisplayFieldsFromPricing(pricingSnapshot),
          serviceFeeAmt: pricingSnapshot.serviceFeeAmt,
          serviceFeeMode: pricingSnapshot.serviceFeeMode,
          vatRate: Number(pricingAdjustments?.vatRate ?? 0) || undefined,
          serviceRate: resolveServiceRateForOrderType(pricingAdjustments, orderType) || undefined,
          cardFeeAmt: pricingSnapshot.cardFeeAmt,
          cardFeeMode: pricingSnapshot.cardFeeMode,
          otherFeeAmt: pricingSnapshot.otherFeeAmt,
          otherFeeMode: pricingSnapshot.otherFeeMode,
          ...(orderType === 'dine-in'
            ? { guestCount: Math.max(0, Math.min(99, Math.trunc(Number(guestCount) || 0))) }
            : {}),
        })
      )
    }
    resetPaymentInputs()
    setDeliveryPaymentChannel(
      resolveDefaultDeliveryPaymentChannel(
        cartPanelDeliveryChannelContext({
          deliveryAppProp,
          deliveryOrderNoProp,
          paymentTableNameOverride: receiptOpts?.receiptTableName ?? paymentTableNameOverride,
          customerMemo,
        })
      )
    )
    setPostPaymentCashChange(null)
    setShowPaymentModal(true)
  }
  const openPaymentModal = () => {
    checkoutExistingPosOrderIdRef.current = null
    checkoutOrderCreatedAtRef.current = null
    setIsExistingOrderCheckout(false)
    setCheckoutDepositAmt(0)
    setCheckoutPrepaidQrAmt(0)
    void openPaymentModalWithAmount(total)
  }

  const submitNonDineOrder = async (withPayment: boolean): Promise<boolean> => {
    if (orderType === 'dine-in') return false
    if (!onNonDineOrderComplete) return false
    const payDel = parseBahtAmount(payDeliveryApp) || 0
    const channelCtx = cartPanelDeliveryChannelContext({
      deliveryAppProp,
      deliveryOrderNoProp,
      paymentTableNameOverride,
      customerMemo,
      deliveryPaymentChannel,
    })
    const deliveryPayPart: Pick<CartPanelPaymentPayload, 'paymentDeliveryApp' | 'deliveryPaymentChannel'> =
      payDel > 0
        ? {
            paymentDeliveryApp: payDel,
            deliveryPaymentChannel: resolveDeliveryPaymentChannelForSave({
              ...channelCtx,
              paymentDeliveryApp: payDel,
            }),
          }
        : { paymentDeliveryApp: 0, deliveryPaymentChannel: null }
    const paymentOtherSum = useAdminPaymentLines
      ? adminConfiguredWalletSum
      : (parseBahtAmount(payTrueMoney) || 0) +
        (parseBahtAmount(payWeChat) || 0) +
        (parseBahtAmount(payAlipay) || 0) +
        (parseBahtAmount(payUnionPay) || 0) +
        (parseBahtAmount(payLinePay) || 0) +
        (parseBahtAmount(payShopeePay) || 0) +
        (parseBahtAmount(payOther) || 0)
    const payOtherBreakdown = buildPaymentOtherBreakdownSnapshot()
    const deliveryLabel = [deliveryAppLabel, deliveryOrderNoProp?.trim() ? `#${deliveryOrderNoProp.trim()}` : '']
      .filter(Boolean)
      .join(' ')
    const selectedMemberNo =
      memberMap[checkoutMemberId]?.memberNo || memberMap[selectedMemberId]?.memberNo || ''
    if (withPayment) finalizeSplitPaymentsForReceipt()
    if (withPayment && showSplit) {
      resetPaymentInputs()
      splitDraftAssignedRef.current = null
    }
    const splitReceipts = withPayment ? buildSplitReceiptPayloads() : undefined
    const paymentBaseRaw = withPayment
      ? showSplit
        ? buildOrderPaymentFromSplit()
        : buildPaymentSnapshot()
      : null
    const manualEdc = withPayment ? manualEdcPendingRef.current : null
    const paymentBase =
      paymentBaseRaw && manualEdc
        ? {
            ...paymentBaseRaw,
            manualEdcConfirm: true as const,
            manualEdcApprovalCode: manualEdc.approvalCode,
            ...(manualEdc.traceNo ? { manualEdcTraceNo: manualEdc.traceNo } : {}),
          }
        : paymentBaseRaw
    const result = await onNonDineOrderComplete({
      orderType,
      orderLabel: orderType === 'delivery'
        ? (deliveryLabel || t('posOrderTypeDelivery') || '배달')
        : (takeoutLabelProp?.trim() || (t('posOrderTypeTakeout') || '포장')),
      items: resolveCheckoutItemsForSubmit().map((item, idx) => mapCartItemToOrderPayload(item, undefined, idx)),
      memo: buildOrderMemo(customerMemo),
      discountAmt: discount,
      discountReason: paymentDiscountReason,
      ...tierOrderFields,
      ...collabOrderFields,
      serviceAmt: serviceDiscountAmt,
      serviceReason: paymentServiceReason || undefined,
      memberId: checkoutMemberId ? Number(checkoutMemberId) : undefined,
      memberNo: selectedMemberNo || undefined,
      couponCode: couponPayloadFields.couponCode,
      couponDiscountAmt: couponPayloadFields.couponDiscountAmt,
      appliedCoupons: couponPayloadFields.appliedCoupons,
      pointUsed: pointUsedNum || undefined,
      payment: withPayment
        ? buildPaymentPayloadForOrderSubmit({
            base: paymentBase!,
            paymentOther: paymentBase!.paymentOther || paymentOtherSum,
            ...(payOtherBreakdown ? { paymentOtherBreakdown: payOtherBreakdown } : {}),
            deliveryPayPart,
          })
        : {
            paymentCash: 0,
            paymentCard: 0,
            paymentQr: 0,
            paymentOther: 0,
            paymentDeliveryApp: 0,
            deliveryPaymentChannel: null,
          },
      ...(splitReceipts && splitReceipts.length > 0 ? { splitReceipts } : {}),
    })
    return result !== false
  }

  const handlePaymentComplete = async () => {
    if (paymentSubmitInFlight || posBackendActionInFlight) return
    setPaymentSubmitInFlight(true)
    try {
    const dineInTableName = resolveDineInTableNameForStorage(
      selectedTable,
      paymentTableNameOverride || '',
      dineInMultiFloorLayout
    )
    const lastGuestSettled = showSplit ? await settleLastSplitGuestBeforeComplete() : { ok: true }
    if (!lastGuestSettled.ok) return
    finalizeSplitPaymentsForReceipt()
    if (lastGuestSettled.step && lastGuestSettled.next) {
      persistSplitStep(lastGuestSettled.step, lastGuestSettled.next, false)
    }
    if (showSplit) {
      resetPaymentInputs()
      splitDraftAssignedRef.current = null
    }
    const resolvedPaymentRaw = showSplit ? buildOrderPaymentFromSplit() : buildPaymentSnapshot()
    const manualEdc = manualEdcPendingRef.current
    const resolvedPayment: CartPanelPaymentPayload = manualEdc
      ? {
          ...resolvedPaymentRaw,
          manualEdcConfirm: true,
          manualEdcApprovalCode: manualEdc.approvalCode,
          ...(manualEdc.traceNo ? { manualEdcTraceNo: manualEdc.traceNo } : {}),
        }
      : resolvedPaymentRaw
    if ((resolvedPayment.paymentCrypto || 0) > 0.005 && !resolvedPayment.paymentCryptoMeta) {
      await appAlert(t('posCryptoNeedConfirm') || '암호화폐는 입금 확인 후에만 결제 완료할 수 있습니다.')
      return
    }
    const finalPaySum = round2(sumCartPanelPaymentSnapshot(resolvedPayment))
    if (collectableDue > 0.005 && !paymentTotalsReconcile(finalPaySum, collectableDue)) {
      scrollToPaymentMethods()
      return
    }

    /** 전날(이전 영업일) 오픈 빌을 오늘 결제 — 회계 overnight 방지 확인 */
    if (finalPaySum > 0.005) {
      const rawCreated =
        checkoutOrderCreatedAtRef.current ||
        (selectedTable?.order?.createdAt
          ? selectedTable.order.createdAt instanceof Date
            ? selectedTable.order.createdAt.toISOString()
            : String(selectedTable.order.createdAt)
          : '')
      const createdIso = String(rawCreated || '').trim()
      if (createdIso) {
        const createdBiz = getPosBusinessDateStr(new Date(createdIso))
        const payBiz = getPosBusinessDateStr()
        if (isOvernightBusinessPayment(createdBiz, payBiz)) {
          const ok = await appConfirm(
            i18nTr(t, 'posOvernightPaymentConfirm', {
              openDay: createdBiz,
              payDay: payBiz,
            })
          )
          if (!ok) return
        }
      }
    }

    const payDel = resolvedPayment.paymentDeliveryApp ?? 0
    const deliveryPayPart: Pick<CartPanelPaymentPayload, 'paymentDeliveryApp' | 'deliveryPaymentChannel'> =
      payDel > 0
        ? { paymentDeliveryApp: payDel, deliveryPaymentChannel: resolvedPayment.deliveryPaymentChannel ?? null }
        : { paymentDeliveryApp: 0, deliveryPaymentChannel: null }
    const paymentOtherSum = resolvedPayment.paymentOther || 0
    const payOtherBreakdown = resolvedPayment.paymentOtherBreakdown
    const splitReceipts = buildSplitReceiptPayloads()
    if (needTaxInvoice && !taxInvoiceInvalid) {
      const profile = profileToTaxInvoiceSavePayload({
        profile: {
          type: invoiceCustomerType === 'company' ? 'corporate' : 'individual',
          name: normalizedTaxFields.name,
          taxId: normalizedTaxFields.taxId,
          branchCode: normalizedTaxFields.effectiveBranchNo,
          phone: normalizedTaxFields.phone,
          email: normalizedTaxFields.email,
          address: normalizedTaxFields.address,
        },
        invoiceCustomerType,
        normalized: normalizedTaxFields,
      })
      const regKey = taxRegistryLocalKey(
        taxMemberNo.trim(),
        memberMap[selectedMemberId]?.memberNo,
        normalizedTaxFields.taxId,
        normalizedTaxFields.effectiveBranchNo
      )
      setTaxMemberRegistry((prev) => ({ ...prev, [regKey]: profile }))
      if (auth?.store && auth?.role && currentStoreId) {
        void upsertPosTaxInvoiceRecipient({
          userStore: auth.store,
          userRole: auth.role,
          storeCode: currentStoreId,
          memberId: checkoutMemberId ? Number(checkoutMemberId) : selectedMemberId ? Number(selectedMemberId) : null,
          memberNo: taxMemberNo.trim() || memberMap[checkoutMemberId]?.memberNo || memberMap[selectedMemberId]?.memberNo || null,
          customerType: invoiceCustomerType === 'company' ? 'company' : 'person',
          name: normalizedTaxFields.name,
          taxId: normalizedTaxFields.taxId,
          branchNo: normalizedTaxFields.effectiveBranchNo,
          phone: normalizedTaxFields.phone,
          email: normalizedTaxFields.email,
          address: normalizedTaxFields.address,
          source: 'pos_payment',
        }).catch(() => {})
      }
    }
    const resolvedExistingCheckoutId =
      checkoutExistingPosOrderIdRef.current ?? normalizeExistingPosOrderId(pendingOrderId)

    let paymentOk = false
    if (orderType === 'dine-in' && dineInTableName && onDineInOrderComplete) {
      paymentOk =
        (await onDineInOrderComplete(
        {
          items: resolveCheckoutItemsForSubmit().map((item, idx) => mapCartItemToOrderPayload(item, undefined, idx)),
          tableName: dineInTableName,
          memo: buildOrderMemo(customerMemo),
          discountAmt: discount,
          discountReason: paymentDiscountReason,
          ...tierOrderFields,
          ...collabOrderFields,
          serviceAmt: serviceDiscountAmt,
          serviceReason: paymentServiceReason || undefined,
          payment: buildPaymentPayloadForOrderSubmit({
            base: resolvedPayment,
            paymentOther: paymentOtherSum,
            ...(payOtherBreakdown ? { paymentOtherBreakdown: payOtherBreakdown } : {}),
            deliveryPayPart,
          }),
          ...(splitReceipts && splitReceipts.length > 0 ? { splitReceipts } : {}),
          memberId: checkoutMemberId ? Number(checkoutMemberId) : undefined,
          memberNo: memberMap[checkoutMemberId]?.memberNo || memberMap[selectedMemberId]?.memberNo || undefined,
          couponCode: couponPayloadFields.couponCode,
          couponDiscountAmt: couponPayloadFields.couponDiscountAmt,
          appliedCoupons: couponPayloadFields.appliedCoupons,
          pointUsed: pointUsedNum || undefined,
          isPrepaid,
          guestCount: guestCount > 0 ? guestCount : undefined,
          ...(checkoutDepositAmt > 0.005 ? { depositAmt: checkoutDepositAmt } : {}),
          ...(checkoutDepositPhone ? { depositPhone: checkoutDepositPhone } : {}),
          ...(checkoutPrepaidQrAmt > 0.005 && resolvedExistingCheckoutId != null
            ? { prepaidQrAmt: checkoutPrepaidQrAmt }
            : {}),
        },
        resolvedExistingCheckoutId ?? undefined
      )) !== false
    } else if (
      orderType === 'delivery' &&
      resolvedExistingCheckoutId != null &&
      paymentTableNameOverride &&
      onDeliveryOrderComplete
    ) {
      paymentOk =
        (await onDeliveryOrderComplete(
        {
          items: resolveCheckoutItemsForSubmit().map((item, idx) => mapCartItemToOrderPayload(item, undefined, idx)),
          orderLabel: paymentTableNameOverride,
          memo: buildOrderMemo(customerMemo),
          discountAmt: discount,
          discountReason: paymentDiscountReason,
          ...tierOrderFields,
          ...collabOrderFields,
          serviceAmt: serviceDiscountAmt,
          serviceReason: paymentServiceReason || undefined,
          payment: buildPaymentPayloadForOrderSubmit({
            base: resolvedPayment,
            paymentOther: paymentOtherSum,
            ...(payOtherBreakdown ? { paymentOtherBreakdown: payOtherBreakdown } : {}),
            deliveryPayPart,
          }),
          ...(splitReceipts && splitReceipts.length > 0 ? { splitReceipts } : {}),
          memberId: checkoutMemberId ? Number(checkoutMemberId) : undefined,
          memberNo: memberMap[checkoutMemberId]?.memberNo || memberMap[selectedMemberId]?.memberNo || undefined,
          couponCode: couponPayloadFields.couponCode,
          couponDiscountAmt: couponPayloadFields.couponDiscountAmt,
          appliedCoupons: couponPayloadFields.appliedCoupons,
          pointUsed: pointUsedNum || undefined,
        },
        resolvedExistingCheckoutId
      )) !== false
    } else if (
      orderType === 'takeout' &&
      resolvedExistingCheckoutId != null &&
      paymentTableNameOverride &&
      onTakeoutOrderComplete
    ) {
      paymentOk =
        (await onTakeoutOrderComplete(
        {
          items: resolveCheckoutItemsForSubmit().map((item, idx) => mapCartItemToOrderPayload(item, undefined, idx)),
          orderLabel: paymentTableNameOverride,
          memo: buildOrderMemo(customerMemo),
          discountAmt: discount,
          discountReason: paymentDiscountReason,
          ...tierOrderFields,
          ...collabOrderFields,
          serviceAmt: serviceDiscountAmt,
          serviceReason: paymentServiceReason || undefined,
          payment: buildPaymentPayloadForOrderSubmit({
            base: resolvedPayment,
            paymentOther: paymentOtherSum,
            ...(payOtherBreakdown ? { paymentOtherBreakdown: payOtherBreakdown } : {}),
            deliveryPayPart,
          }),
          ...(splitReceipts && splitReceipts.length > 0 ? { splitReceipts } : {}),
          memberId: checkoutMemberId ? Number(checkoutMemberId) : undefined,
          memberNo: memberMap[checkoutMemberId]?.memberNo || memberMap[selectedMemberId]?.memberNo || undefined,
          couponCode: couponPayloadFields.couponCode,
          couponDiscountAmt: couponPayloadFields.couponDiscountAmt,
          appliedCoupons: couponPayloadFields.appliedCoupons,
          pointUsed: pointUsedNum || undefined,
          ...(checkoutDepositAmt > 0.005 ? { depositAmt: checkoutDepositAmt } : {}),
          ...(checkoutDepositPhone ? { depositPhone: checkoutDepositPhone } : {}),
        },
        resolvedExistingCheckoutId
      )) !== false
    } else if (orderType !== 'dine-in' && onNonDineOrderComplete) {
      paymentOk = await submitNonDineOrder(true)
    } else {
      paymentOk = true
    }

    if (!paymentOk) return

    if (splitImmediateSettleEnabled && splitSessionIdRef.current && splitStepsRef.current.length > 0 && currentStoreId) {
      const storeCode = currentStoreId
      const sessionId = splitSessionIdRef.current
      void Promise.allSettled(splitPersistPendingRef.current).then(() =>
        closePosOrderSplitPaymentSession({
          storeCode,
          sessionId,
          action: 'finalize',
          orderId: resolvedExistingCheckoutId ?? null,
        })
      )
    }

    const cashPayRecorded = resolvedPayment.paymentCash || 0
    const tenderChangeRounded = round2(Math.max(0, cashChangeAmountForTendered))
    const showPostCashChangeReminder = cashPayRecorded > 0.001 && tenderChangeRounded > 0.001

    onPaymentComplete?.()
    setShowManualEdcDialog(false)
    setShowPaymentModal(false)
    handleClearCart()
    if (showPostCashChangeReminder) {
      setPostPaymentCashChange(tenderChangeRounded)
    }
    } finally {
      manualEdcPendingRef.current = null
      setPaymentSubmitInFlight(false)
      setManualEdcSubmitInFlight(false)
    }
  }

  const cardAmountForManualEdc = parseBahtAmount(payCard) || 0
  const showManualEdcButton =
    linkposCardTerminalEnabled && cardAmountForManualEdc > 0.005 && !showSplit

  const openManualEdcConfirm = () => {
    if (paymentSubmitInFlight || posBackendActionInFlight || manualEdcSubmitInFlight) return
    if (!splitReadyForComplete || taxInvoiceInvalid) {
      if (!paymentSumMatch) scrollToPaymentMethods()
      return
    }
    if (cardAmountForManualEdc <= 0.005) {
      void appAlert(
        tr('posManualEdcNeedCardAmount', '카드 금액을 먼저 입력한 뒤 사용해 주세요.')
      )
      return
    }
    setShowManualEdcDialog(true)
  }

  const confirmManualEdcAndPay = async (payload: { approvalCode: string; traceNo: string }) => {
    if (paymentSubmitInFlight || posBackendActionInFlight || manualEdcSubmitInFlight) return
    setManualEdcSubmitInFlight(true)
    try {
      const store = String(currentStoreId || '').trim()
      if (store) {
        const pinOk = await requestDrawerPinAuth(store, {
          title: tr('posManualEdcPinTitle', 'EDC 수동 마감 PIN'),
          description: tr(
            'posManualEdcPinBody',
            '이미 EDC에서 승인한 결제를 POS에 반영합니다. 금전 서랍 PIN을 입력하세요.'
          ),
        })
        if (!pinOk) return
      }
      manualEdcPendingRef.current = {
        approvalCode: payload.approvalCode,
        ...(payload.traceNo ? { traceNo: payload.traceNo } : {}),
      }
      await handlePaymentComplete()
    } finally {
      manualEdcPendingRef.current = null
      setManualEdcSubmitInFlight(false)
    }
  }

  const addItem = (item: CartPanelAddItemPayload) => {
    setCartItems((prev) => mergeCartPanelAddItem(prev, item))
  }

  const applyCouponWithParams = useCallback(
    async (params: {
      code: string
      memberId?: number
      memberIssueId?: number
      quantity?: number
      successNote?: string
    }) => {
      const code = String(params.code || '').trim()
      if (!code) {
        setCouponMessage(t('posCouponPleaseEnterCode'))
        return false
      }
      try {
        const res = await validatePosCoupons({
          subtotal,
          manualDiscountAmt: cancelledLineAmt + serviceDiscountAmt + manualDiscountAmt,
          collabDiscountAmt,
          tierDiscountAmt,
          cartLines: buildCouponCartLines(),
          applied: appliedCoupons,
          candidate: {
            code,
            quantity: params.quantity ?? couponQuantity,
            ...(params.memberIssueId ? { memberIssueId: params.memberIssueId } : {}),
          },
          memberId: params.memberId,
        })
        if (!res.valid || !res.appliedCoupons?.length) {
          setCouponMessage(
            localizeApiMessage(res.message, t, t('posCouponInvalid'), lang)
          )
          return false
        }
        if (res.resolvedMemberId && !selectedMemberId) {
          await linkMemberById(res.resolvedMemberId)
        }
        setAppliedCoupons(res.appliedCoupons)
        setCouponCode('')
        setCouponQuantityInput('1')
        setCouponMessage(
          params.successNote || i18nTr(t, 'posCouponAppliedSuccess', { code: code.toUpperCase() })
        )
        void appAlert(i18nTr(t, 'posCouponUseSuccessPopup', { code: code.toUpperCase() }))
        return true
      } catch (e) {
        console.error('validatePosCoupons:', e)
        setCouponMessage(t('posCouponValidateError'))
        return false
      }
    },
    [
      appliedCoupons,
      buildCouponCartLines,
      cancelledLineAmt,
      collabDiscountAmt,
      tierDiscountAmt,
      couponQuantity,
      manualDiscountAmt,
      serviceDiscountAmt,
      subtotal,
      selectedMemberId,
      linkMemberById,
      t,
      lang,
    ]
  )

  const applyCouponFromQrPayload = useCallback(
    async (raw: string): Promise<boolean> => {
      const normalizedRaw = normalizeCouponScanDelimiters(String(raw ?? '').trim())
      const parsed = parseLooseMemberCouponScanInput(normalizedRaw)
      if (!parsed) {
        setCouponMessage(t('posCouponInvalid'))
        return false
      }

      let memberId: number | undefined
      let successNote: string | undefined

      if (parsed.memberNo) {
        const linkedMember = await linkMemberByMemberNo(parsed.memberNo, { beep: false })
        if (!linkedMember) {
          setCouponMessage(t('posCouponQrMemberNotFound') || 'QR의 회원번호를 찾을 수 없습니다.')
          return false
        }
        memberId = linkedMember.id
        successNote = i18nTr(t, 'posCouponQrMemberLinked', { name: linkedMember.name })
      } else if (selectedMemberId) {
        memberId = Number(selectedMemberId)
      } else if (!parsed.issueId) {
        setCouponMessage(t('posCouponQrMemberNotFound') || 'QR의 회원번호를 찾을 수 없습니다.')
        return false
      }

      return applyCouponWithParams({
        code: parsed.couponCode,
        memberId,
        memberIssueId: parsed.issueId,
        successNote,
      })
    },
    [applyCouponWithParams, linkMemberByMemberNo, selectedMemberId, t]
  )

  const runCouponScanPayload = useCallback(
    async (raw: string) => {
      const ok = await applyCouponFromQrPayload(raw)
      finishCouponScanInput(ok ? 'success' : 'error')
      return ok
    },
    [applyCouponFromQrPayload, finishCouponScanInput]
  )

  const applyCouponCode = useCallback(
    async (rawOverride?: string) => {
      const pendingQrRaw = pendingMemberCouponQrRawRef.current
      if (pendingQrRaw) {
        const ok = await runCouponScanPayload(pendingQrRaw)
        if (ok) pendingMemberCouponQrRawRef.current = null
        return
      }

      const raw = normalizeCouponScanDelimiters(String(rawOverride ?? couponCode).trim())
      if (!raw) {
        setCouponMessage(t('posCouponPleaseEnterCode'))
        return
      }

      const memberOnly = parseMemberPosScanInput(raw)
      if (memberOnly) {
        const linked = await linkMemberByMemberNo(memberOnly.memberNo, { beep: false })
        if (linked) {
          setCouponCode('')
          setCouponMessage(i18nTr(t, 'posCouponQrMemberLinked', { name: linked.name }))
          finishCouponScanInput('success')
        } else {
          setCouponMessage(t('posCouponQrMemberNotFound') || 'QR의 회원번호를 찾을 수 없습니다.')
          finishCouponScanInput('error')
        }
        return
      }

      const loose = parseLooseMemberCouponScanInput(raw)
      if (isMemberCouponQrPayload(raw) || loose) {
        await runCouponScanPayload(raw)
        return
      }
      const ok = await applyCouponWithParams({
        code: raw,
        memberId: checkoutMemberId ? Number(checkoutMemberId) : undefined,
      })
      if (ok) finishCouponScanInput('success')
      else finishCouponScanInput('error')
    },
    [
      applyCouponWithParams,
      couponCode,
      finishCouponScanInput,
      linkMemberByMemberNo,
      runCouponScanPayload,
      selectedMemberId,
      t,
    ]
  )
  const applyCouponCodeRef = useRef(applyCouponCode)
  applyCouponCodeRef.current = applyCouponCode

  const sanitizeCouponCodeInput = (raw: string) =>
    normalizeCouponScanDelimiters(String(raw ?? '').replace(/[^\x20-\x7E\uFF5E\u223C\u02DC\u2053]/g, ''))

  const handleCouponCodeInput = (next: string) => {
    const sanitized = sanitizeCouponCodeInput(next)
    const parsed = parseLooseMemberCouponScanInput(sanitized)
    if (parsed) {
      pendingMemberCouponQrRawRef.current = sanitized
      setCouponCode(parsed.couponCode)
      return
    }
    pendingMemberCouponQrRawRef.current = null
    setCouponCode(sanitized)
  }

  useEffect(() => {
    if (!showPaymentModal || couponQrScannerOpen) return

    let buffer = ''
    let lastKeyAt = 0
    let idleSubmitTimer: number | null = null

    const resetBuffer = () => {
      buffer = ''
      lastKeyAt = 0
      couponUsbScanBufferRef.current = { chars: '', lastAt: 0 }
    }

    const clearIdleSubmit = () => {
      if (idleSubmitTimer != null) {
        window.clearTimeout(idleSubmitTimer)
        idleSubmitTimer = null
      }
    }

    const submitMemberCouponPayload = (raw: string, opts?: { allowIncomplete?: boolean }) => {
      const normalized = normalizeCouponScanDelimiters(raw.trim())
      if (!normalized || !isMemberCouponScanPayload(normalized)) return false
      if (!opts?.allowIncomplete && isLikelyIncompleteCouponQrScan(normalized)) return false
      clearIdleSubmit()
      resetBuffer()
      setCouponCode('')
      pendingMemberCouponQrRawRef.current = null
      couponScanAutoSubmitRef.current = normalized
      void runCouponScanPayload(normalized)
      return true
    }

    const submitPlainCouponFromField = (raw: string) => {
      const normalized = normalizeCouponScanDelimiters(raw.trim())
      if (!normalized || isMemberCouponScanPayload(normalized)) return false
      clearIdleSubmit()
      resetBuffer()
      pendingMemberCouponQrRawRef.current = null
      setCouponCode(normalized)
      void applyCouponCodeRef.current(normalized)
      return true
    }

    const scheduleIdleSubmit = (opts?: { fromCouponField?: boolean; allowIncomplete?: boolean }) => {
      clearIdleSubmit()
      idleSubmitTimer = window.setTimeout(() => {
        idleSubmitTimer = null
        const raw = normalizeCouponScanDelimiters(buffer.trim())
        if (!raw) return
        if (!opts?.allowIncomplete && isLikelyIncompleteCouponQrScan(raw)) {
          scheduleIdleSubmit({ ...opts, allowIncomplete: true })
          return
        }
        if (isMemberCouponScanPayload(raw)) {
          if (!submitMemberCouponPayload(raw) && !opts?.allowIncomplete) {
            scheduleIdleSubmit({ ...opts, allowIncomplete: true })
          }
          return
        }
        if (opts?.fromCouponField) {
          submitPlainCouponFromField(raw)
        }
      }, POS_SCAN_IDLE_SUBMIT_MS)
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return

      const target = e.target
      const couponInput =
        target instanceof HTMLInputElement && target.dataset.posCouponScan === '1'

      if (
        !couponInput &&
        (target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement ||
          (target instanceof HTMLElement && target.isContentEditable))
      ) {
        return
      }

      if (e.key === 'Enter') {
        const raw = normalizeCouponScanDelimiters(buffer.trim())
        const hadScanBuffer = buffer.length > 0
        clearIdleSubmit()
        resetBuffer()
        if (hadScanBuffer && raw && isMemberCouponScanPayload(raw)) {
          e.preventDefault()
          e.stopPropagation()
          // Enter = 스캔 종료 신호이므로 issueId 미도착이어도 제출
          submitMemberCouponPayload(raw, { allowIncomplete: true })
          return
        }
        // plain 코드·느린 타이핑: preventDefault 하지 않음
        // → 쿠폰 입력란 onKeyDown이 필드 전체 값으로 applyCouponCode 호출
        // USB plain(Enter 없음)은 scheduleIdleSubmit({ fromCouponField })가 처리
        return
      }

      if (e.key.length !== 1) return
      const now = Date.now()
      const gap = lastKeyAt > 0 ? now - lastKeyAt : 999

      if (couponInput) {
        if (lastKeyAt > 0 && gap > 120) {
          buffer = e.key
        } else {
          buffer += e.key
        }
        lastKeyAt = now
        couponUsbScanBufferRef.current = { chars: buffer, lastAt: now }

        const normalized = normalizeCouponScanDelimiters(buffer)
        const inScannerBurst = buffer.length >= 2 && gap <= 120
        if (inScannerBurst || isMemberCouponScanPayload(buffer)) {
          e.preventDefault()
          e.stopPropagation()
          const parsed = parseLooseMemberCouponScanInput(normalized)
          if (parsed) {
            pendingMemberCouponQrRawRef.current = normalized
            setCouponCode(parsed.couponCode)
          } else {
            pendingMemberCouponQrRawRef.current = null
            setCouponCode(normalized)
          }
          scheduleIdleSubmit({ fromCouponField: true })
        }

        if (!isMemberCouponScanPayload(buffer) && buffer.length > 128) resetBuffer()
        return
      }

      if (lastKeyAt > 0 && gap > 120) resetBuffer()

      lastKeyAt = now
      buffer += e.key
      couponUsbScanBufferRef.current = { chars: buffer, lastAt: now }

      const normalizedGlobal = normalizeCouponScanDelimiters(buffer)
      if (isMemberCouponScanPayload(normalizedGlobal)) {
        e.preventDefault()
        scheduleIdleSubmit()
      }

      if (!isMemberCouponScanPayload(buffer) && buffer.length > 128) resetBuffer()
    }

    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      clearIdleSubmit()
      resetBuffer()
    }
  }, [couponQrScannerOpen, runCouponScanPayload, showPaymentModal])

  /** USB 스캐너(키보드 웨지): 회원·쿠폰 입력칸이 화면별로 분리되어 있으므로 해당 화면 진입 시 포커스 */
  useEffect(() => {
    if (showPaymentModal || couponQrScannerOpen) return
    const id = window.setTimeout(() => {
      if (blockScanAutofocusNow()) return
      memberScanInputRef.current?.focus()
    }, 80)
    return () => window.clearTimeout(id)
  }, [blockScanAutofocusNow, couponQrScannerOpen, showPaymentModal])

  useEffect(() => {
    if (!showPaymentModal || couponQrScannerOpen) return
    const id = window.setTimeout(() => {
      // 하드 락: 금액 입력 세션 중이면 회원/쿠폰 스캔칸으로 focus 호출 자체 금지
      if (blockScanAutofocusNow()) return
      if (!selectedMemberId) {
        paymentMemberScanInputRef.current?.focus()
      } else {
        couponScanInputRef.current?.focus()
      }
    }, 120)
    return () => window.clearTimeout(id)
  }, [blockScanAutofocusNow, couponQrScannerOpen, selectedMemberId, showPaymentModal])

  useEffect(() => {
    if (showPaymentModal || couponQrScannerOpen) return

    let buffer = ''
    let lastKeyAt = 0

    const resetBuffer = () => {
      buffer = ''
      lastKeyAt = 0
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const target = e.target
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return
      }

      if (e.key === 'Enter') {
        const raw = buffer.trim()
        resetBuffer()
        if (raw && isMemberPosScanPayload(raw) && !isMemberCouponScanPayload(raw)) {
          e.preventDefault()
          void handleMemberSearch(raw, { fromScan: true })
        }
        return
      }

      if (e.key.length !== 1) return
      const now = Date.now()
      if (lastKeyAt > 0 && now - lastKeyAt > 120) resetBuffer()
      lastKeyAt = now
      buffer += e.key
      const raw = buffer.trim()
      if (isMemberPosScanPayload(raw) && !isMemberCouponScanPayload(raw)) {
        resetBuffer()
        e.preventDefault()
        void handleMemberSearch(raw, { fromScan: true })
        return
      }
      if (!isMemberPosScanPayload(buffer) && buffer.length > 48) resetBuffer()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      resetBuffer()
    }
  }, [couponQrScannerOpen, handleMemberSearch, showPaymentModal])

  useEffect(() => {
    if (showPaymentModal || couponQrScannerOpen) return
    const raw = normalizeCouponScanDelimiters(memberKeyword.trim())
    if (!raw || memberScanAutoSubmitRef.current === raw) return
    const couponMember = isMemberCouponScanPayload(raw)
      ? parseLooseMemberCouponScanInput(raw)?.memberNo
      : null
    const memberParsed = parseMemberPosScanInput(raw)
    if (!couponMember && !memberParsed) return
    memberScanAutoSubmitRef.current = raw
    void handleMemberSearch(raw, { fromScan: true })
  }, [couponQrScannerOpen, handleMemberSearch, memberKeyword, showPaymentModal])

  useEffect(() => {
    if (!showPaymentModal || couponQrScannerOpen) return
    const raw = normalizeCouponScanDelimiters(memberKeyword.trim())
    if (!raw || !isMemberCouponScanPayload(raw)) return
    if (isLikelyIncompleteCouponQrScan(raw)) return

    const timer = window.setTimeout(() => {
      const latest = normalizeCouponScanDelimiters(memberKeyword.trim())
      if (!latest || !isMemberCouponScanPayload(latest)) return
      if (isLikelyIncompleteCouponQrScan(latest)) return
      if (memberFieldCouponAutoRef.current === latest) return
      memberFieldCouponAutoRef.current = latest
      setMemberKeyword('')
      void runCouponScanPayload(latest)
    }, POS_SCAN_IDLE_SUBMIT_MS)

    return () => window.clearTimeout(timer)
  }, [couponQrScannerOpen, memberKeyword, runCouponScanPayload, showPaymentModal])

  useEffect(() => {
    const bumpActivity = () => {
      lastPosActivityRef.current = Date.now()
    }
    window.addEventListener('pointerdown', bumpActivity, true)
    window.addEventListener('keydown', bumpActivity, true)
    return () => {
      window.removeEventListener('pointerdown', bumpActivity, true)
      window.removeEventListener('keydown', bumpActivity, true)
    }
  }, [])

  useEffect(() => {
    const tick = window.setInterval(() => {
      if (couponQrScannerOpen) return
      if (guestDirectOpen || editingNoteItemId || blockScanAutofocusNow()) return
      if (Date.now() - lastPosActivityRef.current < POS_SCAN_IDLE_REFOCUS_MS) return
      const active = document.activeElement
      if (active === memberScanInputRef.current || active === couponScanInputRef.current) return
      if (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLSelectElement ||
        (active instanceof HTMLElement && active.isContentEditable)
      ) {
        return
      }
      if (showPaymentModal) couponScanInputRef.current?.focus()
      else memberScanInputRef.current?.focus()
      lastPosActivityRef.current = Date.now()
    }, 4000)
    return () => window.clearInterval(tick)
  }, [blockScanAutofocusNow, couponQrScannerOpen, editingNoteItemId, guestDirectOpen, showPaymentModal])

  const cashTenderedFocusBind = useMemo(() => bindPaymentAmountInputFocus(), [bindPaymentAmountInputFocus])

  const removeAppliedCoupon = (index: number) => {
    setAppliedCoupons((prev) => prev.filter((_, i) => i !== index))
    setCouponMessage('')
  }

  useEffect(() => {
    if (!appliedCoupons.length) return
    let cancelled = false
    void validatePosCoupons({
      subtotal,
      manualDiscountAmt: cancelledLineAmt + serviceDiscountAmt + manualDiscountAmt,
      collabDiscountAmt,
      tierDiscountAmt,
      cartLines: buildCouponCartLines(),
      applied: appliedCoupons,
      memberId: checkoutMemberId ? Number(checkoutMemberId) : undefined,
    }).then((res) => {
      if (cancelled || !res.appliedCoupons) return
      setAppliedCoupons(res.appliedCoupons)
    })
    return () => {
      cancelled = true
    }
  }, [
    subtotal,
    cancelledLineAmt,
    serviceDiscountAmt,
    manualDiscountAmt,
    collabDiscountAmt,
    tierDiscountAmt,
    buildCouponCartLines,
    cartItems.length,
    selectedMemberId,
  ])

  const openDineInPaymentFromOrder = (payload: {
    tableName: string
    orderNo?: string
    existingOrderId?: number | null
    /** 오픈(접수) 시각 ISO — overnight 결제 경고 */
    createdAt?: string | null
    items: {
      id: string
      name: string
      price: number
      quantity: number
      note?: string
      menuId?: string
      menuId1?: string
      promoId?: string
      promoCode?: string
      promoItems?: CartItem['promoItems']
    }[]
    orderDiscount?: PosExistingOrderCheckoutDiscount
    orderMember?: PosExistingOrderCheckoutMember
    orderMemo?: string
    depositAmt?: number
    prepaidQrAmt?: number
  }) => {
    const existingId = normalizeExistingPosOrderId(payload.existingOrderId)
    checkoutExistingPosOrderIdRef.current = existingId
    checkoutOrderCreatedAtRef.current = String(payload.createdAt ?? '').trim() || null
    setIsExistingOrderCheckout(existingId != null)
    setCheckoutDepositAmt(Math.max(0, Number(payload.depositAmt) || 0))
    setCheckoutPrepaidQrAmt(existingId != null ? Math.max(0, Number(payload.prepaidQrAmt) || 0) : 0)
    const normalized = payload.items.map((i, idx) => {
      const menuId =
        String(i.menuId ?? i.menuId1 ?? '').trim() ||
        resolveCartLineMenuIdFromCatalog(i, menuByIdForCollab)
      const promoId = String(i.promoId ?? '').trim()
      const promoCode = String(i.promoCode ?? '').trim()
      return {
        id: `cart-existing-${idx}-${i.id}`,
        name: i.name,
        price: i.price,
        quantity: i.quantity,
        ...(menuId ? { menuId } : {}),
        ...(i.note?.trim() ? { note: i.note.trim() } : {}),
        ...(promoId
          ? {
              promoId,
              ...(promoCode ? { promoCode } : {}),
              ...(Array.isArray(i.promoItems) && i.promoItems.length > 0 ? { promoItems: i.promoItems } : {}),
            }
          : {}),
      }
    })
    resetCheckoutDiscountUiState({
      setDiscountType,
      setDiscountValueInput,
      setDiscountReason,
      setAppliedCollabId,
      setCouponCode,
      setAppliedCoupons,
      setCouponQuantityInput,
      setCouponMessage,
      setPointUsed,
    })
    const receiptDiscountTotal = seedCheckoutDiscountFromExistingOrder(
      payload.orderDiscount,
      normalized,
      pricingAdjustments,
      { setDiscountType, setDiscountValueInput, setDiscountReason }
    )
    seedCheckoutMemberFromExistingOrder(payload.orderMember, {
      setSelectedMemberId,
      setMemberMap,
      setMemberOptions,
      setPointUsed,
    })
    if (payload.orderMemo != null) {
      setCustomerMemo(parsePosOrderMemo(payload.orderMemo).plainMemo)
    }
    setPaymentTableNameOverride(payload.tableName)
    setCartItems(normalized)
    captureCheckoutItemsSnapshot(normalized)
    const amount = normalized.reduce((sum, i) => sum + i.price * i.quantity, 0)
    void openPaymentModalWithAmount(amount, {
      receiptLines: normalized,
      receiptSubtotal: amount,
      receiptDiscountTotal,
      receiptTableName: payload.tableName,
      receiptOrderNo: payload.orderNo,
      orderMemo: payload.orderMemo,
    })
  }

  const openTakeoutPaymentFromOrder = (payload: {
    orderLabel: string
    items: {
      id: string
      name: string
      price: number
      quantity: number
      note?: string
      menuId?: string
      menuId1?: string
      promoId?: string
      promoCode?: string
      promoItems?: CartItem['promoItems']
    }[]
    existingOrderId?: number | null
    createdAt?: string | null
    orderDiscount?: PosExistingOrderCheckoutDiscount
    orderMember?: PosExistingOrderCheckoutMember
    orderMemo?: string
    depositAmt?: number
  }) => {
    const existingId = normalizeExistingPosOrderId(payload.existingOrderId)
    checkoutExistingPosOrderIdRef.current = existingId
    checkoutOrderCreatedAtRef.current = String(payload.createdAt ?? '').trim() || null
    setIsExistingOrderCheckout(existingId != null)
    setCheckoutDepositAmt(Math.max(0, Number(payload.depositAmt) || 0))
    setCheckoutPrepaidQrAmt(0)
    const normalized = payload.items.map((i, idx) => {
      const menuId =
        String(i.menuId ?? i.menuId1 ?? '').trim() ||
        resolveCartLineMenuIdFromCatalog(i, menuByIdForCollab)
      const promoId = String(i.promoId ?? '').trim()
      const promoCode = String(i.promoCode ?? '').trim()
      return {
        id: `cart-existing-${idx}-${i.id}`,
        name: i.name,
        price: i.price,
        quantity: i.quantity,
        ...(menuId ? { menuId } : {}),
        ...(i.note?.trim() ? { note: i.note.trim() } : {}),
        ...(promoId
          ? {
              promoId,
              ...(promoCode ? { promoCode } : {}),
              ...(Array.isArray(i.promoItems) && i.promoItems.length > 0 ? { promoItems: i.promoItems } : {}),
            }
          : {}),
      }
    })
    resetCheckoutDiscountUiState({
      setDiscountType,
      setDiscountValueInput,
      setDiscountReason,
      setAppliedCollabId,
      setCouponCode,
      setAppliedCoupons,
      setCouponQuantityInput,
      setCouponMessage,
      setPointUsed,
    })
    const receiptDiscountTotal = seedCheckoutDiscountFromExistingOrder(
      payload.orderDiscount,
      normalized,
      pricingAdjustments,
      { setDiscountType, setDiscountValueInput, setDiscountReason }
    )
    seedCheckoutMemberFromExistingOrder(payload.orderMember, {
      setSelectedMemberId,
      setMemberMap,
      setMemberOptions,
      setPointUsed,
    })
    if (payload.orderMemo != null) {
      setCustomerMemo(parsePosOrderMemo(payload.orderMemo).plainMemo)
    }
    setPaymentTableNameOverride(payload.orderLabel)
    setCartItems(normalized)
    captureCheckoutItemsSnapshot(normalized)
    const amount = normalized.reduce((sum, i) => sum + i.price * i.quantity, 0)
    void openPaymentModalWithAmount(amount, {
      receiptLines: normalized,
      receiptSubtotal: amount,
      receiptDiscountTotal,
      orderMemo: payload.orderMemo,
    })
  }

  const openDeliveryPaymentFromOrder = async (payload: {
    orderLabel: string
    items: {
      id: string
      name: string
      price: number
      quantity: number
      note?: string
      menuId?: string
      menuId1?: string
      promoId?: string
      promoCode?: string
      promoItems?: CartItem['promoItems']
    }[]
    existingOrderId?: number | null
    createdAt?: string | null
    orderDiscount?: PosExistingOrderCheckoutDiscount
    orderMember?: PosExistingOrderCheckoutMember
    orderMemo?: string
    depositAmt?: number
  }) => {
    const existingId = normalizeExistingPosOrderId(payload.existingOrderId)
    checkoutExistingPosOrderIdRef.current = existingId
    checkoutOrderCreatedAtRef.current = String(payload.createdAt ?? '').trim() || null
    setIsExistingOrderCheckout(existingId != null)
    setCheckoutDepositAmt(Math.max(0, Number(payload.depositAmt) || 0))
    setCheckoutPrepaidQrAmt(0)
    const normalized = payload.items.map((i, idx) => {
      const menuId =
        String(i.menuId ?? i.menuId1 ?? '').trim() ||
        resolveCartLineMenuIdFromCatalog(i, menuByIdForCollab)
      const promoId = String(i.promoId ?? '').trim()
      const promoCode = String(i.promoCode ?? '').trim()
      return {
        id: `cart-existing-${idx}-${i.id}`,
        name: i.name,
        price: i.price,
        quantity: i.quantity,
        ...(menuId ? { menuId } : {}),
        ...(i.note?.trim() ? { note: i.note.trim() } : {}),
        ...(promoId
          ? {
              promoId,
              ...(promoCode ? { promoCode } : {}),
              ...(Array.isArray(i.promoItems) && i.promoItems.length > 0 ? { promoItems: i.promoItems } : {}),
            }
          : {}),
      }
    })
    resetCheckoutDiscountUiState({
      setDiscountType,
      setDiscountValueInput,
      setDiscountReason,
      setAppliedCollabId,
      setCouponCode,
      setAppliedCoupons,
      setCouponQuantityInput,
      setCouponMessage,
      setPointUsed,
    })
    const receiptDiscountTotal = seedCheckoutDiscountFromExistingOrder(
      payload.orderDiscount,
      normalized,
      pricingAdjustments,
      { setDiscountType, setDiscountValueInput, setDiscountReason }
    )
    seedCheckoutMemberFromExistingOrder(payload.orderMember, {
      setSelectedMemberId,
      setMemberMap,
      setMemberOptions,
      setPointUsed,
    })
    if (payload.orderMemo != null) {
      setCustomerMemo(parsePosOrderMemo(payload.orderMemo).plainMemo)
    }
    setPaymentTableNameOverride(payload.orderLabel)
    setCartItems(normalized)
    captureCheckoutItemsSnapshot(normalized)
    const amount = normalized.reduce((sum, i) => sum + i.price * i.quantity, 0)
    void openPaymentModalWithAmount(amount, {
      receiptLines: normalized,
      receiptSubtotal: amount,
      receiptDiscountTotal,
      orderMemo: payload.orderMemo,
    })
  }

  /** 배달 기존 주문 「ชำระที่ร้าน」: 플랫폼 정산 전제 — 결제 수단 없이 할인만 조정 후 완료 */
  const completeDeliveryPayInStoreFromModal = async () => {
    const existingId = normalizeExistingPosOrderId(checkoutExistingPosOrderIdRef.current)
    if (!onDeliveryOrderComplete || existingId == null) return
    if (total <= 0) return
    const payChannel = resolveDeliveryPaymentChannelForSave({
      ...cartPanelDeliveryChannelContext({
        deliveryAppProp,
        deliveryOrderNoProp,
        paymentTableNameOverride,
        customerMemo,
      }),
      paymentDeliveryApp: total,
    })
    const ok =
      (await onDeliveryOrderComplete(
      {
        items: resolveCheckoutItemsForSubmit().map((item, idx) => mapCartItemToOrderPayload(item, undefined, idx)),
        orderLabel: (paymentTableNameOverride ?? '').trim() || '',
        memo: buildOrderMemo(customerMemo),
        discountAmt: discount,
        discountReason: paymentDiscountReason,
        ...tierOrderFields,
        ...collabOrderFields,
        payment: {
          paymentCash: 0,
          paymentCard: 0,
          paymentQr: 0,
          paymentOther: 0,
          paymentDeliveryApp: total,
          deliveryPaymentChannel: payChannel,
        },
        memberId: checkoutMemberId ? Number(checkoutMemberId) : undefined,
        memberNo: memberMap[checkoutMemberId]?.memberNo || memberMap[selectedMemberId]?.memberNo || undefined,
        couponCode: couponPayloadFields.couponCode,
        couponDiscountAmt: couponPayloadFields.couponDiscountAmt,
        appliedCoupons: couponPayloadFields.appliedCoupons,
        pointUsed: pointUsedNum || undefined,
      },
      existingId
    )) !== false
    if (!ok) return
    onPaymentComplete?.()
    handleClearCart()
    setShowPaymentModal(false)
  }

  const clearSelectedMemberState = useCallback(() => {
    applyMemberToCurrentSplitPerson('')
    setMemberKeyword('')
    if (!showSplit) {
      setMemberOptions([])
      setMemberMap({})
    }
  }, [applyMemberToCurrentSplitPerson, showSplit])

  const handleClearCart = () => {
    resetTaxInvoiceUiState()
    checkoutItemsSnapshotRef.current = []
    setCartItems([])
    setLineDiscountModeByItemId({})
    setLineDiscountPctByItemId({})
    lastDiscountTargetIdRef.current = null
    setLastDiscountTargetId(null)
    setGuestCount(0)
    setCustomerMemo('')
    setCouponCode('')
    setAppliedCoupons([])
    setCouponQuantityInput('1')
    setPointUsed('')
    setCouponMessage('')
    setDiscountValueInput('')
    setDiscountReason('')
    setAppliedCollabId(null)
    setPaymentTableNameOverride(null)
    clearSelectedMemberState()
    setSplitMemberIdByPerson([])
    setSplitCollabJoinByPerson([])
    checkoutExistingPosOrderIdRef.current = null
    checkoutOrderCreatedAtRef.current = null
    setIsExistingOrderCheckout(false)
  }

  const closePaymentModalIfOrderPaid = (orderId: number) => {
    const id = Math.trunc(Number(orderId) || 0)
    if (!(id > 0)) return
    const openId = checkoutExistingPosOrderIdRef.current
    if (openId == null || openId !== id) return
    setShowPaymentModal(false)
    setCheckoutDepositAmt(0)
    setCheckoutPrepaidQrAmt(0)
  }

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onRemotePaid = (ev: Event) => {
      const id = Math.trunc(
        Number((ev as CustomEvent<{ orderId?: number }>).detail?.orderId) || 0
      )
      if (id > 0) closePaymentModalIfOrderPaid(id)
    }
    window.addEventListener('cm-pos-remote-order-paid', onRemotePaid as EventListener)
    return () => window.removeEventListener('cm-pos-remote-order-paid', onRemotePaid as EventListener)
  }, [])

  const imperativeApiRef = useRef<CartPanelHandle | null>(null)
  imperativeApiRef.current = {
    addItem,
    clearCart: handleClearCart,
    openDineInPaymentFromOrder,
    openTakeoutPaymentFromOrder,
    openDeliveryPaymentFromOrder,
    closePaymentModalIfOrderPaid,
  }

  useImperativeHandle(
    ref,
    () => ({
      addItem: (item) => imperativeApiRef.current?.addItem(item),
      clearCart: () => imperativeApiRef.current?.clearCart(),
      openDineInPaymentFromOrder: (p) => imperativeApiRef.current?.openDineInPaymentFromOrder(p),
      openTakeoutPaymentFromOrder: (p) => imperativeApiRef.current?.openTakeoutPaymentFromOrder(p),
      openDeliveryPaymentFromOrder: (p) => imperativeApiRef.current?.openDeliveryPaymentFromOrder(p),
      closePaymentModalIfOrderPaid: (id) => imperativeApiRef.current?.closePaymentModalIfOrderPaid(id),
    }),
    []
  )

  useLayoutEffect(() => {
    if (!onImperativeBridge) return
    const api: CartPanelHandle = {
      addItem: (item) => imperativeApiRef.current?.addItem(item),
      clearCart: () => imperativeApiRef.current?.clearCart(),
      openDineInPaymentFromOrder: (p) => imperativeApiRef.current?.openDineInPaymentFromOrder(p),
      openTakeoutPaymentFromOrder: (p) => imperativeApiRef.current?.openTakeoutPaymentFromOrder(p),
      openDeliveryPaymentFromOrder: (p) => imperativeApiRef.current?.openDeliveryPaymentFromOrder(p),
      closePaymentModalIfOrderPaid: (id) => imperativeApiRef.current?.closePaymentModalIfOrderPaid(id),
    }
    ;(api as CartPanelHandle & { __debug?: Record<string, string> }).__debug = {
      instanceId: instanceIdRef.current,
      debugOwner,
      cacheKey: cartItemsCacheKey,
    }
    onImperativeBridge(api)
    return () => onImperativeBridge(null)
    // cartItemsCacheKey 제외: 변경 시 cleanup이 cartRef를 null로 만들어 담기가 실패함
  }, [onImperativeBridge, debugOwner])

  const updateItemQuantity = (itemId: string, delta: number) => {
    setCartItems(prev =>
      prev
        .map(item => {
          if (item.id === itemId) {
            const newQty = Math.max(0, item.quantity + delta)
            return newQty === 0 ? null : { ...item, quantity: newQty }
          }
          return item
        })
        .filter((item): item is CartItem => item != null)
    )
  }

  useEffect(() => {
    if (orderType !== 'dine-in') {
      prevSelectedTableIdRef.current = selectedTable?.id ?? null
      return
    }

    const nextTableId = selectedTable?.id ?? null
    const prevTableId = prevSelectedTableIdRef.current
    const activeOrder = selectedTable?.order

    // 테이블 미선택(서빙 패널 등): ref만 맞추고 손님 수는 건드리지 않음(다음 테이블 선택 시 다시 계산)
    if (!nextTableId) {
      prevSelectedTableIdRef.current = null
      return
    }

    // 다른 테이블로 바꿀 때만 장바구니·쿠폰 등 초기화
    if (prevTableId && nextTableId && prevTableId !== nextTableId) {
      handleClearCart()
    }

    if (activeOrder?.id) {
      // 진행 중 주문이 있는 테이블(추가 주문): DB 손님 수를 기본값으로 — 테이블 id 전환이 없어도 매번 맞춤
      // (prevRef가 이미 같은 id면 예전 로직은 손님 수를 안 넣었음)
      const raw = Math.max(0, Math.trunc(Number(activeOrder.guestCount ?? 0) || 0))
      setGuestCount(raw > 0 ? raw : 1)
    } else if (prevTableId !== nextTableId) {
      // 빈 테이블로 새 홀 주문: 테이블을 바꿨을 때만 0으로
      setGuestCount(0)
    }

    prevSelectedTableIdRef.current = nextTableId
  }, [orderType, selectedTable?.id, selectedTable?.order?.id, selectedTable?.order?.guestCount])

  useEffect(() => {
    if (posDineInDemoDefaultGuestCount == null) return
    if (orderType !== 'dine-in' || !selectedTable?.id) return
    if (selectedTable?.order?.id) return
    if (guestCount > 0) return
    setGuestCount(posDineInDemoDefaultGuestCount)
  }, [posDineInDemoDefaultGuestCount, orderType, selectedTable?.id, selectedTable?.order?.id, guestCount])

  useEffect(() => {
    onGuestCountChange?.(guestCount)
  }, [guestCount, onGuestCountChange])

  const lockPaymentModalForTour = useMemo(() => {
    if (!showTourStepOverlay) return false
    const id = currentStep?.id
    if (!id) return false
    return (
      id === 'w19_payment' ||
      id === 'w19a_dutch_toggle' ||
      id === 'w19b_partial_pay' ||
      id === 'w19c_dutch_menu_mode' ||
      id === 'w19d_dutch_menu_panel' ||
      id === 'w20_payment_tabs' ||
      id === 'w21_payment_card' ||
      id === 'w22_payment_qr' ||
      id === 'w23_payment_delivery_app' ||
      id === 'w24_payment_other' ||
      id === 'w25_tax_invoice_toggle' ||
      id === 'w26_tax_invoice_fields' ||
      id === 'w26a_tax_id' ||
      id === 'w26b_tax_branch' ||
      id === 'w26c_tax_phone' ||
      id === 'w26d_tax_address'
    )
  }, [currentStep?.id, showTourStepOverlay])

  const manualDiscountCard = (
    <div
      ref={manualDiscountCardRef}
      className={cn(
        'rounded-2xl border border-amber-500/20 bg-gradient-to-br from-amber-50/90 via-card to-card p-4 shadow-sm transition-shadow dark:from-amber-950/25 dark:via-card dark:to-card',
        manualDiscountFlash ? 'ring-2 ring-amber-400/70 shadow-[0_0_0_3px_rgba(251,191,36,0.25)]' : ''
      )}
    >
      <div className="mb-3 flex items-center gap-2 border-b border-border/60 pb-2.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-800 dark:text-amber-200">
          <Sparkles className="h-4 w-4" />
        </div>
        <p className="text-sm font-semibold">{t('posPaymentSectionManualDiscount')}</p>
      </div>
      <div className="grid gap-3">
        <PosPaymentDiscountMenuPicker
          cartItems={cartItems}
          lineDiscountModeByItemId={lineDiscountModeByItemId}
          lineDiscountPctByItemId={lineDiscountPctByItemId}
          lastDiscountTargetId={lastDiscountTargetId}
          fallbackPct={discountType === 'percent' ? discountValue : 0}
          onLineDiscountModeChange={setLineDiscountModeForItem}
          t={t}
        />
        <div className="rounded-xl border border-amber-300/60 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
          <div className="flex items-center justify-between gap-2">
            <p className="min-w-0">
              {selectedDiscountLineCount > 0
                ? `${tr('posManualDiscountScopeSelected', '할인적용 메뉴')} ${selectedDiscountLineCount}${tr('posMenuLineUnit', '건')} · ${tr('posManualDiscountScopeAmount', '대상금액')} ${formatBahtNum(selectedDiscountSubtotal)} ฿${
                    mixedLineDiscountPcts.length > 0
                      ? ` · ${mixedLineDiscountPcts.map((row) => `${row.pct}% × ${row.count}`).join(' · ')}`
                      : ''
                  }`
                : `${tr('posManualDiscountScopeAll', '할인적용 메뉴 미선택: 서비스처리 제외 전체 메뉴에 적용')}`}
            </p>
            {selectedDiscountLineCount > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 shrink-0 rounded-md px-2 text-[11px] text-amber-900 hover:bg-amber-100 dark:text-amber-100 dark:hover:bg-amber-900/50"
                onClick={clearLineDiscountSelection}
              >
                {tr('posManualDiscountScopeClear', '할인 메뉴 해제')}
              </Button>
            ) : null}
          </div>
        </div>
        <div className="rounded-xl border border-border/60 bg-background/60 px-3 py-2 text-xs text-muted-foreground">
          <p>
            {tr('posManualDiscountExpected', '직접 할인 예상')}: {formatBahtNum(manualDiscountAmt)} ฿ ·{' '}
            {tr('posTierDiscountExpected', '등급 할인 예상')}: {formatBahtNum(tierDiscountAmt)} ฿ ·{' '}
            {tr('posCollabDiscountExpected', '협업 할인 예상')}: {formatBahtNum(collabDiscountAmt)} ฿
          </p>
          <p className="mt-0.5">
            {tr('posTotalDiscountExpected', '총 할인 예상')}: {formatBahtNum(discountExpectedTotal)} ฿
          </p>
        </div>
        <div className="flex gap-2 flex-nowrap overflow-x-auto pb-1">
          {DISCOUNT_PRESETS.map((pct) => (
            <Button
              key={pct}
              type="button"
              size="default"
              variant={discountType === 'percent' && discountValue === pct ? 'default' : 'outline'}
              className="h-10 min-w-[3.75rem] shrink-0 px-3 text-sm font-semibold touch-manipulation"
              onClick={() => applyPercentToSelectedLines(pct)}
            >
              {pct}%
            </Button>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[auto_auto_minmax(5.5rem,8rem)_1fr]">
          <Button
            type="button"
            size="default"
            variant="outline"
            className="h-12 px-3 text-sm font-semibold rounded-xl border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
            onClick={() => {
              setDiscountType('percent')
              setDiscountValueInput('')
              setLineDiscountPctByItemId({})
              bumpDiscountPaymentSync()
            }}
          >
            {tr('reset', '초기화')}
          </Button>
          <Select
            value={discountType}
            onValueChange={(v) => {
              setDiscountType(v as 'percent' | 'fixed')
              bumpDiscountPaymentSync()
            }}
          >
            <SelectTrigger className="h-12 w-[5.5rem] rounded-xl">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="percent">%</SelectItem>
              <SelectItem value="fixed">฿</SelectItem>
            </SelectContent>
          </Select>
          <Input
            type="text"
            inputMode={discountType === 'percent' ? 'numeric' : 'decimal'}
            autoComplete="off"
            placeholder={
              discountType === 'percent'
                ? (t('posDiscount') || '할인') + ' %'
                : (t('posDiscount') || '할인') + ' ฿'
            }
            value={discountValueInput}
            {...bindPaymentAmountInputFocus({ syncPaymentOnBlur: true })}
            onChange={(e) => {
              if (discountType === 'percent') {
                handlePaymentIntegerInputChange(e, (formatted) => {
                  setDiscountValueInput(formatted)
                  const rate = normalizeLineDiscountPct(formatted)
                  const focusedId = lastDiscountTargetIdRef.current
                  const focusedSelected =
                    !!focusedId &&
                    collectSelectedDiscountTargetKeys(cartItems, lineDiscountModeByItemId).includes(focusedId)
                  if (rate > 0 && focusedSelected && focusedId) {
                    setLineDiscountPctByItemId((prev) =>
                      prev[focusedId] === rate ? prev : { ...prev, [focusedId]: rate }
                    )
                  }
                }, 3)
                return
              }
              handlePaymentBahtInputChange(e, setDiscountValueInput)
            }}
            className="h-11 min-w-[5.5rem] text-right text-sm font-semibold tabular-nums rounded-xl px-2.5"
          />
          <Input
            placeholder={t('posDiscountReasonPh')}
            value={discountReason}
            onChange={(e) => setDiscountReason(e.target.value)}
            className="h-12 text-base rounded-xl sm:col-span-1"
          />
        </div>
      </div>
    </div>
  )

  return (
    <>
    <Card className="h-full flex flex-col min-w-0 overflow-hidden" data-tour="pos-tour-cart">
      <CardHeader className="border-b px-3 py-2.5">
        <div className="flex items-center gap-2">
          {orderType === 'dine-in' && typeof onBackToTableSelection === 'function' && (
            <Button
              type="button"
              variant="outline"
              size="icon"
              className={cn(
                'h-10 w-10 shrink-0 rounded-xl border-border bg-background shadow-sm',
                'hover:bg-muted'
              )}
              onClick={onBackToTableSelection}
              aria-label={t('posBackToTableSelect') || '테이블 선택'}
            >
              <ArrowLeft className="h-5 w-5 shrink-0" strokeWidth={2.25} aria-hidden />
            </Button>
          )}

          <div
            className={cn(
              'flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-xl border border-border/60 bg-muted/30 px-2.5 py-1 shadow-sm',
              'dark:bg-muted/20'
            )}
          >
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <ShoppingCart className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <CardTitle className="truncate text-sm font-semibold leading-none">
                {t('posCart')}
              </CardTitle>
              {cartItems.length > 0 && (
                <span className="inline-flex h-6 min-w-[1.25rem] shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-bold text-primary-foreground">
                  {cartItems.reduce((s, i) => s + i.quantity, 0)}
                </span>
              )}
            </div>

            {orderType === 'dine-in' && (
              <>
                <div className="h-6 w-px shrink-0 bg-border/80" aria-hidden />
                <div
                  className="flex shrink-0 items-center gap-1.5"
                  title={t('posTableLabel') || ''}
                >
                  <LayoutGrid
                    className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300"
                    strokeWidth={2.25}
                    aria-hidden
                  />
                  <span
                    className={cn(
                      'inline-flex h-8 min-w-[2rem] max-w-[3rem] items-center justify-center rounded-full border px-1.5',
                      'border-emerald-600/40 bg-gradient-to-b from-emerald-50 to-emerald-100/90 text-emerald-950',
                      'dark:border-emerald-500/35 dark:from-emerald-950/50 dark:to-emerald-900/60 dark:text-emerald-50',
                      'shadow-sm ring-1 ring-emerald-700/10 dark:ring-emerald-400/15'
                    )}
                    aria-label={
                      selectedTable?.name
                        ? translateReceiptTableDisplayName(selectedTable.name, t)
                        : t('posSelectTableNone')
                    }
                  >
                    <span className="truncate text-center text-xs font-extrabold tabular-nums leading-none">
                      {selectedTable?.name
                        ? translateReceiptTableDisplayName(selectedTable.name, t)
                        : '—'}
                    </span>
                  </span>
                </div>
              </>
            )}

            {orderType === 'delivery' && (
              <>
                <div className="h-6 w-px shrink-0 bg-border/80" aria-hidden />
                <div
                  className="flex min-w-0 shrink-0 items-center gap-1.5"
                  title={
                    [
                      deliveryAppLabel,
                      deliveryOrderNoProp?.trim() ? `#${deliveryOrderNoProp.trim()}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ') || (t('posOrderTypeDelivery') || '')
                  }
                >
                  <Bike
                    className={cn('h-4 w-4 shrink-0', deliveryBrand.bike)}
                    strokeWidth={2.25}
                    aria-hidden
                  />
                  <span
                    className={cn(
                      'inline-flex h-8 max-w-[5.5rem] min-w-[2rem] items-center justify-center rounded-full border px-1.5 sm:max-w-[7rem]',
                      deliveryBrand.chip
                    )}
                  >
                    <span className="truncate text-center text-xs font-extrabold leading-none">
                      {deliveryAppLabel || (t('posSelectDeliveryApp') || '—')}
                    </span>
                  </span>
                </div>
                {normalizeExistingPosOrderId(pendingOrderId) != null && (
                  <Badge
                    variant="secondary"
                    className="h-7 max-w-[9rem] shrink-0 truncate border border-sky-500/40 bg-sky-100/90 px-2 text-[11px] font-semibold text-sky-950 dark:bg-sky-950/50 dark:text-sky-50"
                    title={
                      (t('posTakeoutAddOrderModeBadge') || '{{label}} 추가 주문 중').replace(
                        /\{\{label\}\}/g,
                        [
                          deliveryAppLabel,
                          deliveryOrderNoProp?.trim() ? `#${deliveryOrderNoProp.trim()}` : '',
                        ]
                          .filter(Boolean)
                          .join(' ') || (t('posOrderTypeDelivery') || '배달')
                      )
                    }
                  >
                    {(t('posTakeoutAddOrderModeBadge') || '{{label}} 추가 주문 중').replace(
                      /\{\{label\}\}/g,
                      [
                        deliveryAppLabel,
                        deliveryOrderNoProp?.trim() ? `#${deliveryOrderNoProp.trim()}` : '',
                      ]
                        .filter(Boolean)
                        .join(' ') || (t('posOrderTypeDelivery') || '배달')
                    )}
                  </Badge>
                )}
              </>
            )}

            {orderType === 'takeout' && (
              <>
                <div className="h-6 w-px shrink-0 bg-border/80" aria-hidden />
                <div
                  className="flex min-w-0 shrink-0 items-center gap-1.5"
                  title={
                    takeoutLabelProp?.trim() ||
                    (t('posTakeoutSlotN') || '포장 {{n}}').replace('{{n}}', '1')
                  }
                >
                  <Package
                    className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300"
                    strokeWidth={2.25}
                    aria-hidden
                  />
                  <span
                    className={cn(
                      'inline-flex h-8 max-w-[5.5rem] min-w-[2rem] items-center justify-center rounded-full border px-1.5 sm:max-w-[7rem]',
                      'border-amber-600/40 bg-gradient-to-b from-amber-50 to-amber-100/90 text-amber-950',
                      'dark:border-amber-500/35 dark:from-amber-950/45 dark:to-amber-900/55 dark:text-amber-50',
                      'shadow-sm ring-1 ring-amber-700/10 dark:ring-amber-400/15'
                    )}
                  >
                    <span className="truncate text-center text-xs font-extrabold leading-none">
                      {takeoutLabelProp?.trim() ||
                        (t('posTakeoutSlotN') || '포장 {{n}}').replace('{{n}}', '1')}
                    </span>
                  </span>
                </div>
                {normalizeExistingPosOrderId(pendingOrderId) != null && (
                  <Badge
                    variant="secondary"
                    className="h-7 max-w-[9rem] shrink-0 truncate border border-amber-500/40 bg-amber-100/90 px-2 text-[11px] font-semibold text-amber-950 dark:bg-amber-950/50 dark:text-amber-50"
                    title={
                      (t('posTakeoutAddOrderModeBadge') || '{{label}} 추가 주문 중').replace(
                        /\{\{label\}\}/g,
                        takeoutLabelProp?.trim() || (t('posOrderTypeTakeout') || '포장')
                      )
                    }
                  >
                    {(t('posTakeoutAddOrderModeBadge') || '{{label}} 추가 주문 중').replace(
                      /\{\{label\}\}/g,
                      takeoutLabelProp?.trim() || (t('posOrderTypeTakeout') || '포장')
                    )}
                  </Badge>
                )}
              </>
            )}
          </div>

          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-10 w-10 shrink-0 rounded-xl border-border bg-background shadow-sm hover:bg-muted"
            onClick={handleClearCart}
            title={t('posClearCart') || ''}
            aria-label={t('posClearCart') || ''}
          >
            <Trash2 className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      </CardHeader>

      <CardContent className="flex-1 flex flex-col py-2 gap-1.5 min-h-0 overflow-y-auto overflow-x-hidden px-0">
        {/* Cart Items - 메뉴 리스트를 맨 위에 배치해 좁은 패널에서도 항상 보이게 */}
        <div className="min-w-0 shrink-0">
          {cartItems.length === 0 ? (
            <div className="min-h-[60px] flex items-center justify-center text-muted-foreground text-sm px-3">
              {t('posCartEmpty')}
            </div>
          ) : (
            <TooltipProvider delayDuration={0}>
              <div className="space-y-1.5 w-full max-w-full min-w-0 overflow-hidden pr-2">
                {cartItems.map(item => {
                  const storedLineMode = lineDiscountModeByItemId[item.id] ?? 'none'
                  const lineDiscountMode =
                    storedLineMode === 'service' || storedLineMode === 'cancel'
                      ? storedLineMode
                      : lineHasSelectedDiscount(item, lineDiscountModeByItemId)
                        ? 'discount'
                        : 'none'
                  const optMatch = item.name.match(/^(.+?)\s*\(([^)]+)\)\s*$/)
                  const mainName = optMatch ? optMatch[1].trim() : item.name
                  const optionPart = optMatch ? optMatch[2].trim() : null
                  const mainNameDisp = trMenuLine(mainName)
                  const optionPartDisp = optionPart ? trMenuLine(optionPart) : null
                  const isBanban = optionPart?.includes(' / ')
                  const [flavor1, flavor2] = isBanban && optionPart ? optionPart.split(/\s*\/\s*/).map((s) => s.trim()) : [null, null]
                  const flavor1Disp = flavor1 ? trMenuLine(flavor1) : null
                  const flavor2Disp = flavor2 ? trMenuLine(flavor2) : null
                  /**
                   * 세트 자식 라인의 옵션 이름.
                   * 1순위: 카트에 add될 때 미리 채워진 `p.optionName` (sell 채널/캐시 누락 영향 없음)
                   * 2순위: optionId/메뉴 옵션 lookup으로 추정
                   */
                  const resolveSubOptionName = (p: { menuId: string; optionId: string | null; optionCode?: string | null; optionName?: string | null }) => {
                    const cached = String(p.optionName ?? '').trim()
                    if (cached) return cached
                    const menu = menuByIdForCollab.get(String(p.menuId))
                    return resolvePromoSublineOptionDisplayName({
                      optionId: p.optionId,
                      optionCode: p.optionCode,
                      optionById,
                      optionByCode,
                      menuOptions: optionsByMenuIdForOrder.get(String(p.menuId)),
                      orderChannel: orderType,
                      menuCode: menu?.code,
                    })
                  }
                  const promoComposeLines =
                    Array.isArray(item.promoItems) && item.promoItems.length > 0
                      ? item.promoItems.slice(0, 4).map((p) => {
                          const menuName = menuByIdForCollab.get(String(p.menuId))?.name?.trim() || `#${String(p.menuId)}`
                          const optionName = resolveSubOptionName(p)
                          const optionLabel = optionName ? ` (${trMenuLine(optionName)})` : ''
                          return `${trMenuLine(menuName)}${optionLabel} x${Math.max(1, Number(p.quantity) || 1)}`
                        })
                      : []
                  const promoComposeAllLines =
                    Array.isArray(item.promoItems) && item.promoItems.length > 0
                      ? item.promoItems.map((p) => {
                          const menuName = menuByIdForCollab.get(String(p.menuId))?.name?.trim() || `#${String(p.menuId)}`
                          const optionName = resolveSubOptionName(p)
                          const optionLabel = optionName ? ` (${trMenuLine(optionName)})` : ''
                          return `${trMenuLine(menuName)}${optionLabel} x${Math.max(1, Number(p.quantity) || 1)}`
                        })
                      : []
                  const promoComposeMoreCount =
                    promoComposeLines.length > 0 && item.promoItems
                      ? Math.max(0, item.promoItems.length - promoComposeLines.length)
                      : 0
                  return (
                  <div
                    key={item.id}
                    className={cn(
                      'bg-secondary/50 w-full min-w-0 max-w-full rounded-sm overflow-hidden',
                      lineDiscountMode === 'discount' &&
                        'bg-amber-50/90 ring-1 ring-amber-400/70 dark:bg-amber-950/35 dark:ring-amber-500/50'
                    )}
                  >
                    <div className="grid grid-cols-[1fr_auto] gap-2 items-start py-1.5 px-2">
                      <div className="min-w-0 overflow-hidden">
                        <Tooltip
                          open={menuNameTooltipOpen === item.id}
                          onOpenChange={(open) => setMenuNameTooltipOpen(open ? item.id : null)}
                        >
                          <TooltipTrigger asChild>
                            <p
                              className="text-sm font-medium cursor-default touch-manipulation select-none line-clamp-2 min-w-0"
                              title={trMenuLine(item.name)}
                              onClick={() => setMenuNameTooltipOpen((prev) => (prev === item.id ? null : item.id))}
                            >
                              {mainNameDisp}
                            </p>
                          </TooltipTrigger>
                          <TooltipContent side="top" className="max-w-[min(20rem,85vw)] text-left whitespace-normal">
                            {trMenuLine(item.name)}
                          </TooltipContent>
                        </Tooltip>
                        {isBanban && flavor1 && flavor2 ? (
                          <p className="text-xs text-muted-foreground mt-0.5 break-words">
                            <span>① {flavor1Disp}</span>
                            <span className="mx-1">·</span>
                            <span>② {flavor2Disp}</span>
                          </p>
                        ) : optionPartDisp ? (
                          <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5 min-w-0 break-words" title={optionPartDisp}>
                            {optionPartDisp}
                          </p>
                        ) : null}
                        {promoComposeLines.length > 0 ? (
                          <div className="mt-0.5 space-y-0.5">
                            {promoComposeLines.map((line, idx) => (
                              <p
                                key={`${item.id}-promo-line-${idx}`}
                                className="text-xs text-blue-700/90 dark:text-blue-300 min-w-0 break-words"
                                title={line}
                              >
                                - {trMenuLine(line)}
                              </p>
                            ))}
                            {promoComposeMoreCount > 0 ? (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <p className="inline-block cursor-help text-[10px] text-blue-700/70 dark:text-blue-300/80">
                                    +{promoComposeMoreCount}
                                  </p>
                                </TooltipTrigger>
                                <TooltipContent side="top" className="max-w-[min(20rem,85vw)] text-left whitespace-normal">
                                  <div className="space-y-0.5">
                                    {promoComposeAllLines.map((line, idx) => (
                                      <p key={`${item.id}-promo-all-line-${idx}`} className="text-xs break-words">
                                        - {trMenuLine(line)}
                                      </p>
                                    ))}
                                  </div>
                                </TooltipContent>
                              </Tooltip>
                            ) : null}
                          </div>
                        ) : null}
                        {lineDiscountMode !== 'none' ? (
                          <div className="mt-1">
                            <Badge
                              variant="secondary"
                              className={cn(
                                'h-5 rounded-md px-1.5 text-[10px]',
                                lineDiscountMode === 'discount'
                                  ? 'border-amber-400/50 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200'
                                  : lineDiscountMode === 'service'
                                    ? 'border-emerald-400/50 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200'
                                    : 'border-rose-400/50 bg-rose-50 text-rose-800 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-200'
                              )}
                            >
                              {lineDiscountMode === 'discount'
                                ? tr('posDiscountApplied', '할인적용')
                                : lineDiscountMode === 'service'
                                  ? tr('posServiceHandled', '서비스처리')
                                  : tr('posLineCancelledShort', '취소처리')}
                            </Badge>
                          </div>
                        ) : null}
                        <p className="text-xs text-muted-foreground tabular-nums shrink-0 mt-0.5">
                          {formatBahtNum(item.price)} ฿
                        </p>
                      </div>
                      <div className="flex w-[5.5rem] shrink-0 flex-col items-end gap-0.5 self-start pt-0.5">
                        <div className="flex items-center gap-0.5">
                          <Button
                            variant="outline"
                            size="icon"
                            className="h-7 w-7 shrink-0"
                            onClick={() => updateItemQuantity(item.id, -1)}
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </Button>
                          <span className="w-6 text-center text-sm font-medium tabular-nums">{item.quantity}</span>
                          <Button
                            variant="outline"
                            size="icon"
                            className="h-7 w-7 shrink-0"
                            onClick={() => updateItemQuantity(item.id, 1)}
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                        {!(item.note ?? '').trim() && editingNoteItemId !== item.id ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-6 w-7 text-muted-foreground hover:text-foreground"
                            aria-label={tr('posLineNote', '메모')}
                            title={tr('posLineNote', '메모')}
                            onClick={() => setEditingNoteItemId(item.id)}
                          >
                            <Pencil className="h-3 w-3" />
                          </Button>
                        ) : null}
                      </div>
                    </div>
                    {((item.note ?? '').trim() || editingNoteItemId === item.id) ? (
                      <div className={cn(
                        "px-2 pb-1.5 pt-0",
                        (item.note ?? '').trim() && "rounded-md bg-blue-900/15 dark:bg-blue-800/25 border border-blue-700/40 dark:border-blue-500/40"
                      )}>
                        {editingNoteItemId === item.id ? (
                          <Input
                            aria-label={tr('posLineNote', 'Note')}
                            placeholder=""
                            value={item.note ?? ''}
                            onChange={(e) =>
                              setCartItems((prev) =>
                                prev.map((p) => (p.id === item.id ? { ...p, note: e.target.value } : p))
                              )
                            }
                            onBlur={() => setEditingNoteItemId(null)}
                            className="h-7 text-xs border-0 bg-transparent focus-visible:ring-2"
                            autoFocus
                          />
                        ) : (
                          <div className="flex items-center gap-1.5 min-h-7">
                            <p className="flex-1 text-xs font-medium text-blue-800 dark:text-blue-200 break-words">
                              {(item.note ?? '').trim()}
                            </p>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 shrink-0 text-blue-600 hover:text-blue-800"
                              onClick={() => setEditingNoteItemId(item.id)}
                            >
                              <Pencil className="h-3 w-3" />
                            </Button>
                          </div>
                        )}
                      </div>
                    ) : null}
                  </div>
                  )
                })}
              </div>
            </TooltipProvider>
          )}
        </div>

        {/* 주문 타입 / 회원 / 테이블 등 */}
        <div className="space-y-1 shrink-0 px-3">
          {!lockOrderType && (
            <div className="flex items-center gap-2">
              <Label className="text-sm w-12 flex-shrink-0">{t('posOrderTypeLabel')}</Label>
              <div className="flex gap-1">
                {[
                  { value: 'dine-in' as const, labelKey: 'posOrderTypeDineIn' },
                  { value: 'delivery' as const, labelKey: 'posOrderTypeDelivery' },
                  { value: 'takeout' as const, labelKey: 'posOrderTypeTakeout' }
                ].map(type => (
                  <Button
                    key={type.value}
                    variant={orderType === type.value ? 'default' : 'outline'}
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => setOrderTypeInternal(type.value)}
                  >
                    {t(type.labelKey)}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {/* 1행: 회원검색 + 손님(테이블현황만) */}
          <div className="flex flex-nowrap items-center gap-1.5">
            <Input
              ref={memberScanInputRef}
              lang="en"
              data-pos-member-scan="1"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="characters"
              spellCheck={false}
              inputMode="text"
              placeholder={t('posMemberSearchPh') || '회원번호/이름/번호'}
              value={memberKeyword}
              onChange={(e) => handleMemberKeywordInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void handleMemberSearch(e.currentTarget.value)
                }
              }}
              onFocus={scrollIntoViewOnFocus}
              className={cn(
                'h-8 flex-1 w-0 min-w-0 max-w-[9rem] [ime-mode:disabled]',
                posScanFieldFlashClass(memberScanFlash)
              )}
              style={{ imeMode: 'disabled' }}
            />
            <Button type="button" variant="secondary" size="sm" className="h-8 shrink-0" onClick={() => void handleMemberSearch()} disabled={membersLoading}>
              {membersLoading ? '...' : (t('posSearch') || '검색')}
            </Button>
            {orderType === 'dine-in' && (
              <div
                className="flex items-center gap-1.5 shrink-0 rounded-lg border border-sky-500/45 bg-sky-500/[0.08] px-2 py-1 shadow-sm dark:bg-sky-950/25"
                title={t('posOrderGuestCount') || '홀 주문 손님 수(매출·통계용)'}
                aria-label={t('posOrderGuestCount') || undefined}
                data-tour="pos-tour-cart-guest-count"
              >
                <Users className="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-300" aria-hidden />
                <Select
                  value={guestCount === 0 ? '__zero__' : guestCount >= 1 && guestCount <= 9 ? String(guestCount) : '__direct__'}
                  onValueChange={(v) => {
                    if (v === '__zero__') setGuestCount(0)
                    else if (v === '__direct__') {
                      setGuestDirectValue(String(guestCount > 9 ? guestCount : 10))
                      setGuestDirectOpen(true)
                    } else setGuestCount(Number(v))
                  }}
                >
                  <SelectTrigger className="h-8 w-[3.25rem] border-sky-600/35 bg-background/90 [&>span]:flex [&>span]:items-center [&>span]:justify-center dark:border-sky-500/40">
                    <span className="tabular-nums font-semibold">{guestCount}</span>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__zero__">0</SelectItem>
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                      <SelectItem key={n} value={String(n)}>{n}</SelectItem>
                    ))}
                    <SelectItem value="__direct__">{t('posGuestDirectInput') || '직접 입력'}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          {/* 2행: 배달앱+주문번호(배달) / 포장(포장) — 홀은 테이블명을 카드 헤더에 표시 */}
          {orderType === 'delivery' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2">
                <Label className="text-sm flex-shrink-0">{t('posDeliveryApp')}</Label>
                <Badge variant="secondary" className={cn('h-7 border px-3', deliveryBrand.badge)}>
                  {deliveryAppLabel || t('posSelectDeliveryApp')}
                </Badge>
              </div>
              <div className="flex items-center gap-2">
                <Label className="text-sm flex-shrink-0">{t('posDeliveryOrderNo') || '주문 번호'}</Label>
                <span className="text-sm text-muted-foreground min-w-0 truncate max-w-[8rem]">
                  {deliveryOrderNoProp || '—'}
                </span>
              </div>
            </div>
          )}
          {orderType === 'takeout' && (
            <div className="flex flex-wrap items-center gap-2">
              <Label className="text-sm flex-shrink-0">{t('posTakeoutSlot') || '포장'}</Label>
              {lockOrderType ? (
                <Badge variant="secondary" className="h-7 px-3">
                  {takeoutLabelProp?.trim()
                    ? translateTakeoutOrderDisplayLabel(takeoutLabelProp.trim(), t)
                    : (t('posTakeoutSlotN') || '포장 {{n}}').replace('{{n}}', '1')}
                </Badge>
              ) : (
                <>
                  <Select value={takeoutSlot} onValueChange={(v) => setTakeoutSlot(v)}>
                    <SelectTrigger className="w-28 h-8">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Array.from({ length: 20 }, (_, i) => i + 1).map((n) => (
                        <SelectItem key={n} value={String(n)}>
                          {(t('posTakeoutSlotN') || '포장 {{n}}').replace('{{n}}', String(n))}
                        </SelectItem>
                      ))}
                      <SelectItem value="__member__">{t('posTakeoutMemberName') || '회원 이름'}</SelectItem>
                    </SelectContent>
                  </Select>
                  {takeoutSlot === '__member__' && (
                    <Input
                      placeholder={t('posTakeoutMemberNamePh') || '회원 이름 입력'}
                      value={takeoutMemberName}
                      onChange={(e) => setTakeoutMemberName(e.target.value)}
                      className="h-8 flex-1 min-w-0 max-w-[10rem] text-sm"
                    />
                  )}
                </>
              )}
            </div>
          )}

          {/* 회원 검색 결과 — 선택 시 등급 카드, 미선택 시 pill */}
          <PosMemberResultsSection
            compact
            selectedMemberId={selectedMemberId}
            selectedMemberDetail={
              selectedMemberDetail
                ? {
                    name: selectedMemberDetail.name,
                    memberNo: selectedMemberDetail.memberNo,
                    phone: selectedMemberDetail.phone,
                    tierCode: selectedMemberDetail.tierCode,
                  }
                : null
            }
            selectedMemberTierLabel={selectedMemberTierLabel}
            memberOptions={memberOptions}
            onSelectMember={applyMemberToCurrentSplitPerson}
            onClearMember={clearSelectedMemberState}
            tierDiscountAmt={tierDiscountAmt}
            selectedMemberTierDiscountRate={selectedMemberTierDiscountRate}
            memberSearchEmpty={memberSearchEmpty}
            orderType={orderType}
            tierDiscountBlockedByManual={
              manualDiscountAmt > 0.0001 && tierDiscountAmt <= 0.0001
            }
            t={t}
            tr={tr}
          />

          <Dialog open={guestDirectOpen} onOpenChange={setGuestDirectOpen}>
            <DialogContent className="sm:max-w-xs">
              <DialogHeader>
                <DialogTitle>{t('posGuestDirectInput') || '직접 입력'}</DialogTitle>
              </DialogHeader>
              <div className="flex flex-col gap-2 py-2">
                <Label className="text-sm text-muted-foreground">{tr('posGuestHowManyPh', '몇 명?')}</Label>
                <Input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  min={1}
                  max={99}
                  className="tabular-nums"
                  value={guestDirectValue}
                  onChange={(e) => setGuestDirectValue(formatIntegerInputDisplay(e.target.value, 2))}
                  onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), confirmGuestDirect())}
                />
              </div>
              <DialogFooter>
                <Button variant="outline" size="sm" onClick={() => setGuestDirectOpen(false)}>
                  {t('posCancel') ?? t('cancel') ?? '취소'}
                </Button>
                <Button size="sm" onClick={confirmGuestDirect}>
                  {t('posConfirm') || '확인'}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>

        {/* Options - 쿠폰/할인은 결제 페이지에서 입력. 손님 메모는 내용 있을 때만 표시 */}
        <div className="space-y-1.5 border-t pt-1.5 shrink-0 px-3" aria-label={t('posCustomerMemo') || '손님 메모'}>
          {customerMemo.trim() || editingCustomerMemo ? (
            <div className={cn(
              "rounded-md p-2",
              customerMemo.trim() && "bg-blue-900/15 dark:bg-blue-800/25 border border-blue-700/40 dark:border-blue-500/40"
            )}>
              {editingCustomerMemo ? (
                <Input
                  placeholder={t('posCustomerMemoPh') || '알레르기, 맵기 조절 등'}
                  value={customerMemoDraft}
                  onChange={e => setCustomerMemoDraft(e.target.value)}
                  onBlur={() => {
                    const next = customerMemoDraft.trim()
                    const localized = displayCustomerMemo.trim()
                    // 회원앱 자동 메모는 화면만 번역 — 내용 미변경 시 저장용 한글 태그 유지
                    if (next !== localized) setCustomerMemo(customerMemoDraft)
                    setEditingCustomerMemo(false)
                  }}
                  className="h-8 text-sm border-0 bg-transparent focus-visible:ring-2"
                  autoFocus
                  aria-label={t('posCustomerMemo') || '손님 메모'}
                />
              ) : (
                <div className="flex items-center gap-1.5 min-h-8">
                  <p className="flex-1 text-sm font-medium text-blue-800 dark:text-blue-200 break-words">
                    {displayCustomerMemo.trim()}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 shrink-0 text-blue-600 hover:text-blue-800"
                    onClick={() => {
                      setCustomerMemoDraft(displayCustomerMemo)
                      setEditingCustomerMemo(true)
                    }}
                  >
                    <Pencil className="h-3 w-3" />
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => {
                setCustomerMemoDraft(customerMemo)
                setEditingCustomerMemo(true)
              }}
              aria-label={t('posCustomerMemo') || '손님 메모'}
            >
              + {t('posCustomerMemo') || '손님 메모'}
            </Button>
          )}
        </div>

        {/* Totals — 컴팩트, 라벨 열 정렬 */}
        <div className="flex gap-2 border-t px-3 pt-2">
          <div className="w-0.5 shrink-0 rounded-full bg-border self-stretch min-h-[2rem]" aria-hidden />
          <div className="min-w-0 flex-1 space-y-0 text-xs leading-tight">
            <div className="flex justify-between gap-2 py-0.5 text-sm">
              <span className="min-w-0 pl-0.5 text-muted-foreground">{t('posSubtotal')}</span>
              <span className="shrink-0 tabular-nums">{formatBahtNum(receiptSubtotalForUi)} ฿</span>
            </div>
            {discount > 0 && (
              <div className="flex justify-between gap-2 py-0.5 text-destructive">
                <span className="min-w-0 pl-0.5">{t('posDiscount')}</span>
                <span className="shrink-0 tabular-nums">-{formatBahtNum(discount)} ฿</span>
              </div>
            )}
            {receiptVatForUi > 0 && (
              <div className="flex justify-between gap-2 py-0.5 text-muted-foreground">
                <span className="min-w-0 pl-0.5">
                  {t('posVatLabel') || '부가세'} ({pricing.vatFeeMode === 'included' ? (t('posFeeModeIncluded') || '포함') : (t('posFeeModeSeparate') || '별도')})
                </span>
                <span className="shrink-0 tabular-nums">{pricing.vatFeeMode === 'separate' ? '+' : ''}{formatBahtNum(receiptVatForUi)} ฿</span>
              </div>
            )}
            {pricing.serviceFeeAmt > 0 && (
              <div className="flex justify-between gap-2 py-0.5 text-muted-foreground">
                <span className="min-w-0 pl-0.5">
                  {t('posServiceFee') || '서비스비'} ({pricing.serviceFeeMode === 'included' ? (t('posFeeModeIncluded') || '포함') : (t('posFeeModeSeparate') || '별도')})
                </span>
                <span className="shrink-0 tabular-nums">{pricing.serviceFeeMode === 'separate' ? '+' : ''}{formatBahtNum(pricing.serviceFeeAmt)} ฿</span>
              </div>
            )}
            {pricing.cardFeeAmt > 0 && (
              <div className="flex justify-between gap-2 py-0.5 text-muted-foreground">
                <span className="min-w-0 pl-0.5">
                  {t('posCardFee') || '카드비'} ({pricing.cardFeeMode === 'included' ? (t('posFeeModeIncluded') || '포함') : (t('posFeeModeSeparate') || '별도')})
                </span>
                <span className="shrink-0 tabular-nums">{pricing.cardFeeMode === 'separate' ? '+' : ''}{formatBahtNum(pricing.cardFeeAmt)} ฿</span>
              </div>
            )}
            {pricing.otherFeeAmt > 0 && (
              <div className="flex justify-between gap-2 py-0.5 text-muted-foreground">
                <span className="min-w-0 pl-0.5">
                  {t('posOtherFee') || '기타'} ({pricing.otherFeeMode === 'included' ? (t('posFeeModeIncluded') || '포함') : (t('posFeeModeSeparate') || '별도')})
                </span>
                <span className="shrink-0 tabular-nums">{pricing.otherFeeMode === 'separate' ? '+' : ''}{formatBahtNum(pricing.otherFeeAmt)} ฿</span>
              </div>
            )}
            <div className="flex justify-between gap-2 border-t border-border/60 pt-1 mt-0.5 text-sm font-bold">
              <span className="min-w-0 pl-0.5">{t('posInputTotal')}</span>
              <span className="shrink-0 tabular-nums">{formatBahtNum(total)} ฿</span>
            </div>
          </div>
        </div>
      </CardContent>

      {/* 주문/결제 버튼은 스크롤 밖 고정 — 좁은 화면에서 메뉴 카테고리와 무관하게 항상 노출 */}
      <div className="shrink-0 border-t border-border/60 bg-card px-3 py-2 flex flex-col gap-2">
          {orderType === 'dine-in' && selectedTable && requireGuestCount && guestCount <= 0 && (
            <p className="text-xs text-amber-700">
              {t('posTourTableGuestRequired') || '테이블 주문은 인원을 먼저 선택해야 주문할 수 있습니다.'}
            </p>
          )}
          {orderType === 'dine-in' && (selectedTable || showDineInDepositButton) && (
          <div
            className={cn(
              'grid gap-2',
              selectedTable && showDineInDepositButton ? 'grid-cols-[minmax(0,2fr)_minmax(0,1fr)]' : 'grid-cols-1'
            )}
          >
          {selectedTable && (
            <Button
              data-tour="pos-tour-cart-order"
              className="w-full h-12 text-base font-semibold bg-amber-600 hover:bg-amber-700"
              disabled={
                cartItems.length === 0 ||
                (requireGuestCount && guestCount <= 0) ||
                posBackendActionInFlight
              }
              onClick={() => {
                if (
                  !selectedTable ||
                  cartItems.length === 0 ||
                  (requireGuestCount && guestCount <= 0) ||
                  posBackendActionInFlight
                ) {
                  return
                }
                const submitItems = cartItems.map((item, idx) => mapCartItemToOrderPayload(item, undefined, idx))
                onOrderSubmit?.({
                  items: submitItems,
                  tableName: resolveDineInTableNameForStorage(
                    selectedTable,
                    '',
                    dineInMultiFloorLayout
                  ),
                  memo: buildOrderMemo(customerMemo),
                  discountAmt: discount,
                  discountReason: paymentDiscountReason,
                  ...tierOrderFields,
                  ...collabOrderFields,
                  serviceAmt: serviceDiscountAmt,
                  serviceReason: paymentServiceReason || undefined,
                  memberId: checkoutMemberId ? Number(checkoutMemberId) : undefined,
                  memberNo: memberMap[checkoutMemberId]?.memberNo || memberMap[selectedMemberId]?.memberNo || undefined,
                  couponCode: couponPayloadFields.couponCode,
                  couponDiscountAmt: couponPayloadFields.couponDiscountAmt,
                  appliedCoupons: couponPayloadFields.appliedCoupons,
                  pointUsed: pointUsedNum || undefined,
                  guestCount,
                  existingOrderId: normalizeExistingPosOrderId(selectedTable.order?.id) ?? undefined,
                })
              }}
            >
              {t('posOrderButton') || '주문'}
            </Button>
          )}
          {showDineInDepositButton && (
            <Button
              type="button"
              variant="outline"
              className="w-full h-12 text-base font-semibold border-amber-400 text-amber-900 hover:bg-amber-50 dark:text-amber-100"
              disabled={posBackendActionInFlight}
              onClick={() => setShowAdvanceDepositDialog(true)}
            >
              {t('posDepositButton') || 'มัดจำ'}
            </Button>
          )}
          </div>
          )}
          {orderType === 'takeout' && (
            <div className={cn('w-full grid gap-2', onAdvanceDeposit ? 'grid-cols-3' : 'grid-cols-2')}>
              <Button
                className="h-12 text-base font-semibold bg-amber-600 hover:bg-amber-700"
                disabled={!canSubmit || cartItems.length === 0 || posBackendActionInFlight}
                onClick={() => {
                  if (posBackendActionInFlight) return
                  submitNonDineOrder(false)
                  handleClearCart()
                }}
              >
                {t('posOrderButton') || '주문'}
              </Button>
              {onAdvanceDeposit && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-12 text-base font-semibold border-amber-400"
                  disabled={posBackendActionInFlight}
                  onClick={() => setShowAdvanceDepositDialog(true)}
                >
                  {t('posDepositButton') || 'มัดจำ'}
                </Button>
              )}
              <Button
                className="h-12 text-lg font-semibold bg-primary hover:bg-primary/90"
                data-tour="pos-tour-cart-pay"
                disabled={total <= 0 || !canSubmit || posBackendActionInFlight}
                onClick={() => {
                  if (posBackendActionInFlight) return
                  openPaymentModal()
                }}
              >
                {t('posPayButton')}
              </Button>
            </div>
          )}
          {orderType === 'delivery' && (
            <div className="w-full grid grid-cols-2 gap-2">
              <Button
                className="h-12 text-base font-semibold bg-amber-600 hover:bg-amber-700"
                disabled={!canSubmit || cartItems.length === 0 || posBackendActionInFlight}
                onClick={() => {
                  if (posBackendActionInFlight) return
                  submitNonDineOrder(false)
                  handleClearCart()
                }}
              >
                {t('posOrderButton') || '주문'}
              </Button>
              <Button
                className="h-12 text-lg font-semibold bg-primary hover:bg-primary/90"
                data-tour="pos-tour-cart-pay"
                disabled={total <= 0 || !canSubmit || posBackendActionInFlight}
                onClick={() => {
                  if (posBackendActionInFlight) return
                  openPaymentModal()
                }}
              >
                {t('posPayButton')}
              </Button>
            </div>
          )}
      </div>
    </Card>

    <Dialog
      open={showPaymentModal}
      onOpenChange={(open) => {
        if (!open && lockPaymentModalForTour) return
        if (!open && (couponQrScannerOpen || isCouponQrScannerOverlayActive())) return
        if (!open && (splitStepBusyRef.current || splitStepsRef.current.length > 0)) {
          void requestClosePaymentModal().then((ok) => {
            if (ok) setShowPaymentModal(false)
          })
          return
        }
        if (!open && orderType === 'delivery' && checkoutExistingPosOrderIdRef.current != null) {
          handleClearCart()
        }
        setShowPaymentModal(open)
      }}
    >
      <DialogContent
        data-tour="pos-tour-payment-dialog"
        hideCloseButton
        onEscapeKeyDown={(e) => {
          if (lockPaymentModalForTour) e.preventDefault()
        }}
        onPointerDownOutside={(e) => {
          // 회귀 금지: 터치 POS·가상 키보드 탭이 outside로 잡혀 금액 입력이 한 글자마다 끊김
          e.preventDefault()
        }}
        onInteractOutside={(e) => {
          // 회귀 금지: Dialog dismiss가 금액 입력 포커스를 뺏지 않도록
          e.preventDefault()
        }}
        onFocusOutside={(e) => {
          // 회귀 금지: 포커스 트랩이 스캔칸으로 되돌리지 않도록
          e.preventDefault()
        }}
        className="flex h-[min(95vh,720px)] w-[95vw] max-w-lg flex-col overflow-hidden rounded-2xl border border-border/60 p-0 shadow-2xl sm:max-w-xl"
      >
        <DialogHeader className="shrink-0 space-y-1 border-b border-border/60 bg-gradient-to-b from-card to-card/95 px-5 py-4 text-left backdrop-blur-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <DialogTitle className="text-xl font-bold tracking-tight">
                {orderType === 'delivery' && isExistingOrderCheckout
                  ? t('posDeliveryPaymentConfirmTitle') || '결제 확인'
                  : t('posSplitPayment') || '결제 수단 입력'}
              </DialogTitle>
            </div>
            {!lockPaymentModalForTour && (
              <Button
                type="button"
                variant="secondary"
                size="icon"
                className="h-10 w-10 shrink-0 rounded-xl"
                onClick={() => {
                  void requestClosePaymentModal().then((ok) => {
                    if (ok) setShowPaymentModal(false)
                  })
                }}
              >
                <X className="h-5 w-5" />
              </Button>
            )}
          </div>
        </DialogHeader>
        {orderType === 'delivery' && !isExistingOrderCheckout ? (
          <>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden px-5 py-5">
              <PosPaymentModalAmountCard
                subtotal={subtotal}
                discount={discount}
                pricing={pricing}
                total={total}
                totalLabelKey="posInputTotal"
                cartItems={cartItems}
                lineDiscountModeByItemId={lineDiscountModeByItemId}
                lineDiscountPctByItemId={lineDiscountPctByItemId}
                lastDiscountTargetId={lastDiscountTargetId}
                fallbackPct={discountType === 'percent' ? discountValue : 0}
                onLineDiscountModeChange={setLineDiscountModeForItem}
                onDiscountLineSelected={focusManualDiscountCard}
                t={t}
              />
              <div className="flex gap-3 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] px-4 py-3.5 text-sm leading-relaxed text-muted-foreground dark:bg-emerald-500/10">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                  <Bike className="h-4 w-4" />
                </div>
                <p>{t('posDeliveryPaymentNote') || '배달 주문은 플랫폼에서 결제 완료되며, 익일 통장으로 정산됩니다.'}</p>
              </div>
              {manualDiscountCard}
            </div>
            <DialogFooter className="shrink-0 flex-col gap-2 border-t border-border/60 bg-card/95 px-5 py-4 backdrop-blur-md supports-[backdrop-filter]:bg-card/85 sm:flex-row sm:justify-end">
              {!lockPaymentModalForTour && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-12 w-full rounded-xl sm:w-auto"
                  onClick={() => setShowPaymentModal(false)}
                >
                  {t('posCancel') || '취소'}
                </Button>
              )}
              <Button
                className="h-12 w-full rounded-xl font-semibold sm:min-w-[8rem]"
                onClick={() => {
                  submitNonDineOrder(false)
                  setShowPaymentModal(false)
                  handleClearCart()
                }}
              >
                {t('posConfirm') || '확인'}
              </Button>
            </DialogFooter>
          </>
        ) : orderType === 'delivery' && isExistingOrderCheckout ? (
          <>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden px-5 py-5">
              <PosPaymentModalAmountCard
                subtotal={subtotal}
                discount={discount}
                pricing={pricing}
                total={total}
                totalLabelKey="posInputTotal"
                cartItems={cartItems}
                lineDiscountModeByItemId={lineDiscountModeByItemId}
                lineDiscountPctByItemId={lineDiscountPctByItemId}
                lastDiscountTargetId={lastDiscountTargetId}
                fallbackPct={discountType === 'percent' ? discountValue : 0}
                onLineDiscountModeChange={setLineDiscountModeForItem}
                onDiscountLineSelected={focusManualDiscountCard}
                t={t}
              />
              <div className="flex gap-3 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] px-4 py-3.5 text-sm leading-relaxed text-muted-foreground dark:bg-emerald-500/10">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                  <Bike className="h-4 w-4" />
                </div>
                <p>{t('posDeliveryPaymentNote') || '배달 주문은 플랫폼에서 결제 완료되며, 익일 통장으로 정산됩니다.'}</p>
              </div>
              {manualDiscountCard}
            </div>
            <DialogFooter className="shrink-0 flex-col gap-2 border-t border-border/60 bg-card/95 px-5 py-4 backdrop-blur-md supports-[backdrop-filter]:bg-card/85 sm:flex-row sm:justify-end">
              {!lockPaymentModalForTour && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-12 w-full rounded-xl sm:w-auto"
                  onClick={() => setShowPaymentModal(false)}
                >
                  {t('posCancel') || '취소'}
                </Button>
              )}
              <Button
                type="button"
                className="h-12 w-full rounded-xl font-semibold sm:min-w-[8rem]"
                disabled={total <= 0}
                onClick={() => void completeDeliveryPayInStoreFromModal()}
              >
                {t('posDeliveryPaymentComplete') || t('posConfirm') || '확인'}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overflow-x-hidden px-5 py-5">
            <PosPaymentModalAmountCard
              subtotal={subtotal}
              discount={discount}
              pricing={pricing}
              total={total}
              cartItems={cartItems}
              lineDiscountModeByItemId={lineDiscountModeByItemId}
              lineDiscountPctByItemId={lineDiscountPctByItemId}
              lastDiscountTargetId={lastDiscountTargetId}
              fallbackPct={discountType === 'percent' ? discountValue : 0}
              onLineDiscountModeChange={setLineDiscountModeForItem}
              onDiscountLineSelected={focusManualDiscountCard}
              t={t}
            />

            {manualDiscountCard}

            <PosPaymentMemberBlock
              memberKeyword={memberKeyword}
              onMemberKeywordChange={handleMemberKeywordInput}
              onMemberKeywordKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  const scanned = normalizeCouponScanDelimiters(e.currentTarget.value.trim())
                  if (isMemberCouponScanPayload(scanned)) {
                    setMemberKeyword('')
                    void runCouponScanPayload(scanned)
                    return
                  }
                  void handleMemberSearch(e.currentTarget.value)
                }
              }}
              onSearch={() => void handleMemberSearch()}
              membersLoading={membersLoading}
              memberScanFlash={memberScanFlash}
              memberScanInputRef={paymentMemberScanInputRef}
              selectedMemberId={selectedMemberId}
              selectedMemberDetail={
                selectedMemberDetail
                  ? {
                      name: selectedMemberDetail.name,
                      memberNo: selectedMemberDetail.memberNo,
                      phone: selectedMemberDetail.phone,
                      tierCode: selectedMemberDetail.tierCode,
                    }
                  : null
              }
              selectedMemberTierLabel={selectedMemberTierLabel}
              memberOptions={memberOptions}
              onSelectMember={applyMemberToCurrentSplitPerson}
              onClearMember={clearSelectedMemberState}
              tierDiscountAmt={tierDiscountAmt}
              selectedMemberTierDiscountRate={selectedMemberTierDiscountRate}
              memberSearchEmpty={memberSearchEmpty}
              orderType={orderType}
              tierDiscountBlockedByManual={
                manualDiscountAmt > 0.0001 && tierDiscountAmt <= 0.0001
              }
              t={t}
              tr={tr}
              guestHint={
                showSplit
                  ? tr('posSplitMemberForGuest', '현재 인원 {n}').replace(
                      '{n}',
                      String(currentSplitPersonIndex + 1)
                    )
                  : undefined
              }
            />

            <div className="space-y-3">
              {/* 협업 할인 — 항상 표시, 없음 선택 가능 */}
              <div className="rounded-2xl border border-violet-500/25 bg-gradient-to-br from-violet-50/80 via-card to-card p-4 shadow-sm dark:from-violet-950/25 dark:via-card dark:to-card">
                <div className="mb-3 flex items-center gap-2 border-b border-border/60 pb-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-500/15 text-violet-800 dark:text-violet-200">
                    <Handshake className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{t('posPaymentSectionCollab')}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">{t('posCollabSelectLabel')}</p>
                  </div>
                </div>
                <Select
                  value={appliedCollabId ?? '__none__'}
                  onValueChange={(v) => {
                    setAppliedCollabId(v === '__none__' ? null : v)
                    setCollabQuantity(1)
                  }}
                >
                  <SelectTrigger className="h-10 w-full rounded-xl bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">{t('posCollabNoneOption')}</SelectItem>
                    {collabOptions.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {(c.campaignNo ? `[${c.campaignNo}] ` : '') + c.topic}
                        {c.collabDetail.posDiscountType === 'amount'
                          ? ` (${formatBahtNum(c.collabDetail.posDiscountValue)} ฿)`
                          : c.collabDetail.posDiscountType === 'percent'
                            ? ` (${c.collabDetail.posDiscountValue}%${
                                (c.collabDetail.posDiscountMaxAmount ?? 0) > 0
                                  ? ` · ${tr('marketingCollabDetailPosDiscountMaxAmountShort', '최대')} ${formatBahtNum(c.collabDetail.posDiscountMaxAmount)}฿`
                                  : ''
                              })`
                            : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {appliedCollab && collabSupportsQuantityEntry(appliedCollab.collabDetail) ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="text-xs text-muted-foreground">{tr('posCollabQuantity', '적용 장수')}</span>
                    <PosCollabQuantityControl
                      value={collabQuantity}
                      max={Math.max(1, appliedCollab.collabDetail.posMaxPerOrder ?? 10)}
                      onChange={setCollabQuantity}
                      size="md"
                    />
                    <span className="text-xs text-muted-foreground">
                      {tr('posCollabMaxPerOrder', '최대')} {appliedCollab.collabDetail.posMaxPerOrder ?? 10}
                      {tr('posMenuLineUnit', '건')}
                    </span>
                  </div>
                ) : null}
                {appliedCollab && collabDiscountAmt > 0 ? (
                  <p className="mt-2 text-xs font-medium text-violet-800 dark:text-violet-200">
                    {tr('posCollabDiscountExpected', '협업 할인 예상')}: -{formatBahtNum(collabDiscountAmt)} ฿
                  </p>
                ) : null}
                {!posMenus?.length ? (
                  <p className="mt-2 text-[11px] text-muted-foreground">{t('posCollabMenusNotLoaded')}</p>
                ) : null}
                {appliedCollabId && collabDiscountAmt <= 0 && posMenus?.length ? (
                  <p className="mt-2 text-[11px] text-amber-800 dark:text-amber-200">{t('posCollabNoMatchingLines')}</p>
                ) : null}
              </div>

              {/* 쿠폰 코드 — 제목 옆 입력 (직접 할인 아래) */}
              <div className="rounded-2xl border border-sky-500/25 bg-gradient-to-br from-sky-50/80 via-card to-card p-3 shadow-sm dark:from-sky-950/20 dark:via-card dark:to-card">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                  <div className="flex shrink-0 items-center gap-2 sm:min-w-[7.5rem]">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-800 dark:text-sky-200">
                      <Tag className="h-4 w-4" />
                    </div>
                    <p className="text-sm font-semibold leading-tight">{t('posPaymentSectionCoupon')}</p>
                  </div>
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                    <Input
                      ref={couponScanInputRef}
                      lang="en"
                      data-pos-coupon-scan="1"
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                      inputMode="text"
                      placeholder={t('posCouponCodePh')}
                      value={couponCode}
                      onChange={(e) => handleCouponCodeInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          const val = normalizeCouponScanDelimiters(e.currentTarget.value.trim())
                          if (!val) return
                          if (isMemberCouponScanPayload(val)) {
                            pendingMemberCouponQrRawRef.current = null
                            setCouponCode('')
                            void runCouponScanPayload(val)
                            return
                          }
                          void applyCouponCode(val)
                        }
                      }}
                      className={cn(
                        'h-10 min-w-0 flex-1 text-sm rounded-xl sm:max-w-xs [ime-mode:disabled]',
                        posScanFieldFlashClass(couponScanFlash)
                      )}
                      style={{ imeMode: 'disabled' }}
                    />
                    <Input
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      value={couponQuantityInput}
                      onChange={(e) => setCouponQuantityInput(formatIntegerInputDisplay(e.target.value, 2))}
                      onBlur={() => {
                        const n = Math.max(1, Math.min(99, parseIntegerInput(couponQuantityInput, 1)))
                        setCouponQuantityInput(String(n))
                      }}
                      className="h-10 w-16 shrink-0 text-sm rounded-xl"
                      title={tr('posCouponQuantity', '수량')}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-10 shrink-0 rounded-xl px-3"
                      onClick={() => setCouponQrScannerOpen(true)}
                      title={t('posCouponScanQr') || 'QR 스캔'}
                    >
                      <QrCode className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="h-10 shrink-0 rounded-xl px-4"
                      onClick={() => void applyCouponCode()}
                    >
                      {tr('posCouponAdd', '추가')}
                    </Button>
                  </div>
                </div>
                {appliedCoupons.length > 0 && (
                  <div className="mt-3 space-y-2">
                    {appliedCoupons.map((row, idx) => (
                      <div
                        key={`${row.code}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded-xl border border-sky-500/20 bg-background/80 px-3 py-2 text-sm"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium">{row.name || row.code}</p>
                          <p className="text-xs text-muted-foreground">
                            {row.code}
                            {(row.quantity ?? 1) > 1 ? ` × ${row.quantity}` : ''}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                            -{formatBahtNum(row.discountAmt)}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-8 w-8 rounded-lg p-0"
                            onClick={() => removeAppliedCoupon(idx)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    ))}
                    <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                      {tr('posCouponTotal', '쿠폰 합계')}: -{formatBahtNum(couponDiscountTotal)}
                    </p>
                  </div>
                )}
                {!!couponMessage && (
                  <p className="mt-2 rounded-lg border border-amber-500/30 bg-amber-50 px-2.5 py-2 text-xs font-medium text-amber-900 dark:border-amber-500/20 dark:bg-amber-950/40 dark:text-amber-100">
                    {couponMessage}
                  </p>
                )}
                {couponCode.trim() && appliedCoupons.length === 0 && !couponMessage ? (
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    {t('posCouponPressAddHint') || '「추가」를 눌러 쿠폰을 적용하세요.'}
                  </p>
                ) : null}
              </div>

              {/* 포인트 사용 — 제목 옆 입력 */}
              <div className="rounded-2xl border border-teal-500/25 bg-gradient-to-br from-teal-50/70 via-card to-card p-3 shadow-sm dark:from-teal-950/20 dark:via-card dark:to-card">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                  <div className="flex shrink-0 items-center gap-2 sm:min-w-[7.5rem]">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-500/15 text-teal-800 dark:text-teal-200">
                      <Users className="h-4 w-4" />
                    </div>
                    <p className="text-sm font-semibold leading-tight">{t('posPaymentSectionPoints')}</p>
                  </div>
                  <Input
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={pointUsed}
                    {...bindPaymentAmountInputFocus()}
                    onChange={(e) => handlePaymentIntegerInputChange(e, setPointUsed)}
                    className="h-10 w-full max-w-[12rem] text-sm rounded-xl sm:w-auto"
                  />
                </div>
              </div>
            </div>

            <div ref={paymentMethodSectionRef} className="scroll-mt-3 space-y-2" data-pos-payment-method-section>
              <p className="text-sm font-semibold">{tr('posPaymentMethodSection', '결제 수단')}</p>
            {/* 결제 수단 탭 */}
            <div className={cn(
              'gap-1 rounded-2xl border border-border/60 bg-muted/50 p-1.5 shadow-inner grid',
              cryptoTabVisible ? 'grid-cols-3 sm:grid-cols-6' : 'grid-cols-5'
            )} data-tour="pos-tour-payment-tabs">
              {paymentTabs.map((tab) => {
                const Icon = tab.icon
                return (
                  <Button
                    key={tab.id}
                    type="button"
                    variant="ghost"
                    className={cn(
                      'h-[4.25rem] flex-col gap-0.5 rounded-xl px-1 transition-all',
                      activePaymentTab === tab.id
                        ? 'bg-card text-card-foreground shadow-md ring-1 ring-border/70'
                        : 'text-muted-foreground hover:bg-muted/80'
                    )}
                    onClick={() => {
                      setActivePaymentTab(tab.id)
                      if (activeDutchSplitFlow) {
                        addDutchAmountOnly(tab.id as MoveTarget, { replaceCurrentDraft: true })
                        if (tab.id === 'other') setShowOtherPayments(true)
                      } else {
                        if (tab.id === 'cash') moveAllAmountTo('cash')
                        if (tab.id === 'card') moveAllAmountTo('card')
                        if (tab.id === 'qr') moveAllAmountTo('qr')
                        if (tab.id === 'delivery_app') moveAllAmountTo('delivery_app')
                        if (tab.id === 'other') {
                          setShowOtherPayments(true)
                          moveAllAmountTo('other')
                        }
                        if (tab.id === 'crypto') moveAllAmountTo('crypto')
                      }
                    }}
                    data-tour={paymentTabTourTarget(tab.id)}
                  >
                    <Icon className={cn('h-5 w-5 shrink-0', activePaymentTab === tab.id ? 'text-primary' : '')} />
                    <span className="text-[11px] font-medium leading-tight text-center">{tab.label}</span>
                    {splitFlowForInputs &&
                      splitDraftAssignedRef.current &&
                      (tab.id === 'other'
                        ? isWalletMoveTarget(splitDraftAssignedRef.current.target)
                        : splitDraftAssignedRef.current.target === tab.id) && (
                        <span className="rounded bg-primary/15 px-1 py-0.5 text-[9px] font-semibold text-primary">
                          {tr('posDutchDraftShort', '임시')}
                        </span>
                      )}
                  </Button>
                )
              })}
            </div>
            </div>

            {/* 결제 수단 */}
            <div className="grid gap-3">
              {[
                { key: 'cash', value: payCash, set: setPayCash, label: t('posPaymentCash') || '현금', icon: Banknote },
                { key: 'card', value: payCard, set: setPayCard, label: t('posPaymentCard') || '카드', icon: CreditCard },
                { key: 'qr', value: payPromptPay, set: setPayPromptPay, label: tr('posPaymentQrCode', 'QR Code'), icon: QrCode },
              ]
                .filter(({ key }) =>
                  activePaymentTab === 'other' || activePaymentTab === 'delivery_app' || activePaymentTab === 'crypto'
                    ? false
                    : key === activePaymentTab
                )
                .map(({ key, value, set, label, icon: Icon }) => (
                <div
                  key={key}
                  className="rounded-2xl border border-border/70 bg-card p-3 shadow-sm transition-colors focus-within:border-primary/35 focus-within:ring-2 focus-within:ring-primary/15"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-3">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
                        <Icon className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold leading-none">{label}</p>
                        {splitFlowForInputs &&
                          splitDraftAssignedRef.current?.target === (key as MoveTarget) &&
                          splitDraftBadgeText && (
                            <p className="mt-1 text-[11px] font-semibold text-primary">{splitDraftBadgeText}</p>
                          )}
                        <button
                          type="button"
                          className="mt-1 text-left text-[11px] font-medium text-primary hover:underline"
                          onClick={() =>
                            activeDutchSplitFlow
                              ? addDutchAmountOnly(key as MoveTarget, { replaceCurrentDraft: true })
                              : moveAllAmountTo(key as 'cash' | 'card' | 'qr')
                          }
                        >
                          {tr('posPayAllToThisMethod', '이 수단으로 전액')}
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 sm:max-w-[14rem] sm:flex-1">
                  <Input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={value}
                    {...bindPaymentAmountInputFocus()}
                    onChange={(e) => handlePaymentBahtInputChange(e, set)}
                    className="h-12 flex-1 rounded-xl border-border/80 text-right text-lg font-semibold tabular-nums tracking-tight"
                  />
                  <span className="w-4 shrink-0 text-sm font-medium text-muted-foreground">฿</span>
                    </div>
                  </div>
                  {key === 'qr' && (
                    <div className="mt-3 rounded-xl border border-border/70 bg-muted/30 p-2.5">
                      <p className="mb-2 text-[11px] font-medium text-muted-foreground">
                        {tr('posQrTypeLabel', 'ประเภท QR')}
                      </p>
                      <div className={`grid gap-2 ${shouldShowEdcNativeQrPayTab(defaultQrPayType) ? 'grid-cols-3' : 'grid-cols-2'}`}>
                        <Button
                          type="button"
                          variant={payQrType === 'THAI_QR' ? 'default' : 'outline'}
                          className="h-9 rounded-lg text-xs"
                          onClick={() => setPayQrType('THAI_QR')}
                        >
                          {tr('posQrTypeThai', 'Thai QR')}
                        </Button>
                        <Button
                          type="button"
                          variant={payQrType === 'CREDIT_CARD' ? 'default' : 'outline'}
                          className="h-9 rounded-lg text-xs"
                          onClick={() => setPayQrType('CREDIT_CARD')}
                        >
                          {tr('posQrTypeCredit', 'QR บัตรเครดิต')}
                        </Button>
                        {shouldShowEdcNativeQrPayTab(defaultQrPayType) ? (
                          <Button
                            type="button"
                            variant={payQrType === 'EDC' ? 'default' : 'outline'}
                            className="h-9 rounded-lg text-xs"
                            onClick={() => setPayQrType('EDC')}
                          >
                            {tr('posQrTypeShowOnEdc', 'EDC')}
                          </Button>
                        ) : null}
                      </div>
                      <p className="mt-2 text-[10px] leading-snug text-muted-foreground">
                        {payQrType === 'EDC'
                          ? tr(
                              'posQrTypeShowOnEdcHint',
                              'ส่งยอดเข้าเครื่องรูดบัตร ให้ลูกค้าสแกน QR บนเครื่อง — เหมาะกับสาขาไม่มีจอลูกค้า'
                            ) +
                            ' · ' +
                            tr(
                              'posKbankStaffInquiryCancelHint',
                              'หลังสแกน กด Inquiry ที่ POS · ยกเลิก QR กด ยกเลิก ที่ POS'
                            )
                          : payQrType === 'CREDIT_CARD'
                            ? tr(
                                'posKbankCreditCardQrHint',
                                'ใช้ได้เมื่อร้านลงทะเบียน QR บัตรกับธนาคารแล้ว หากยังไม่มีให้เลือก Thai QR'
                              )
                            : tr('posQrTypeThaiHint', 'สแกนด้วยแอปธนาคาร / PromptPay')}
                      </p>
                    </div>
                  )}
                  {key === 'cash' && (
                    <div className="mt-3 rounded-xl border border-primary/20 bg-primary/5 p-3">
                      <p className="text-xs font-semibold text-foreground">
                        {tr('posCashChangeCalculatorTitle', '거스름돈 계산')}
                      </p>
                      <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)] sm:items-end">
                        <div className="grid gap-1">
                          <Label className="text-[11px] text-sky-800 dark:text-sky-300">
                            {tr('posCashTenderedAmount', '받은 금액')}
                          </Label>
                          <div className="flex items-center gap-2">
                            <PosPaymentBahtInput
                              ref={cashTenderedInputRef}
                              value={cashTendered}
                              onValueChange={setCashTendered}
                              focusBind={cashTenderedFocusBind}
                              markFocused={markPaymentAmountInputFocused}
                              className="h-10 rounded-lg border-sky-300/70 bg-sky-50/60 text-right tabular-nums text-sky-900 dark:border-sky-500/40 dark:bg-sky-950/30 dark:text-sky-100"
                              placeholder="0"
                            />
                            <span className="w-4 shrink-0 text-sm font-semibold text-sky-800 dark:text-sky-300">฿</span>
                          </div>
                        </div>
                        <div className="grid gap-1">
                          <Label className="text-[11px] text-violet-800 dark:text-violet-300">
                            {activeDutchSplitFlow
                              ? tr('posCashRequiredAmountCurrentPerson', '필요 현금(현재 인원)')
                              : tr('posCashRequiredAmount', '필요 현금')}
                          </Label>
                          <div className="h-10 rounded-lg border border-violet-300/60 bg-violet-50/70 px-3 text-right text-base font-bold leading-10 tabular-nums text-violet-800 dark:border-violet-500/40 dark:bg-violet-950/30 dark:text-violet-200">
                            {activeDutchSplitFlow
                              ? formatBahtWhole(cashRequiredForTendered)
                              : `${formatBahtNum(cashRequiredForTendered)} ฿`}
                          </div>
                        </div>
                        <div className="grid gap-1">
                          <Label className="text-[11px] text-emerald-800 dark:text-emerald-300">
                            {tr('posCashChangeAmount', '거슬러줄 금액')}
                          </Label>
                          <div className="h-10 rounded-lg border border-emerald-300/60 bg-emerald-50 px-3 text-right text-xl font-extrabold leading-10 tabular-nums text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-950/35 dark:text-emerald-300">
                            {activeDutchSplitFlow
                              ? formatBahtWhole(cashChangeAmountForTendered)
                              : `${formatBahtNum(cashChangeAmountForTendered)} ฿`}
                          </div>
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {[10, 20, 100, 200, 500, 1000].map((amount) => (
                          <Button
                            key={amount}
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 rounded-md px-3 text-sm font-semibold tabular-nums justify-center"
                            onPointerDown={(e) => e.preventDefault()}
                            onClick={() => addCashTenderedAmount(amount)}
                          >
                            {amount}฿
                          </Button>
                        ))}
                      </div>
                      <div className="mt-2 grid gap-1 text-xs">
                        {cashShortAmountForTendered > 0.001 && (
                          <p className="font-medium text-amber-700 dark:text-amber-400">
                            {tr('posCashShortAmount', '추가로 받아야 할 금액')}:{' '}
                            {activeDutchSplitFlow
                              ? formatBahtWhole(cashShortAmountForTendered)
                              : `${formatBahtNum(cashShortAmountForTendered)} ฿`}
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ))}

              {activePaymentTab === 'crypto' && cryptoTabVisible && cryptoPaymentSettings && (
                <PosCryptoPayPanel
                  storeCode={currentStoreId}
                  settings={cryptoPaymentSettings}
                  amountThb={parseBahtAmount(payCrypto) || total}
                  staffName=""
                  enabled
                  t={(key, fallback) => tr(key, fallback || key)}
                  onConfirmed={(attempt) => {
                    setPayCrypto(formatBahtAmountForField(attempt.amountThb))
                    setCryptoMeta(cryptoAttemptToOrderMeta(attempt))
                  }}
                  onDisplayChange={onCryptoDepositDisplayChange}
                />
              )}

              {activePaymentTab === 'delivery_app' && (
                <div className="rounded-2xl border border-border/70 bg-card p-3 shadow-sm transition-colors focus-within:border-primary/35 focus-within:ring-2 focus-within:ring-primary/15">
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
                        <Bike className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold leading-none">{t('posPaymentDeliveryApp') || '배달앱'}</p>
                      {splitFlowForInputs &&
                        splitDraftAssignedRef.current?.target === 'delivery_app' &&
                        splitDraftBadgeText && (
                          <p className="mt-1 text-[11px] font-semibold text-primary">{splitDraftBadgeText}</p>
                        )}
                        <button
                          type="button"
                          className="mt-1 text-left text-[11px] font-medium text-primary hover:underline"
                          onClick={() =>
                            activeDutchSplitFlow ? addDutchAmountOnly('delivery_app', { replaceCurrentDraft: true }) : moveAllAmountTo('delivery_app')
                          }
                        >
                          {tr('posPayAllToThisMethod', '이 수단으로 전액')}
                        </button>
                      </div>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2 sm:items-end">
                      <div className="grid gap-1.5">
                        <Label className="text-xs text-muted-foreground">{t('posDeliveryPaymentChannel') || '채널'}</Label>
                        <Select
                          value={deliveryPaymentChannel}
                          onValueChange={(v) => setDeliveryPaymentChannel(v as 'grab' | 'lineman' | 'shopee')}
                        >
                          <SelectTrigger className="h-11 rounded-xl">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="grab">{t('posDeliveryPayGrab') || 'Grab'}</SelectItem>
                            <SelectItem value="lineman">{t('posDeliveryPayLineman') || 'Line Man'}</SelectItem>
                            <SelectItem value="shopee">{t('posDeliveryPayShopeeFood') || 'Shopee Food'}</SelectItem>
                          </SelectContent>
                        </Select>
                        {orderType === 'dine-in' && (
                          <p className="text-[11px] leading-snug text-muted-foreground">
                            {t('posDeliveryTableAppPayHint') ||
                              '테이블 결제에서 배달앱을 선택하면 주문은 자동으로 Dine in으로 인식됩니다. 채널은 Grab/Line Man/Shopee 중에서 선택하세요.'}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <Input
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          value={payDeliveryApp}
                          {...bindPaymentAmountInputFocus()}
                          onChange={(e) => handlePaymentBahtInputChange(e, setPayDeliveryApp)}
                          className="h-12 flex-1 rounded-xl border-border/80 text-right text-lg font-semibold tabular-nums tracking-tight"
                        />
                        <span className="w-4 shrink-0 text-sm font-medium text-muted-foreground">฿</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activePaymentTab === 'other' && (
                <Collapsible open={showSplit ? true : showOtherPayments} onOpenChange={(v) => { if (!showSplit) setShowOtherPayments(v) }}>
                  <CollapsibleTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-11 w-full justify-between rounded-xl border-dashed px-3 text-sm font-semibold"
                      type="button"
                    >
                      <span className="flex items-center gap-2">
                        <Wallet className="h-4 w-4 text-primary" />
                        {t('posPaymentOther') || '기타'} · {tr('posPaymentOtherExpand', '세부 수단')}
                        {splitFlowForInputs &&
                          splitDraftAssignedRef.current &&
                          isWalletMoveTarget(splitDraftAssignedRef.current.target) &&
                          splitDraftBadgeText && (
                            <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                              {splitDraftBadgeText}
                            </span>
                          )}
                      </span>
                      {showSplit ? <ChevronUp className="w-4 h-4" /> : (showOtherPayments ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />)}
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="grid gap-2 border-l-2 border-primary/20 pl-3 pt-3">
                    {splitFlowForInputs &&
                      splitDraftAssignedRef.current &&
                      isWalletMoveTarget(splitDraftAssignedRef.current.target) &&
                      splitDraftBadgeText && (
                        <p className="mb-1 text-[11px] font-semibold text-primary">
                          {splitDraftBadgeText}
                        </p>
                      )}
                    {useAdminPaymentLines && (
                      <p className="text-[10px] leading-snug text-muted-foreground -mt-1 mb-1">
                        {tr(
                          'posPaymentAdminLinesHint',
                          '항목은 관리자 › POS 설정 › 결제 관리에서 편집합니다. (QR·모바일·기타 분류)'
                        )}
                      </p>
                    )}
                    {useAdminPaymentLines &&
                      adminPaymentLines.map((item, idx) => {
                        const prev = adminPaymentLines[idx - 1]
                        const showCatHead = !prev || prev.category !== item.category
                        return (
                          <Fragment key={item.id}>
                            {showCatHead && (
                              <p className="text-[11px] font-semibold text-muted-foreground pt-1">
                                {item.category === 'qr'
                                  ? tr('posPaymentAdminQrSection', 'QR · 모바일')
                                  : tr('posPaymentAdminOtherSection', '기타')}
                              </p>
                            )}
                            <div className="flex flex-col gap-2 rounded-2xl border border-border/60 bg-muted/20 p-3 sm:flex-row sm:items-center">
                              <div className="flex min-w-0 flex-1 items-start justify-between gap-2 sm:items-center">
                                <div className="min-w-0 shrink">
                                  <button
                                    type="button"
                                    className="min-w-0 shrink text-left text-sm font-medium hover:underline"
                                    onClick={() =>
                                      activeDutchSplitFlow
                                        ? addDutchAmountToAdminLine(item.id)
                                        : applyFullAmountToSingleAdminLine(item.id)
                                    }
                                  >
                                    {item.name}
                                  </button>
                                </div>
                                {activeDutchSplitFlow && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    className="h-8 shrink-0 px-2 text-xs"
                                    onClick={() => addDutchAmountToAdminLine(item.id)}
                                  >
                                    +{formatBahtWhole(displayedSplitTargetAmount)}
                                  </Button>
                                )}
                              </div>
                              <div className="flex items-center gap-2 sm:max-w-[12rem]">
                                <Input
                                  type="text"
                                  inputMode="decimal"
                                  autoComplete="off"
                                  value={payAdminLineAmounts[item.id] ?? '0'}
                                  {...bindPaymentAmountInputFocus()}
                                  onChange={(e) =>
                                    handlePaymentBahtInputChange(e, (formatted) =>
                                      setPayAdminLineAmounts((prev) => ({
                                        ...prev,
                                        [item.id]: formatted,
                                      }))
                                    )
                                  }
                                  className="h-11 flex-1 rounded-xl text-right text-base font-semibold tabular-nums"
                                />
                                <span className="w-4 shrink-0 text-xs font-medium text-muted-foreground">฿</span>
                              </div>
                            </div>
                          </Fragment>
                        )
                      })}
                    {!useAdminPaymentLines &&
                      [
                        { value: payTrueMoney, set: setPayTrueMoney, labelKey: 'posPaymentTrueMoney', moveKey: 'truemoney' as const },
                        { value: payWeChat, set: setPayWeChat, labelKey: 'posPaymentWeChat', moveKey: 'wechat' as const },
                        { value: payAlipay, set: setPayAlipay, labelKey: 'posPaymentAlipay', moveKey: 'alipay' as const },
                        { value: payUnionPay, set: setPayUnionPay, labelKey: 'posPaymentUnionPay', moveKey: 'unionpay' as const },
                        { value: payLinePay, set: setPayLinePay, labelKey: 'posPaymentLinePay', moveKey: 'linepay' as const },
                        { value: payShopeePay, set: setPayShopeePay, labelKey: 'posPaymentShopeePay', moveKey: 'shopeepay' as const },
                        { value: payOther, set: setPayOther, labelKey: 'posPaymentOtherEtc', moveKey: 'other' as const },
                      ].map(({ value, set, labelKey, moveKey }) => (
                        <div key={labelKey} className="flex flex-col gap-2 rounded-2xl border border-border/60 bg-muted/20 p-3 sm:flex-row sm:items-center">
                          <div className="flex min-w-0 flex-1 items-start justify-between gap-2 sm:items-center">
                            <div className="min-w-0 shrink">
                              <button
                                type="button"
                                className="min-w-0 shrink text-left text-sm font-medium hover:underline"
                                onClick={() =>
                                  activeDutchSplitFlow ? addDutchAmountOnly(moveKey, { replaceCurrentDraft: true }) : moveAllAmountTo(moveKey)
                                }
                              >
                                {t(labelKey)}
                              </button>
                              {splitFlowForInputs &&
                                splitDraftAssignedRef.current?.target === moveKey &&
                                splitDraftBadgeText && (
                                  <p className="mt-1 text-[11px] font-semibold text-primary">{splitDraftBadgeText}</p>
                                )}
                            </div>
                            {splitFlowForInputs && (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                className="h-8 shrink-0 px-2 text-xs"
                                onClick={() => addDutchAmountOnly(moveKey)}
                              >
                                +{formatBahtWhole(displayedSplitTargetAmount)}
                              </Button>
                            )}
                          </div>
                          <div className="flex items-center gap-2 sm:max-w-[12rem]">
                            <Input
                              type="text"
                              inputMode="decimal"
                              autoComplete="off"
                              value={value}
                              {...bindPaymentAmountInputFocus()}
                              onChange={(e) => handlePaymentBahtInputChange(e, set)}
                              className="h-11 flex-1 rounded-xl text-right text-base font-semibold tabular-nums"
                            />
                            <span className="w-4 shrink-0 text-xs font-medium text-muted-foreground">฿</span>
                          </div>
                        </div>
                      ))}
                  </CollapsibleContent>
                </Collapsible>
              )}
            </div>

            <CartPanelTaxInvoiceSection
              showTaxInvoiceDetails={showTaxInvoiceDetails}
              onShowTaxInvoiceDetailsChange={setShowTaxInvoiceDetails}
              needTaxInvoice={needTaxInvoice}
              onNeedTaxInvoiceChange={(next) => {
                setNeedTaxInvoice(next)
                if (next) setShowTaxInvoiceDetails(true)
              }}
              invoiceCustomerType={invoiceCustomerType}
              onInvoiceCustomerTypeChange={setInvoiceCustomerType}
              taxSearchField={taxSearchField}
              onTaxSearchFieldChange={setTaxSearchField}
              taxSearchKeyword={taxSearchKeyword}
              onTaxSearchKeywordChange={setTaxSearchKeyword}
              onTaxProfileSearch={() => void handleTaxProfileSearch()}
              taxSearchMessage={taxSearchMessage}
              isMemberOrder={isMemberOrder}
              taxMemberNo={taxMemberNo}
              onTaxMemberNoChange={setTaxMemberNo}
              taxName={taxName}
              onTaxNameChange={setTaxName}
              taxId={taxId}
              onTaxIdChange={setTaxId}
              taxBranchNo={taxBranchNo}
              onTaxBranchNoChange={setTaxBranchNo}
              taxBranchRequired={taxBranchRequired}
              taxPhone={taxPhone}
              onTaxPhoneChange={setTaxPhone}
              taxEmail={taxEmail}
              onTaxEmailChange={setTaxEmail}
              taxAddress={taxAddress}
              onTaxAddressChange={setTaxAddress}
              taxInvoiceInvalid={taxInvoiceInvalid}
              taxInvoiceValidationErrors={taxInvoiceValidationErrors}
              t={t}
            />

            {/* Dutch Pay - 가로 compact, 터치 44px */}
            <Collapsible
              open={showSplit}
              onOpenChange={(open) => {
                if (splitLockedRef.current || splitStepBusyRef.current) return
                setShowSplit(open)
                if (open) {
                  const count = Math.max(1, Number(splitCount) || 1)
                  setSplitCollabJoinByPerson(padSplitPersonFlags([], count, true))
                  const ids = padSplitPersonIds([], count)
                  ids[0] = selectedMemberId
                  setSplitMemberIdByPerson(ids)
                  setMenuSplitTargetPerson(0)
                  setAmountSplitTargetPerson(0)
                }
              }}
            >
              <div className="w-full rounded-2xl border border-violet-500/25 bg-gradient-to-br from-violet-50/90 to-card p-3 shadow-sm dark:from-violet-950/30 dark:to-card">
                <CollapsibleTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-auto min-h-11 w-full justify-between rounded-xl px-2 py-2"
                    data-tour="pos-tour-dutch-pay-toggle"
                  >
                    <span className="flex items-center gap-2">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-violet-500/15 text-violet-700 dark:text-violet-300">
                        <Users className="h-5 w-5 shrink-0" />
                      </div>
                      <span className="text-left font-semibold">{tr('posDutchPayTitle', '더치페이')}</span>
                    </span>
                    {showSplit ? <ChevronUp className="h-5 w-5 text-muted-foreground shrink-0" /> : <ChevronDown className="h-5 w-5 text-muted-foreground shrink-0" />}
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent className="flex w-full flex-col gap-2 pt-3">
                  <div
                    className="flex w-full flex-nowrap items-center gap-2"
                    data-tour="pos-tour-dutch-mode-row"
                  >
                    <div className="flex shrink-0 items-center gap-2">
                      <Button
                      type="button"
                      size="sm"
                      variant={splitMode === 'amount' ? 'default' : 'outline'}
                      className="h-9 shrink-0"
                      data-tour="pos-tour-dutch-mode-amount"
                      disabled={splitSessionLocked || splitStepInFlight != null}
                      onClick={() => {
                        setSplitMode('amount')
                      }}
                    >
                      {tr('posDutchSplitModeAmount', '금액 기준')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={splitMode === 'menu' ? 'default' : 'outline'}
                      className="h-9 shrink-0"
                      data-tour="pos-tour-dutch-mode-menu"
                      disabled={splitSessionLocked || splitStepInFlight != null}
                      onClick={() => {
                        setSplitMode('menu')
                      }}
                    >
                      {tr('posDutchSplitModeMenu', '메뉴 기준')}
                    </Button>
                    </div>
                    <div
                      className="ml-auto flex shrink-0 items-center gap-2 rounded-lg border-2 border-violet-500/35 bg-violet-100/70 px-2.5 py-1 shadow-sm dark:border-violet-500/30 dark:bg-violet-950/50"
                      data-tour="pos-tour-dutch-split-count-row"
                    >
                      <span className="text-sm font-semibold text-violet-900 dark:text-violet-100">
                        {tr('posSplitPeople', '인원')}
                      </span>
                      <Input
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        value={splitCountDraft ?? String(splitCount)}
                        disabled={splitSessionLocked || splitStepInFlight != null}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/\D/g, '').slice(0, 2)
                          setSplitCountDraft(raw)
                          if (raw !== '') {
                            setSplitCount(Math.max(1, Math.min(99, parseInt(raw, 10))))
                          }
                        }}
                        onBlur={() => {
                          const raw = splitCountDraft ?? String(splitCount)
                          const n =
                            raw === '' ? 1 : Math.max(1, Math.min(99, parseInt(raw, 10) || 1))
                          setSplitCount(n)
                          setSplitCountDraft(null)
                        }}
                        className="h-9 w-14 rounded-lg border-violet-400/50 bg-background text-center text-base font-bold tabular-nums shrink-0 dark:border-violet-600/50"
                        data-tour="pos-tour-dutch-split-count"
                      />
                    </div>
                  </div>
                  <div
                    className="flex w-full flex-nowrap items-center gap-2 overflow-x-auto rounded-xl border border-violet-400/20 bg-violet-50/30 px-2 py-2 dark:bg-violet-950/15"
                    data-tour="pos-tour-dutch-progress-row"
                  >
                    <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-primary/5 px-2 py-2 min-h-11">
                      <span className="text-xs text-muted-foreground">
                        {splitMode === 'menu'
                          ? tr('posCurrentPersonAmount', '현재 인원 금액')
                          : tr('posPerPersonAmount', '1인 금액')}
                      </span>
                      <span className="text-base font-bold tabular-nums">
                        {formatBahtWhole(displayedSplitTargetAmount)}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-primary/5 px-2 py-2 min-h-11 text-sm">
                      <span className="text-muted-foreground">{tr('posProgress', '진행')}</span>
                      <span className="font-bold tabular-nums">
                        {splitSettledPersonCount}/{Math.max(1, splitCount)}
                        {tr('posPeopleUnit', '명')}
                      </span>
                    </div>
                    <div className="ml-auto flex min-w-0 shrink-0 flex-col items-end justify-center whitespace-nowrap rounded-lg border-2 border-primary/40 bg-primary/10 px-3 py-1.5">
                      <span className="text-[10px] font-medium text-primary/80">
                        {tr('posPaymentRemaining', '남은 금액')}
                        {showSplit
                          ? ` · ${tr('posSplitGuestLabel', '{n}명').replace(
                              '{n}',
                              String(
                                (splitMode === 'menu'
                                  ? menuSplitTargetPersonIndex
                                  : amountSplitTargetPersonIndex) + 1
                              )
                            )}`
                          : ''}
                      </span>
                      <span className="text-xl font-bold tabular-nums leading-none text-primary">
                        {formatBahtWhole(displayedSplitTargetRemaining)}
                      </span>
                      <span className="text-[11px] tabular-nums text-muted-foreground">
                        {tr('posSplitPaidTotalProgress', '결제 입력')}{' '}
                        {formatBahtWhole(showSplit ? displayPaymentSum : paymentSum)}/
                        {formatBahtWhole(total)}
                      </span>
                    </div>
                  </div>
                  {splitMode === 'amount' && (
                    <div
                      className="w-full space-y-2 rounded-xl border border-violet-400/25 bg-violet-50/40 p-2.5 dark:bg-violet-900/10"
                      data-tour="pos-tour-dutch-amount-panel"
                    >
                      <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto text-[10px]">
                        <span className="shrink-0 rounded bg-violet-100 px-1.5 py-0.5 font-semibold text-violet-800 dark:bg-violet-900/40 dark:text-violet-200">
                          {tr('posAmountSplitStepPerson', '① 손님')}
                        </span>
                        <span className="shrink-0 rounded bg-violet-100/70 px-1.5 py-0.5 font-semibold text-violet-800 dark:bg-violet-900/30 dark:text-violet-200">
                          {tr('posAmountSplitStepAmount', '② 금액')}
                        </span>
                        <span className="shrink-0 rounded bg-violet-100/50 px-1.5 py-0.5 font-semibold text-violet-700 dark:bg-violet-900/20 dark:text-violet-300">
                          {tr('posAmountSplitStepPay', '③ 일부 결제')}
                        </span>
                      </div>
                      <div
                        className="rounded-xl border-2 border-violet-500/45 bg-gradient-to-b from-violet-100/95 to-background p-2.5 shadow-md ring-2 ring-violet-500/15 dark:from-violet-950/55 dark:to-card"
                        data-tour="pos-tour-dutch-guest-pick"
                      >
                        <div className="mb-2 flex flex-nowrap items-center justify-between gap-2 border-b border-violet-400/25 pb-2">
                          <span className="text-sm font-bold tracking-tight text-violet-900 dark:text-violet-50">
                            {tr('posDutchGuestPickSection', '손님 선택')}
                          </span>
                          <span className="shrink-0 text-[10px] font-semibold tabular-nums text-muted-foreground">
                            {tr('posAmountSplitActivePerson', '결제 대상')}{' '}
                            {tr('posSplitGuestLabel', '{n}명').replace(
                              '{n}',
                              String(amountSplitTargetPersonIndex + 1)
                            )}{' '}
                            ·{' '}
                            {tr('posAmountSplitPersonsPaidProgress', '인원 결제 완료 {done}/{total}')
                              .replace('{done}', String(amountSplitPaidPersonCount))
                              .replace('{total}', String(Math.max(1, splitCount)))}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                        {amountSplitPersonStatuses.map((person) => {
                          const { idx, due, paid, isPaid, isPayTarget } = person
                          return (
                            <div
                              key={`amount-split-person-${idx}`}
                              className={cn(
                                'min-w-0 overflow-hidden rounded-xl border-2 px-2.5 py-2 text-xs transition-shadow',
                                isPaid
                                  ? 'border-emerald-500/60 bg-emerald-50/80 shadow-sm dark:bg-emerald-950/35'
                                  : isPayTarget
                                    ? 'border-primary bg-primary/10 shadow-md ring-2 ring-primary/35'
                                    : 'border-border/80 bg-card'
                              )}
                            >
                              <div className="mb-1.5 flex flex-wrap items-center gap-1">
                                <span className="text-sm font-bold whitespace-nowrap">
                                  {tr('posSplitGuestLabel', '{n}명').replace('{n}', String(idx + 1))}
                                </span>
                                {isPaid && (
                                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                                    <CheckCircle2 className="h-3 w-3 shrink-0" />
                                    {tr('posMenuPersonPaidBadge', '결제 완료')}
                                  </span>
                                )}
                                {isPayTarget && !isPaid && (
                                  <span className="inline-flex shrink-0 items-center rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold leading-none text-primary-foreground">
                                    {tr('posAmountSplitActivePerson', '결제 대상')}
                                  </span>
                                )}
                              </div>
                              {renderSplitGuestAmountRows(due, paid, 'posSplitCardShare', '분담', isPaid)}
                              {appliedCollab ? (
                                <label className="mt-1 flex items-center gap-1 text-[10px] font-medium text-violet-800 dark:text-violet-200">
                                  <input
                                    type="checkbox"
                                    className="h-3.5 w-3.5 accent-violet-700"
                                    checked={padSplitPersonFlags(splitCollabJoinByPerson, splitCount, true)[idx] !== false}
                                    onChange={(e) => {
                                      setSplitCollabJoinByPerson((prev) => {
                                        const next = padSplitPersonFlags(prev, Math.max(1, splitCount), true)
                                        next[idx] = e.target.checked
                                        return next
                                      })
                                    }}
                                  />
                                  {tr('posSplitCollabJoin', 'เข้าร่วม')}
                                </label>
                              ) : null}
                              {memberMap[padSplitPersonIds(splitMemberIdByPerson, splitCount)[idx] || '']?.memberNo ? (
                                <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
                                  {memberMap[padSplitPersonIds(splitMemberIdByPerson, splitCount)[idx] || '']?.memberNo}
                                </p>
                              ) : null}
                              <Button
                                type="button"
                                size="sm"
                                variant={isPayTarget ? 'default' : 'outline'}
                                className="mt-1.5 h-9 w-full text-xs font-semibold"
                              onClick={() => selectAmountSplitTargetPerson(idx)}
                              disabled={isPaid}
                            >
                              {isPaid
                                ? tr('posMenuPersonPaidBadge', '결제 완료')
                                : tr('posSelectPayTarget', '결제하기')}
                            </Button>
                            </div>
                          )
                        })}
                        </div>
                      </div>
                    </div>
                  )}
                  {splitMode === 'menu' && (
                    <div
                      ref={dutchMenuPanelRef}
                      className="w-full space-y-2 rounded-xl border border-violet-400/25 bg-violet-50/40 p-2.5 dark:bg-violet-900/10"
                      data-tour="pos-tour-dutch-menu-panel"
                    >
                      <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto text-[10px]">
                        <span className="shrink-0 rounded bg-violet-100 px-1.5 py-0.5 font-semibold text-violet-800 dark:bg-violet-900/40 dark:text-violet-200">
                          {tr('posMenuSplitStepMenu', '① 메뉴')}
                        </span>
                        <span className="shrink-0 rounded bg-violet-100/70 px-1.5 py-0.5 font-semibold text-violet-800 dark:bg-violet-900/30 dark:text-violet-200">
                          {tr('posMenuSplitStepPerson', '② 손님')}
                        </span>
                        <span className="shrink-0 rounded bg-violet-100/50 px-1.5 py-0.5 font-semibold text-violet-700 dark:bg-violet-900/20 dark:text-violet-300">
                          {tr('posMenuSplitStepPay', '③ 일부 결제')}
                        </span>
                        {menuSplitPendingQtyTotal > 0.009 && (
                          <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">
                            {tr('posMenuSplitPickingQty', '선택 중')}: {formatPosQtyCompact(menuSplitPendingQtyTotal)}
                          </span>
                        )}
                        <span className="shrink-0 text-muted-foreground">
                          {tr('posUnassignedQty', '미배정')}: {formatPosQtyCompact(menuSplitUnassignedQty)}
                        </span>
                      </div>
                      <div className="max-h-44 space-y-1.5 overflow-y-auto rounded-lg border border-border/70 bg-card p-2">
                        {menuSplitItemStatuses.map((line) => {
                          const { item, qtyTotal, pendingQty, assigned, unassigned, holders, settled, awaitingPay, selecting } =
                            line
                          return (
                            <div
                              key={`split-item-${item.id}`}
                              className={cn(
                                'rounded-md border px-2 py-1.5',
                                settled
                                  ? 'border-emerald-500/55 bg-emerald-50/70 dark:border-emerald-500/40 dark:bg-emerald-950/30'
                                  : awaitingPay
                                    ? 'border-amber-500/45 bg-amber-50/50 dark:border-amber-500/35 dark:bg-amber-950/25'
                                    : selecting
                                      ? 'border-primary/45 bg-primary/5'
                                      : 'border-border/60 bg-card'
                              )}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <p
                                      className={cn(
                                        'truncate text-xs font-medium',
                                        settled && 'text-emerald-900 dark:text-emerald-100'
                                      )}
                                    >
                                      {trMenuLine(item.name)}
                                    </p>
                                    {settled && (
                                      <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                        <CheckCircle2 className="h-3 w-3 shrink-0" />
                                        {tr('posMenuItemSettledBadge', '결제 완료')}
                                      </span>
                                    )}
                                    {!settled && awaitingPay && (
                                      <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                        <Clock3 className="h-3 w-3 shrink-0" />
                                        {tr('posMenuItemAwaitingPayBadge', '결제 대기')}
                                      </span>
                                    )}
                                    {!settled && selecting && (
                                      <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold text-primary-foreground">
                                        {tr('posMenuItemSelectingBadge', '선택 중')}
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                                    {tr('qty', '수량')}: {formatPosQtyCompact(qtyTotal)}
                                    {assigned > 0.009 ? (
                                      <>
                                        {' '}
                                        · {tr('posAssignedQty', '배정')}: {formatPosQtyCompact(assigned)}
                                      </>
                                    ) : null}
                                    {unassigned > 0.009 ? (
                                      <>
                                        {' '}
                                        · {tr('posUnassignedShort', '미배정')}: {formatPosQtyCompact(unassigned)}
                                      </>
                                    ) : null}
                                  </p>
                                  {holders.length > 0 && (
                                    <div className="mt-1 flex flex-wrap gap-1">
                                      {holders.map((h) => {
                                        const holderPaid =
                                          Math.max(0, Number(menuSplitDueByPerson[h.idx] || 0)) > 0.009 &&
                                          Math.max(0, Number(menuSplitRemainingByPerson[h.idx] || 0)) <= 0.009
                                        return (
                                          <button
                                            key={`holder-${item.id}-${h.idx}`}
                                            type="button"
                                            disabled={holderPaid}
                                            onClick={() => selectMenuSplitTargetPerson(h.idx)}
                                            className={cn(
                                              'inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums transition-colors',
                                              holderPaid
                                                ? 'cursor-default bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-100'
                                                : 'bg-amber-100 text-amber-900 hover:bg-amber-200 dark:bg-amber-900/40 dark:text-amber-100 dark:hover:bg-amber-900/60',
                                              !holderPaid &&
                                                h.idx === menuSplitTargetPersonIndex &&
                                                menuSplitPendingQtyTotal <= 0.009 &&
                                                'ring-2 ring-primary ring-offset-1'
                                            )}
                                          >
                                            {holderPaid ? (
                                              <CheckCircle2 className="h-2.5 w-2.5 shrink-0" />
                                            ) : null}
                                            {tr('posMenuAssignedToPerson', '{n}명')
                                              .replace('{n}', String(h.idx + 1))}{' '}
                                            ×{formatPosQtyCompact(h.qty)}
                                          </button>
                                        )
                                      })}
                                    </div>
                                  )}
                                </div>
                                {!settled && awaitingPay && unassigned <= 0.009 ? (
                                  <p className="max-w-[7rem] shrink-0 text-right text-[10px] font-medium leading-tight text-muted-foreground">
                                    {tr('posMenuItemTapGuestToPay', '아래 손님에서 결제')}
                                  </p>
                                ) : !settled ? (
                                  <div className="flex shrink-0 items-center gap-1">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      className="h-7 w-7 p-0"
                                      onClick={() => adjustMenuSplitPendingQty(item.id, -1)}
                                      disabled={pendingQty <= 0}
                                    >
                                      <Minus className="h-3.5 w-3.5" />
                                    </Button>
                                    <span
                                      className={cn(
                                        'w-8 text-center text-xs font-semibold tabular-nums',
                                        pendingQty > 0 ? 'text-primary' : ''
                                      )}
                                    >
                                      {formatPosQtyCompact(pendingQty)}
                                    </span>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      className="h-7 w-7 p-0"
                                      onClick={() => adjustMenuSplitPendingQty(item.id, 1)}
                                      disabled={unassigned <= 0}
                                    >
                                      <Plus className="h-3.5 w-3.5" />
                                    </Button>
                                  </div>
                                ) : (
                                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                )}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                      <div
                        className="rounded-xl border-2 border-violet-500/45 bg-gradient-to-b from-violet-100/95 to-background p-2.5 shadow-md ring-2 ring-violet-500/15 dark:from-violet-950/55 dark:to-card"
                        data-tour="pos-tour-dutch-guest-pick"
                      >
                        <div className="mb-2 flex flex-nowrap items-center justify-between gap-2 border-b border-violet-400/25 pb-2">
                          <span className="text-sm font-bold tracking-tight text-violet-900 dark:text-violet-50">
                            {tr('posDutchGuestPickSection', '손님 선택')}
                          </span>
                          <span className="min-w-0 max-w-[58%] truncate text-right text-[10px] font-semibold tabular-nums text-muted-foreground">
                            {menuSplitPendingQtyTotal > 0.009
                              ? `${tr('posMenuSplitPickingQty', '선택 중')} · ${formatBahtWhole(menuSplitPendingAmount)}`
                              : `${tr('posMenuSplitActivePerson', '결제 대상')} · ${tr('posSplitGuestLabel', '{n}명').replace(
                                  '{n}',
                                  String(menuSplitTargetPersonIndex + 1)
                                )}`}
                            {cartItems.length > 0
                              ? ` · ${tr('posMenuSplitItemsPaidProgress', '메뉴 {done}/{total}')
                                  .replace('{done}', String(menuSplitSettledItemCount))
                                  .replace('{total}', String(cartItems.length))}`
                              : ''}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                        {Array.from({ length: Math.max(1, splitCount) }).map((_, idx) => {
                          const menuDue = Math.max(0, Number(menuSplitDueByPerson[idx] || 0))
                          const menuRemaining = Math.max(0, Number(menuSplitRemainingByPerson[idx] || 0))
                          const isMenuPaid = menuDue > 0.009 && menuRemaining <= 0.009
                          const isMenuPayTarget =
                            menuSplitPendingQtyTotal <= 0.009 &&
                            idx === menuSplitTargetPersonIndex &&
                            menuRemaining > 0.009
                          const canAssignPending = menuSplitPendingQtyTotal > 0.009
                          const canSelectForPay =
                            !canAssignPending && menuDue > 0.009 && menuRemaining > 0.009
                          return (
                          <div
                            key={`split-person-${idx}`}
                            className={cn(
                              'min-w-0 overflow-hidden rounded-xl border-2 px-2.5 py-2 text-xs transition-shadow',
                              isMenuPaid
                                ? 'border-emerald-500/60 bg-emerald-50/80 shadow-sm dark:bg-emerald-950/35'
                                : isMenuPayTarget
                                  ? 'border-primary bg-primary/10 shadow-md ring-2 ring-primary/35'
                                  : 'border-border/80 bg-card'
                            )}
                          >
                            <div className="mb-1.5 flex flex-wrap items-center gap-1">
                              <span className="text-sm font-bold whitespace-nowrap">
                                {tr('posSplitGuestLabel', '{n}명').replace('{n}', String(idx + 1))}
                              </span>
                              {isMenuPaid && (
                                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                                  <CheckCircle2 className="h-3 w-3 shrink-0" />
                                  {tr('posMenuPersonPaidBadge', '결제 완료')}
                                </span>
                              )}
                              {isMenuPayTarget && !isMenuPaid && menuDue > 0.009 && (
                                <span className="inline-flex shrink-0 items-center rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold leading-none text-primary-foreground">
                                  {tr('posAmountSplitActivePerson', '결제 대상')}
                                </span>
                              )}
                            </div>
                            {renderSplitGuestAmountRows(
                              Math.max(0, Number(menuSplitDueByPerson[idx] || 0)),
                              menuSplitPaidByPerson[idx] || 0,
                              'posSplitCardAssign',
                              '배정',
                              isMenuPaid
                            )}
                              {appliedCollab ? (
                                <label className="mt-1 flex items-center gap-1 text-[10px] font-medium text-violet-800 dark:text-violet-200">
                                  <input
                                    type="checkbox"
                                    className="h-3.5 w-3.5 accent-violet-700"
                                    checked={padSplitPersonFlags(splitCollabJoinByPerson, splitCount, true)[idx] !== false}
                                    onChange={(e) => {
                                      setSplitCollabJoinByPerson((prev) => {
                                        const next = padSplitPersonFlags(prev, Math.max(1, splitCount), true)
                                        next[idx] = e.target.checked
                                        return next
                                      })
                                    }}
                                  />
                                  {tr('posSplitCollabJoin', 'เข้าร่วม')}
                                </label>
                              ) : null}
                              {memberMap[padSplitPersonIds(splitMemberIdByPerson, splitCount)[idx] || '']?.memberNo ? (
                                <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
                                  {memberMap[padSplitPersonIds(splitMemberIdByPerson, splitCount)[idx] || '']?.memberNo}
                                </p>
                              ) : null}
                            <Button
                              type="button"
                              size="sm"
                              variant={
                                canAssignPending || isMenuPayTarget ? 'default' : 'outline'
                              }
                              className="mt-1.5 h-9 w-full text-xs font-semibold"
                              onClick={() =>
                                canAssignPending
                                  ? commitMenuPendingToPerson(idx)
                                  : selectMenuSplitTargetPerson(idx)
                              }
                              disabled={isMenuPaid || (!canAssignPending && !canSelectForPay)}
                            >
                              {canAssignPending
                                ? tr('posSelectAssignTarget', '선택 후 결제')
                                : tr('posSelectPayTarget', '결제하기')}
                            </Button>
                          </div>
                          )
                        })}
                        </div>
                      </div>
                    </div>
                  )}
                </CollapsibleContent>
              </div>
            </Collapsible>

            {orderType === 'dine-in' && (
              <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-border/60 bg-muted/30 px-4 py-3 text-sm select-none">
                <input
                  type="checkbox"
                  checked={isPrepaid}
                  onChange={(e) => setIsPrepaid(e.target.checked)}
                  className="h-4 w-4 rounded border-input"
                />
                <span className="font-medium">{tr('posPrepaidKeepTable', '선불 (결제 후 테이블 유지)')}</span>
              </label>
            )}
            {!selectedMemberId && (
              <div className="flex gap-2">
                <Input
                  value={checkoutDepositPhone}
                  onChange={(e) => setCheckoutDepositPhone(e.target.value)}
                  placeholder={tr('posDepositHistoryPhonePh', '예약금 전화')}
                  className="h-9"
                  inputMode="tel"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-9 shrink-0"
                  disabled={checkoutDepositPhone.replace(/\D/g, '').length < 8}
                  onClick={() => {
                    void getPosDepositHistory({
                      storeCode: currentStoreId,
                      phone: checkoutDepositPhone,
                      limit: 20,
                    }).then((res) => {
                      setCheckoutDepositAmt(Math.max(0, Number(res.heldBalance) || 0))
                    })
                  }}
                >
                  {tr('posDepositHistorySearch', '조회')}
                </Button>
              </div>
            )}
            {checkoutDepositAmt > 0.005 && (
              <div className="rounded-xl border border-amber-300/50 bg-amber-50 px-4 py-2 text-sm dark:border-amber-700/40 dark:bg-amber-950/30">
                <div className="flex justify-between gap-2">
                  <span>{tr('posDepositApplied', 'มัดจำ 차감')}</span>
                  <span className="tabular-nums font-semibold">-{formatBahtNum(checkoutDepositAmt)} ฿</span>
                </div>
                <div className="flex justify-between gap-2 font-bold">
                  <span>{tr('posDepositCollectable', '받을 금액')}</span>
                  <span className="tabular-nums">{formatBahtNum(collectableDue)} ฿</span>
                </div>
              </div>
            )}
            {checkoutPrepaidQrAmt > 0.005 && (
              <div className="rounded-xl border border-sky-300/60 bg-sky-50 px-4 py-2 text-sm dark:border-sky-700/40 dark:bg-sky-950/30">
                <div className="flex justify-between gap-2">
                  <span>{tOr(tDefault, 'qrTableSessionPaidQr', 'QR 입금')}</span>
                  <span className="tabular-nums font-semibold">-{formatBahtNum(checkoutPrepaidQrAmt)} ฿</span>
                </div>
                <div className="flex justify-between gap-2 font-bold">
                  <span>{tr('posDepositCollectable', '받을 금액')}</span>
                  <span className="tabular-nums">{formatBahtNum(collectableDue)} ฿</span>
                </div>
              </div>
            )}
            <div
              className={cn(
                'space-y-2 rounded-2xl border px-4 py-3 shadow-sm',
                paymentSumMatch
                  ? 'border-emerald-500/30 bg-emerald-500/[0.07] text-emerald-900 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-100'
                  : 'border-amber-500/35 bg-amber-500/[0.08] text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-50'
              )}
              data-tour="pos-tour-dutch-payment-sum-box"
            >
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="font-semibold">{t('posPaymentSum') || '입력 합계'}</span>
                <span className="tabular-nums text-base font-bold">
                  {formatBahtNum(paymentEnteredSum)} ฿{' '}
                  <span className="text-muted-foreground font-medium">/</span>{' '}
                  {formatBahtNum(total)} ฿
                </span>
              </div>
              {total > 0 && (
                <div className="h-2 overflow-hidden rounded-full bg-background/60 dark:bg-background/20">
                  <div
                    className={cn(
                      'h-full rounded-full transition-all duration-300',
                      paymentSumMatch ? 'bg-emerald-500' : 'bg-amber-500'
                    )}
                    style={{ width: `${Math.min(100, (displayPaymentSum / total) * 100)}%` }}
                  />
                </div>
              )}
              {!paymentSumMatch && collectableDue > 0 && (
                <p className="text-xs font-medium text-amber-800 dark:text-amber-200">
                  {tr('posPaymentRemaining', '남은 금액')}:{' '}
                  {`${formatBahtNum(Math.max(0, collectableDue - paymentEnteredSum))} ฿`}
                </p>
              )}
            </div>
            {!paymentSumMatch && (
              <p className="text-center text-xs text-amber-700 dark:text-amber-400">{t('posPaymentSumMismatch') || '결제 합계가 주문 금액과 일치해야 합니다.'}</p>
            )}
            </div>

            <DialogFooter className="shrink-0 flex-col gap-2 border-t border-border/60 bg-card/95 px-5 py-4 backdrop-blur-md supports-[backdrop-filter]:bg-card/85 sm:flex-row sm:flex-wrap sm:justify-end sm:gap-3">
              {splitStepInFlight && (
                <div className="flex w-full items-center justify-between gap-3 rounded-xl border border-violet-500/40 bg-violet-500/10 px-3 py-2 text-sm font-medium text-violet-900 dark:text-violet-100 sm:basis-full">
                  <span className="flex items-center gap-2">
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                    {splitStepInFlight === 'qr'
                      ? tr('posSplitStepWaitingQr', 'QR 결제 대기 중 — 손님이 스캔하면 자동으로 다음 손님으로 넘어갑니다.')
                      : tr('posSplitStepWaitingCard', '카드 단말기에서 결제를 진행해 주세요.')}
                  </span>
                  {splitStepInFlight === 'qr' && onSplitStepCancelQr && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="shrink-0"
                      onClick={() => onSplitStepCancelQr()}
                    >
                      {tr('posSplitStepCancelQr', 'QR 취소')}
                    </Button>
                  )}
                </div>
              )}
              {splitSessionLocked && !splitStepInFlight && (
                <p className="w-full text-xs text-muted-foreground sm:basis-full">
                  {tr(
                    'posSplitStepLockedHint',
                    '이미 결제한 손님이 있어 인원·분할 방식은 바꿀 수 없습니다. 나머지 손님만 이어서 결제하세요.'
                  )}
                </p>
              )}
              <Button
                variant="secondary"
                className="h-12 w-full rounded-xl sm:w-auto sm:min-w-[7rem]"
                disabled={splitStepInFlight != null}
                onClick={() => {
                  void requestClosePaymentModal().then((ok) => {
                    if (ok) setShowPaymentModal(false)
                  })
                }}
              >
                {t('posCancel') || '취소'}
              </Button>
              {showManualEdcButton && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-12 w-full rounded-xl border-amber-500/50 font-semibold text-amber-900 dark:text-amber-100 sm:w-auto sm:min-w-[11rem]"
                  disabled={
                    !splitReadyForComplete ||
                    taxInvoiceInvalid ||
                    posBackendActionInFlight ||
                    paymentSubmitInFlight ||
                    manualEdcSubmitInFlight
                  }
                  onClick={openManualEdcConfirm}
                  data-tour="pos-tour-payment-manual-edc"
                >
                  {tr('posManualEdcButton', 'EDC에서 결제 완료')}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                className={cn(
                  'h-12 w-full rounded-xl border-violet-500/40 font-semibold sm:w-auto sm:min-w-[9rem]',
                  partialPayDisabled ? 'opacity-60' : ''
                )}
                disabled={partialPayDisabled || splitStepInFlight != null || paymentSubmitInFlight}
                onClick={() => void confirmSplitStep()}
                data-tour="pos-tour-payment-partial"
              >
                {splitStepInFlight
                  ? t('posPaymentProcessing') || '처리 중…'
                  : tr('posPartialPaymentButton', '일부 결제')}
              </Button>
              <Button
                className={cn(
                  'h-12 w-full rounded-xl px-8 font-bold sm:w-auto sm:min-w-[10rem]',
                  !splitReadyForComplete || taxInvoiceInvalid
                    ? 'bg-muted text-muted-foreground hover:bg-muted'
                    : 'shadow-md'
                )}
                disabled={
                  !splitReadyForComplete ||
                  taxInvoiceInvalid ||
                  posBackendActionInFlight ||
                  paymentSubmitInFlight ||
                  splitStepInFlight != null
                }
                onClick={() => void handlePaymentComplete()}
                data-tour="pos-tour-payment-confirm"
              >
                {paymentSubmitInFlight
                  ? t('posPaymentProcessing') || '처리 중…'
                  : t('posPayConfirm') || '결제 완료'}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>

    <PosManualEdcConfirmDialog
      open={showManualEdcDialog}
      onOpenChange={(open) => {
        if (!manualEdcSubmitInFlight && !paymentSubmitInFlight) setShowManualEdcDialog(open)
      }}
      cardAmountBaht={cardAmountForManualEdc}
      loading={manualEdcSubmitInFlight || paymentSubmitInFlight}
      onConfirm={(payload) => void confirmManualEdcAndPay(payload)}
    />

    {!onPostPaymentCashChange && (
      <Dialog open={postPaymentCashChangeBaht != null}>
        <DialogContent
          hideCloseButton
          className="max-w-sm gap-5 sm:max-w-sm"
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => e.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle>{tr('posCashChangePostPaymentTitle', '거스름돈')}</DialogTitle>
            <DialogDescription>{tr('posCashChangePostPaymentBody', '결제가 완료되었습니다. 아래 금액을 거슬러 주세요.')}</DialogDescription>
          </DialogHeader>
          <div className="rounded-xl border border-emerald-300/60 bg-emerald-50 px-4 py-5 text-center dark:border-emerald-500/40 dark:bg-emerald-950/35">
            <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-200">
              {tr('posCashChangeAmount', '거슬러줄 금액')}
            </p>
            <p className="mt-2 text-3xl font-extrabold tabular-nums tracking-tight text-emerald-700 dark:text-emerald-300">
              {postPaymentCashChangeBaht != null ? `${formatBahtNum(postPaymentCashChangeBaht)} ฿` : ''}
            </p>
          </div>
          <DialogFooter className="sm:justify-center">
            <Button
              type="button"
              className="h-12 w-full rounded-xl font-bold sm:max-w-xs"
              onClick={() => setPostPaymentCashChange(null)}
            >
              {t('posConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )}

    <PosAdvanceDepositDialog
      open={showAdvanceDepositDialog}
      onOpenChange={setShowAdvanceDepositDialog}
      t={t}
      busy={posBackendActionInFlight}
      initialMemberId={selectedMemberId ? Number(selectedMemberId) : undefined}
      initialMemberName={memberMap[selectedMemberId]?.name}
      initialMemberPhone={memberMap[selectedMemberId]?.phone}
      onSubmit={async (deposit) => {
        if (!onAdvanceDeposit) return
        const ok = await onAdvanceDeposit({
          ...deposit,
          ...(selectedMemberId && !deposit.memberId
            ? { memberId: Number(selectedMemberId) }
            : {}),
        })
        if (ok === false) return
        setShowAdvanceDepositDialog(false)
      }}
    />
    <PosCouponQrScannerDialog
      open={couponQrScannerOpen}
      onOpenChange={setCouponQrScannerOpen}
      onScan={(raw) => {
        couponQrScannerClosingRef.current = true
        void runCouponScanPayload(raw).finally(() => {
          window.setTimeout(() => {
            couponQrScannerClosingRef.current = false
          }, 400)
        })
      }}
    />
    </>
  )
})
