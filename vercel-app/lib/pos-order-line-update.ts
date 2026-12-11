import type { Order, OrderItem, Table } from '@/lib/pos-types'
import type { PosOrderItem } from '@/lib/api-client'
import { isEmptyQrTableShellOrder } from '@/lib/qr-table-types'
import { resolveCartLineQuantityForSave } from '@/lib/pos-order-item-map'
import { roundMemberPointsEarn } from '@/lib/member-points-math'
import { posOrderHasServerId } from '@/lib/pos-order-server-id'
import { extractGrabOrderIdFromMemo } from '@/lib/grab-order-memo'

export function orderPaymentsSum(order: Order): number {
  return (
    Math.max(0, Number(order.paymentCash ?? 0) || 0) +
    Math.max(0, Number(order.paymentCard ?? 0) || 0) +
    Math.max(0, Number(order.paymentQr ?? 0) || 0) +
    Math.max(0, Number(order.paymentOther ?? 0) || 0) +
    Math.max(0, Number(order.paymentDeliveryApp ?? 0) || 0)
  )
}

/** 테이블 이동·포장→테이블 대상: 주문이 없거나, QR만 열린 빈 주문뿐인 테이블 */
export function isPosTableFreeForMove(table: Pick<Table, 'isOccupied' | 'order'>): boolean {
  if (!table.isOccupied) return true
  const o = table.order
  if (!o || o.type !== 'dine-in') return false
  return isEmptyQrTableShellOrder({
    memo: o.memo,
    status: o.status,
    items: o.items,
    paymentsSum: orderPaymentsSum(o),
  })
}

function posOrderLineEditBlocked(order: Order, opts?: { allowGrabLinked?: boolean }): boolean {
  if (!posOrderHasServerId(order.id)) return true
  const st = String(order.status ?? '').toLowerCase()
  if (st === 'completed' || st === 'cancelled' || st === 'paid') return true
  if (orderPaymentsSum(order) > 0.005) return true
  if (!opts?.allowGrabLinked) {
    const grabId = extractGrabOrderIdFromMemo(String(order.memo ?? ''))
    if (grabId) return true
  }
  return false
}

function activeOrderItems(order: Order): OrderItem[] {
  return (order.items || []).filter((it) => !String(it.cancelledAt ?? '').trim())
}

/**
 * 일부 취소(수량 선택 포함) 시작 가능 여부.
 * 줄이 1개만 남아도 수량이 2 이상이면 수량만 줄이는 취소는 허용.
 */
export function canStartPosLinePartialCancel(
  order: Order | null,
  opts?: { allowGrabLinked?: boolean }
): boolean {
  if (!order?.items?.length) return false
  if (posOrderLineEditBlocked(order, opts)) return false
  const active = activeOrderItems(order)
  if (!active.length) return false
  if (active.length > 1) return true
  const q = resolveCartLineQuantityForSave(active[0] as { quantity?: unknown; qty?: unknown })
  return q > 1
}

/**
 * 결제 반영 전·Grab 연동 배달 제외 시, `updatePosOrder`로 줄을 빼 수정 가능한지.
 * 마지막 한 줄만 남은 경우는 API가 빈 items를 거절하므로 false (전체 주문 취소 유도).
 */
export function canRemovePosOrderLine(order: Order | null, opts?: { allowGrabLinked?: boolean }): boolean {
  if (!order?.items?.length) return false
  if (order.items.length <= 1) return false
  if (posOrderLineEditBlocked(order, opts)) return false
  return true
}

export function orderItemsToPosOrderItems(items: OrderItem[]): PosOrderItem[] {
  return items.map((it) => {
    const flavorMenuId1 = String(it.menuId1 ?? '').trim()
    /** 주방 인쇄 dedupe 서명이 menuId 우선이라 기존 우선순위 유지 */
    const menuId = String(it.menuId ?? '').trim() || flavorMenuId1
    const optionId = String(it.optionId ?? '').trim() || String(it.optionId1 ?? '').trim()
    const optionCode = String(it.optionCode1 ?? it.optionCode ?? '').trim()
    /** 반반 두 번째 맛 — 첫 맛과 짝일 때만 (반반 부모 id 와 섞이면 원가가 잘못 반씩 나뉜다) */
    const pairOk = !!flavorMenuId1 && menuId === flavorMenuId1
    const menuId2 = pairOk ? String(it.menuId2 ?? '').trim() : ''
    const optionId2 = pairOk ? String(it.optionId2 ?? '').trim() : ''
    const optionCode2 = String(it.optionCode2 ?? '').trim()
    const q = resolveCartLineQuantityForSave(it as { quantity?: unknown; qty?: unknown })
    const base: PosOrderItem = {
      id: String(it.id ?? ''),
      name: String(it.name ?? ''),
      price: Number(it.price ?? 0) || 0,
      qty: q,
      quantity: q,
    }
    const note = String(it.note ?? '').trim()
    if (note) base.note = note
    if (menuId) base.menuId1 = menuId
    if (optionId) base.optionId1 = optionId
    if (optionCode) base.optionCode1 = optionCode
    if (menuId2) base.menuId2 = menuId2
    if (optionId2) base.optionId2 = optionId2
    if (optionCode2) base.optionCode2 = optionCode2
    if (it.promoId && Array.isArray(it.promoItems) && it.promoItems.length > 0) {
      base.promoId = String(it.promoId)
      if (it.promoCode) base.promoCode = String(it.promoCode)
      base.promoItems = it.promoItems
    }
    if (it.setChildrenState && typeof it.setChildrenState === 'object' && !Array.isArray(it.setChildrenState)) {
      base.setChildrenState = it.setChildrenState
    }
    const lineApp = String(it.deliveryAppCode ?? '').trim()
    if (lineApp) base.deliveryAppCode = lineApp
    if (typeof it.servedAt === 'string' && it.servedAt) base.servedAt = it.servedAt
    if (typeof it.servedBy === 'string' && it.servedBy) base.servedBy = it.servedBy
    if (typeof it.cancelledAt === 'string' && it.cancelledAt) base.cancelledAt = it.cancelledAt
    if (typeof it.cancelledBy === 'string' && it.cancelledBy) base.cancelledBy = it.cancelledBy
    if (typeof it.cancelReason === 'string' && it.cancelReason) base.cancelReason = it.cancelReason
    const lineDiscountAmt = Math.max(
      0,
      Number((it as { lineDiscountAmt?: unknown }).lineDiscountAmt ?? 0) || 0
    )
    if (lineDiscountAmt > 0.0001) base.lineDiscountAmt = lineDiscountAmt
    return base
  })
}

/** `updatePosOrder` 호출용 — 결제·할인 등 기존 주문 값 유지 */
export function buildUpdatePosOrderParamsFromOrder(order: Order, nextItems: PosOrderItem[]) {
  const params: {
    id: number
    items: PosOrderItem[]
    tableName?: string
    memo: string
    discountAmt: number
    discountReason: string
    paymentCash: number
    paymentCard: number
    paymentQr: number
    paymentOther: number
    paymentDeliveryApp: number
    deliveryPaymentChannel: string | null
    memberId: number
    memberNo: string
    couponCode: string
    couponDiscountAmt: number
    appliedCoupons?: Order['appliedCoupons']
    pointUsed: number
    pointEarned: number
    guestCount?: number
  } = {
    id: Number(order.id),
    items: nextItems,
    tableName: order.tableName?.trim() || undefined,
    memo: String(order.memo ?? '').trim(),
    discountAmt: Math.max(0, Number(order.discountAmt ?? 0) || 0),
    discountReason: String(order.discountReason ?? '').trim(),
    paymentCash: Math.max(0, Number(order.paymentCash ?? 0) || 0),
    paymentCard: Math.max(0, Number(order.paymentCard ?? 0) || 0),
    paymentQr: Math.max(0, Number(order.paymentQr ?? 0) || 0),
    paymentOther: Math.max(0, Number(order.paymentOther ?? 0) || 0),
    paymentDeliveryApp: Math.max(0, Number(order.paymentDeliveryApp ?? 0) || 0),
    deliveryPaymentChannel: order.deliveryPaymentChannel?.trim()
      ? String(order.deliveryPaymentChannel).trim().toLowerCase()
      : null,
    memberId: Math.max(0, Math.trunc(Number(order.memberId ?? 0) || 0)),
    memberNo: String(order.memberNo ?? '').trim(),
    couponCode: String(order.couponCode ?? '').trim().toUpperCase(),
    couponDiscountAmt: Math.max(0, Number(order.couponDiscountAmt ?? 0) || 0),
    ...(Array.isArray(order.appliedCoupons) && order.appliedCoupons.length > 0
      ? { appliedCoupons: order.appliedCoupons }
      : {}),
    pointUsed: roundMemberPointsEarn(order.pointUsed),
    pointEarned: roundMemberPointsEarn(order.pointEarned),
  }
  if (order.type === 'dine-in') {
    const g = Math.trunc(Number(order.guestCount ?? 0) || 0)
    if (!Number.isNaN(g)) params.guestCount = Math.max(0, Math.min(99, g))
  }
  return params
}
