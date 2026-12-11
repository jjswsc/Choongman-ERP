'use client'
import { appAlert, appConfirm, appPrompt } from "@/lib/app-message"

import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import type { Order, Table } from '@/lib/pos-types'
import { posOrderHasServerId } from '@/lib/pos-order-server-id'
import { recordPosPerf } from '@/lib/pos-perf-log'
import {
  markPosOrderItemServed,
  posDineInTableMerge,
  posDineInTableMove,
  updatePosOrder,
  type PosMenu,
  type PosMenuOption,
  type PosOrderStatusUpdateResult,
  type PosPromoWithItems,
  updatePosOrderStatus,
} from '@/lib/api-client'
import { formatIntegerInputDisplay, parseIntegerInput } from '@/lib/baht-input-format'
import { cn } from '@/lib/utils'
import { translatePosMenuLineForReceipt, translateReceiptTableDisplayName } from '@/lib/pos-print-translate'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Check,
  CheckCircle,
  Users,
  ArrowRightLeft,
  Combine,
  ArrowLeft,
  Maximize2,
  Minimize2,
  MoveHorizontal,
  Printer,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { useLang } from '@/lib/lang-context'
import { useT, tOr, tr as i18nTr } from '@/lib/i18n'
import { localizeApiMessage } from '@/lib/translate-api-message'
import { formatPosOrderMonthDayTime } from '@/lib/pos-datetime-locale'
import { executePosFullOrderCancel } from '@/lib/pos-order-full-cancel-execute'
import { buildLocalizedPosStatusFailureMessage } from '@/lib/pos-status-feedback'
import { parsePosOrderMemo } from '@/lib/pos-tax-invoice'
import { QrTableSessionPanel, type QrTableOrderBalance } from '@/components/pos/qr-table-session-panel'
import {
  PosOrderTaxInvoiceStatusButton,
} from '@/components/pos/pos-tax-invoice-form-ui'
import { resolvePosOrderItemMenuDisplayName } from '@/lib/pos-order-item-display-name'
import { buildPosSetChildKey, listPosSetChildKeys, readPosSetChildrenState } from '@/lib/pos-set-children-state'
import { canStartPosLinePartialCancel, isPosTableFreeForMove, orderPaymentsSum } from '@/lib/pos-order-line-update'
import {
  isPosOrderFullyPaidButOpen,
  resolveCounterKbankQrCloseStatus,
} from '@/lib/pos-kbank-counter-qr-finalize-shared'
import {
  clearPendingEdcClose,
  getPendingEdcClose,
  type PendingEdcCloseRecord,
} from '@/lib/pos-pending-edc-close'
import { PosManualEdcConfirmDialog } from '@/components/pos/pos-manual-edc-confirm-dialog'
import type { LinkposPaymentSummary } from '@/lib/payments/types'
import { kitchenRoutingItemFromOrderItem } from '@/lib/pos-kitchen-slip-routing'
import { orderItemLineQty } from '@/lib/pos-order-line-cancel'
import {
  alertPosLineCancelBlocked,
  executePosOrderLineCancel,
} from '@/lib/pos-order-line-cancel-execute'
import type { PosKitchenReprintPayload } from '@/lib/pos-kitchen-slip-routing'
import { buildOrderItemsWithPromoDisplayEnrichment } from '@/lib/pos-order-set-display-items'
import { buildPosOrderLineKeys, getPosOrderLineByKey } from '@/lib/pos-order-line-keys'
import { PosLineCancelQtyDialog } from '@/components/pos/pos-line-cancel-qty-dialog'
import {
  computePosOrderLineRounds,
  countPosOrderRounds,
  formatPosOrderRoundLabel,
} from '@/lib/pos-order-rounds'
import { usePosCheckerViewPrefs } from '@/hooks/use-pos-checker-view-prefs'

export interface TableOrderPanelProps {
  tableName: string
  order: Order | null
  menus?: PosMenu[]
  menuOptions?: PosMenuOption[]
  promos?: PosPromoWithItems[]
  /** 테이블 이동·합석용 (매장 전체 테이블 목록) */
  allTables?: Table[]
  /** 합석 대상에 넣을 포장 주문(가상 테이블 행). absorb는 항상 “현재 테이블 청구서”로만 허용. */
  takeoutMergePeers?: Table[]
  onServed?: () => void
  /** 서빙 체크 토글 성공 후 — 없으면 onServed. 연속 체크 시 재조회를 묶을 때 사용 */
  onItemServedToggled?: () => void
  onAddOrder?: () => void
  /** 추가 주문 입력 중 — 「추가 주문」 버튼 숨김(서빙 체크는 유지) */
  addOrderModeActive?: boolean
  onPay?: () => void
  onOpenTaxInvoice?: () => void
  /** 선불 결제 후 손님 퇴장 시 (테이블 초기화) */
  onLeaveTable?: () => void | Promise<void>
  /** 주문 취소 시 */
  onCancel?: () => void
  /** 전체 취소 성공 직후 — 터미널 목록·sessionStorage에서 즉시 제거 */
  onOrderDismissed?: (order: Order) => void
  /** 일부 취소(updatePosOrder) 직후 — 터미널에서 홀·주방 재인쇄 */
  onAfterPartialLineRemoved?: (orderId: number, detail?: PosKitchenReprintPayload) => void | Promise<void>
  /** 전체 취소 직후 — 터미널에서 주방 취소 전표(줄 앞 `-`) */
  onAfterFullOrderKitchenReprint?: (orderId: number, detail: PosKitchenReprintPayload) => void | Promise<void>
  /** 테이블 이동·합석 직후 — 터미널에서 갱신된 테이블 번호로 홀 주문서 재인쇄 */
  onAfterTableTransfer?: (keepOrderId: number) => void | Promise<void>
  /** 직원 수동 — 현재 주문 전체로 홀 주문서(체크빌) 재인쇄 */
  onReprintHallOrder?: (orderId: number) => void | Promise<void>
  /** 합석 API 호출 직전 — Realtime 추가주문 인쇄와 중복 방지 */
  onBeforeTableMerge?: (keepOrderId: number) => void
  /** 테이블 이동 API 호출 직전 — Realtime 추가주문 인쇄와 중복 방지 */
  onBeforeTableMove?: (orderId: number) => void
  /** 테이블 이동 성공 직후 — 구 테이블 점유 UI 즉시 해제 */
  onTableMovedFrom?: (sourceTableName: string) => void
  onClose?: () => void
  t?: (key: string) => string
  storeCode?: string
  /** QR 슬립 상단 매장명 */
  storeLabel?: string
  /** 데모: 서빙 API 없이 부모 state만 갱신 */
  isDemo?: boolean
  onDemoOrderReplace?: (order: Order) => void
}

export function TableOrderPanel({
  tableName,
  order,
  menus: menusFromProps = [],
  menuOptions: menuOptionsFromProps = [],
  promos: promosFromProps = [],
  allTables = [],
  onServed,
  onItemServedToggled,
  onAddOrder,
  addOrderModeActive = false,
  onPay,
  onOpenTaxInvoice,
  onLeaveTable,
  onCancel,
  onOrderDismissed,
  onAfterPartialLineRemoved,
  onAfterFullOrderKitchenReprint,
  onAfterTableTransfer,
  onReprintHallOrder,
  onBeforeTableMerge,
  onBeforeTableMove,
  onTableMovedFrom,
  onClose,
  t: tProp,
  storeCode = '',
  storeLabel,
  isDemo,
  onDemoOrderReplace,
  takeoutMergePeers = [],
}: TableOrderPanelProps) {
  const { lang } = useLang()
  const tDefault = useT(lang)
  const t = tProp ?? tDefault
  const tr = (key: string, fallback: string) => {
    const v = t(key)
    return !v || v === key ? fallback : v
  }
  const serveActionLabel = t('posServeAction') || '서빙'
  const displayItems = useMemo(
    () =>
      buildOrderItemsWithPromoDisplayEnrichment({
        items: order?.items ?? [],
        menus: menusFromProps,
        promos: promosFromProps,
        menuOptions: menuOptionsFromProps,
        // translatePosMenuLineForReceipt는 t 미사용 — useMemo에 t 넣으면 매 렌더 재계산 → #185
        translateLine: translatePosMenuLineForReceipt,
      }),
    [order?.items, menusFromProps, promosFromProps, menuOptionsFromProps]
  )
  const isPaidPrepaid = order?.status === 'paid'
  const pendingEdcClose: PendingEdcCloseRecord | null = useMemo(() => {
    const id = Number(order?.id)
    if (!Number.isFinite(id) || id <= 0) return null
    return getPendingEdcClose(id)
  }, [order?.id, order?.status, order?.paymentCard, order?.total])
  const [showPendingEdcDialog, setShowPendingEdcDialog] = useState(false)
  const [closingPendingEdc, setClosingPendingEdc] = useState(false)
  const hasTaxInvoice = Boolean(parsePosOrderMemo(order?.memo).taxInvoice)
  const mergeDisabledByPayment = isPaidPrepaid
  const [itemServed, setItemServed] = useState<Record<string, boolean>>({})
  const [itemChildServed, setItemChildServed] = useState<Record<string, boolean>>({})
  const [itemCancelled, setItemCancelled] = useState<Record<string, boolean>>({})
  const [savingItemIds, setSavingItemIds] = useState<Record<string, true>>({})
  const afterServedToggle = () => (onItemServedToggled ?? onServed)?.()
  const markItemSaving = (itemId: string, saving: boolean) =>
    setSavingItemIds((prev) => {
      if (saving) return prev[itemId] ? prev : { ...prev, [itemId]: true }
      if (!prev[itemId]) return prev
      const next = { ...prev }
      delete next[itemId]
      return next
    })
  const [guestEditOpen, setGuestEditOpen] = useState(false)
  const [guestDirectOpen, setGuestDirectOpen] = useState(false)
  const [guestDirectValue, setGuestDirectValue] = useState('10')
  const [guestSaving, setGuestSaving] = useState(false)

  const lineKeys = useMemo(() => buildPosOrderLineKeys(order?.items ?? []), [order?.items])
  const checkerView = usePosCheckerViewPrefs()
  const lineRounds = useMemo(
    () => computePosOrderLineRounds(order?.items ?? [], { orderCreatedAt: order?.createdAt }),
    [order?.items, order?.createdAt]
  )
  const roundCount = useMemo(() => countPosOrderRounds(lineRounds), [lineRounds])
  /** 회차가 2개 이상이면 회차 순으로 묶어 보여준다(같은 회차 안에서는 주문 순서 유지) */
  const displayOrder = useMemo(() => {
    const idx = displayItems.map((_, i) => i)
    if (roundCount < 2) return idx
    return idx.sort((a, b) => (lineRounds[a]?.round ?? 1) - (lineRounds[b]?.round ?? 1) || a - b)
  }, [displayItems, lineRounds, roundCount])
  const roundTemplate = t('posOrderRoundN')

  useEffect(() => {
    if (!order?.items?.length) {
      setItemServed((prev) => (Object.keys(prev).length === 0 ? prev : {}))
      setItemChildServed((prev) => (Object.keys(prev).length === 0 ? prev : {}))
      setItemCancelled((prev) => (Object.keys(prev).length === 0 ? prev : {}))
      return
    }
    const keys = buildPosOrderLineKeys(order.items)
    const keySet = new Set(keys)
    setItemServed((prev) => {
      let changed = false
      const next = { ...prev }
      order.items.forEach((it, i) => {
        const lineKey = keys[i] ?? `line-${i}`
        const v = Boolean(it.servedAt)
        if (next[lineKey] !== v) {
          next[lineKey] = v
          changed = true
        }
      })
      for (const key of Object.keys(prev)) {
        if (!keySet.has(key)) {
          delete next[key]
          changed = true
        }
      }
      return changed ? next : prev
    })
    setItemChildServed((prev) => {
      let changed = false
      const next = { ...prev }
      const liveChildKeys = new Set<string>()
      order.items.forEach((it, i) => {
        const lineKey = keys[i] ?? `line-${i}`
        const enriched = displayItems[i]
        const childKeys = listPosSetChildKeys(
          Array.isArray(enriched?.promoItems) && enriched.promoItems.length > 0
            ? enriched.promoItems
            : Array.isArray(it.promoItems)
              ? it.promoItems
              : []
        )
        if (!childKeys.length) return
        const childState = readPosSetChildrenState(it.setChildrenState)
        for (const key of childKeys) {
          const raw = childState[key]
          const done = Boolean(String(raw?.servedAt ?? (it.servedAt ? '1' : '')).trim())
          const mapKey = `${lineKey}::${key}`
          liveChildKeys.add(mapKey)
          if (next[mapKey] !== done) {
            next[mapKey] = done
            changed = true
          }
        }
      })
      for (const key of Object.keys(prev)) {
        if (!key.includes('::')) continue
        if (!liveChildKeys.has(key)) {
          delete next[key]
          changed = true
        }
      }
      return changed ? next : prev
    })
    setItemCancelled((prev) => {
      let changed = false
      const next = { ...prev }
      order.items.forEach((it, i) => {
        const lineKey = keys[i] ?? `line-${i}`
        const v = Boolean(it.cancelledAt)
        if (next[lineKey] !== v) {
          next[lineKey] = v
          changed = true
        }
      })
      for (const key of Object.keys(prev)) {
        if (!keySet.has(key)) {
          delete next[key]
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [order?.id, order?.items, displayItems])

  const toggleItemServed = async (itemId: string) => {
    if (!order) return
    if (itemCancelled[itemId]) return
    if (isDemo && onDemoOrderReplace) {
      const nextServed = !itemServed[itemId]
      const keys = buildPosOrderLineKeys(order.items)
      const nextItems = order.items.map((it, i) =>
        (keys[i] ?? `line-${i}`) === itemId
          ? {
              ...it,
              servedAt: nextServed ? new Date().toISOString() : null,
              servedBy: nextServed ? 'demo' : null,
            }
          : it
      )
      onDemoOrderReplace({ ...order, items: nextItems })
      return
    }
    const id = Number(order.id)
    if (Number.isNaN(id)) return
    if (!posOrderHasServerId(order.id)) {
      const msg = t('posServedNeedsOrderId')
      await appAlert(msg && msg !== 'posServedNeedsOrderId' ? msg : tDefault('posServedNeedsOrderId'))
      return
    }
    if (savingItemIds[itemId]) return
    const prevServed = Boolean(itemServed[itemId])
    const nextServed = !prevServed
    /** 체크는 즉시 반영, 실패 시 되돌림 — 서버 왕복을 직원이 기다리지 않게 */
    setItemServed((prev) => ({ ...prev, [itemId]: nextServed }))
    markItemSaving(itemId, true)
    const t0 = performance.now()
    try {
      const res = await markPosOrderItemServed({
        id,
        itemId,
        served: nextServed,
      })
      recordPosPerf('checker_server', performance.now() - t0)
      if (!res.success) {
        setItemServed((prev) => ({ ...prev, [itemId]: prevServed }))
        await appAlert(localizeApiMessage(res.message, t, t('processFail') || '처리 실패', lang))
        return
      }
      afterServedToggle()
    } catch (e) {
      setItemServed((prev) => ({ ...prev, [itemId]: prevServed }))
      await appAlert(i18nTr(tDefault, 'posUnexpectedErrorDetail', { detail: String(e) }))
    } finally {
      markItemSaving(itemId, false)
    }
  }

  const toggleSetChildServed = async (itemId: string, childKey: string) => {
    if (!order) return
    if (itemCancelled[itemId]) return
    if (isDemo && onDemoOrderReplace) {
      const mapKey = `${itemId}::${childKey}`
      setItemChildServed((prev) => ({ ...prev, [mapKey]: !prev[mapKey] }))
      return
    }
    const id = Number(order.id)
    if (Number.isNaN(id)) return
    if (!posOrderHasServerId(order.id)) {
      const msg = t('posServedNeedsOrderId')
      await appAlert(msg && msg !== 'posServedNeedsOrderId' ? msg : tDefault('posServedNeedsOrderId'))
      return
    }
    const mapKey = `${itemId}::${childKey}`
    if (savingItemIds[itemId]) return
    const prevServed = Boolean(itemChildServed[mapKey])
    const nextServed = !prevServed
    setItemChildServed((prev) => ({ ...prev, [mapKey]: nextServed }))
    markItemSaving(itemId, true)
    const t0 = performance.now()
    try {
      const res = await markPosOrderItemServed({
        id,
        itemId,
        childKey,
        mode: 'served',
        served: nextServed,
      })
      recordPosPerf('checker_server', performance.now() - t0)
      if (!res.success) {
        setItemChildServed((prev) => ({ ...prev, [mapKey]: prevServed }))
        await appAlert(localizeApiMessage(res.message, t, t('processFail') || '처리 실패', lang))
        return
      }
      const childServedCount = Number(res.childServedCount ?? -1)
      const childTotalCount = Number(res.childTotalCount ?? -1)
      if (childServedCount >= 0 && childTotalCount >= 0) {
        setItemServed((prev) => ({ ...prev, [itemId]: childServedCount >= childTotalCount }))
      }
      afterServedToggle()
    } catch (e) {
      setItemChildServed((prev) => ({ ...prev, [mapKey]: prevServed }))
      await appAlert(i18nTr(tDefault, 'posUnexpectedErrorDetail', { detail: String(e) }))
    } finally {
      markItemSaving(itemId, false)
    }
  }

  const activeItems = order?.items?.filter((it) => !itemCancelled[it.id]) ?? []
  const servedCount = activeItems.filter((it) => itemServed[it.id]).length
  const allServed = activeItems.length > 0 ? servedCount >= activeItems.length : false
  const isServedReadyForPayment = order?.status === 'ready' && allServed
  const fullyPaidButOpen = Boolean(
    order &&
      isPosOrderFullyPaidButOpen({
        status: order.status,
        total: order.total,
        paymentCash: order.paymentCash,
        paymentCard: order.paymentCard,
        paymentQr: order.paymentQr,
        paymentOther: order.paymentOther,
        paymentDeliveryApp: order.paymentDeliveryApp,
      })
  )

  const [cancelling, setCancelling] = useState(false)
  const [closingPaidBill, setClosingPaidBill] = useState(false)
  const [clearingPaymentTender, setClearingPaymentTender] = useState(false)
  const [moveOpen, setMoveOpen] = useState(false)
  const [mergeOpen, setMergeOpen] = useState(false)
  const [moveTargetName, setMoveTargetName] = useState('')
  const [mergeTargetId, setMergeTargetId] = useState('')
  const [mergeDirection, setMergeDirection] = useState<'into_selected' | 'into_current'>('into_selected')
  const [transferSubmitting, setTransferSubmitting] = useState(false)
  const [removingItemId, setRemovingItemId] = useState<string | null>(null)
  /** 일부 취소: 먼저 품목 줄을 눌러 선택 */
  const [selectedLineItemId, setSelectedLineItemId] = useState<string | null>(null)
  const [cancelQtyDialogOpen, setCancelQtyDialogOpen] = useState(false)

  const canCancel = order && !['completed', 'cancelled'].includes(order.status ?? '')
  const currentNameNorm = String(tableName ?? '').trim()
  const emptyTableOptions = useMemo(
    () =>
      allTables.filter((t) => {
        const n = String(t.name ?? '').trim()
        return n && n !== currentNameNorm && isPosTableFreeForMove(t)
      }),
    [allTables, currentNameNorm]
  )
  const dineInMergePeers = useMemo(
    () =>
      allTables.filter((t) => {
        const n = String(t.name ?? '').trim()
        if (!n || n === currentNameNorm) return false
        const o = t.order
        if (!t.isOccupied || !o || o.type !== 'dine-in') return false
        if (String(o.id) === String(order?.id ?? '')) return false
        if (o.status === 'paid') return false
        if (isPosTableFreeForMove(t)) return false
        return true
      }),
    [allTables, currentNameNorm, order?.id]
  )

  const takeoutMergePeersResolved = useMemo(
    () =>
      takeoutMergePeers.filter((t) => {
        const o = t.order
        if (!o || o.type !== 'takeout') return false
        if (String(o.id) === String(order?.id ?? '')) return false
        if (o.status === 'paid') return false
        if (!o.items?.length) return false
        if (orderPaymentsSum(o) > 0.005) return false
        return true
      }),
    [takeoutMergePeers, order?.id]
  )

  const mergePeerOptions = useMemo(
    () => [...dineInMergePeers, ...takeoutMergePeersResolved],
    [dineInMergePeers, takeoutMergePeersResolved]
  )

  const mergeTargetPeer = useMemo(
    () => mergePeerOptions.find((p) => String(p.id) === String(mergeTargetId)),
    [mergePeerOptions, mergeTargetId]
  )
  const mergePeerIsTakeout = mergeTargetPeer?.order?.type === 'takeout'

  useEffect(() => {
    if (moveOpen) {
      const first = emptyTableOptions[0]?.name
      setMoveTargetName(first ? String(first) : '')
    }
  }, [moveOpen, emptyTableOptions])

  useEffect(() => {
    if (mergeOpen) {
      const first = mergePeerOptions[0]
      setMergeTargetId(first?.id ? String(first.id) : '')
      setMergeDirection(first?.order?.type === 'takeout' ? 'into_current' : 'into_selected')
    }
  }, [mergeOpen, mergePeerOptions])

  useEffect(() => {
    if (!mergeOpen || !mergeTargetId) return
    const peer = mergePeerOptions.find((p) => String(p.id) === String(mergeTargetId))
    if (peer?.order?.type === 'takeout' && mergeDirection === 'into_selected') {
      setMergeDirection('into_current')
    }
  }, [mergeOpen, mergeTargetId, mergePeerOptions, mergeDirection])

  useEffect(() => {
    if (!order?.items?.length) {
      setSelectedLineItemId(null)
      return
    }
    const keys = buildPosOrderLineKeys(order.items)
    setSelectedLineItemId((prev) => {
      if (!prev) return null
      const idx = keys.indexOf(prev)
      if (idx < 0) return null
      const it = order.items[idx]
      return it && !it.cancelledAt ? prev : null
    })
  }, [order?.id, order?.items])

  const cancelQtyTargetItem = useMemo(
    () => (selectedLineItemId && order ? getPosOrderLineByKey(order.items, selectedLineItemId) : null),
    [order, selectedLineItemId]
  )

  const applyLineCancel = async (itemId: string, cancelQty: number, confirmBeforeApply: boolean) => {
    if (!order) return
    const target = getPosOrderLineByKey(order.items, itemId)
    if (!target) return
    const label = translatePosMenuLineForReceipt(target.name, t)
    setRemovingItemId(itemId)
    try {
      const result = await executePosOrderLineCancel({
        order,
        itemId,
        cancelQty,
        displayLabel: label,
        t,
        tDefault,
        lang,
        isDemo,
        onDemoOrderReplace,
        confirmBeforeApply,
        onAfterPartialLineRemoved,
        storeCode,
        onRefresh: () => {
          setSelectedLineItemId(null)
          onServed?.()
        },
      })
      if (result === 'ok') setCancelQtyDialogOpen(false)
    } finally {
      setRemovingItemId(null)
    }
  }

  const handlePartialCancel = async () => {
    if (!order) return
    if (!selectedLineItemId || !cancelQtyTargetItem) {
      await appAlert(t('posLineItemSelectFirst') || tDefault('posLineItemSelectFirst'))
      return
    }
    if (!canStartPosLinePartialCancel(order)) {
      await alertPosLineCancelBlocked(order, t, tDefault)
      return
    }
    const lineQty = orderItemLineQty(cancelQtyTargetItem)
    if (lineQty > 1) {
      setCancelQtyDialogOpen(true)
      return
    }
    await applyLineCancel(selectedLineItemId, 1, true)
  }

  const handleCancelOrder = async () => {
    if (!order || !await appConfirm(t('posCancelConfirm') || '이 주문을 취소하시겠습니까?')) return
    setCancelling(true)
    try {
      const outcome = await executePosFullOrderCancel({
        order,
        storeCode,
        onAlert: appAlert,
        onConfirm: appConfirm,
        onPrompt: appPrompt,
        failMessageFallback: t('processFail'),
        i18n: {
          reasonPrompt: t('posCancelReasonPrompt'),
          reasonTooShort: t('posReceiptPayCorrectReasonShort'),
          depositRefundAsk: t('posDepositRefundAsk'),
          depositForfeitAsk: t('posDepositForfeitAsk'),
          depositDisposeAborted: t('posDepositDisposeAborted'),
          retryConfirm: t('posStatusRetryConfirm'),
          orderNotFound: t('syncRecOrderNotFound'),
          localizeMessage: (message, fallback) => localizeApiMessage(message, t, fallback, lang),
          sideEffectLabels: {
            stock: t('posStatusSideEffectStock'),
            journal: t('posStatusSideEffectJournal'),
            vat: t('posStatusSideEffectVat'),
          },
          postProcessSuffix: (steps) => i18nTr(t, 'posStatusPostProcessSuffix', { steps }),
        },
      })
      if (!outcome.ok) return
      const oid = outcome.serverId ?? (posOrderHasServerId(order.id) ? Number(order.id) : 0)
      const skipKitchen = Boolean(order.isAdvance && !order.advanceCheckedInAt)
      if (order.items.length > 0 && !skipKitchen) {
        const kitchenLines = order.items.map((it) =>
          kitchenRoutingItemFromOrderItem(it, translatePosMenuLineForReceipt(it.name, t))
        )
        await onAfterFullOrderKitchenReprint?.(oid, {
          removedKitchenLines: kitchenLines,
          orderNoForPrint: order.orderNo,
          tableName: order.tableName,
          memo: order.memo,
        })
      }
      onOrderDismissed?.(order)
      onCancel?.()
      onClose?.()
    } catch (e) {
      await appAlert(i18nTr(tDefault, 'posUnexpectedErrorDetail', { detail: String(e) }))
    } finally {
      setCancelling(false)
    }
  }

  const handlePayClick = () => {
    onPay?.()
  }

  /** EDC 승인 후 서버 저장 실패로 남은 로컬 마감 대기 — 승인번호로 카드 반영·테이블 닫기 */
  const handleConfirmPendingEdcClose = async (payload: { approvalCode: string; traceNo: string }) => {
    if (!order || closingPendingEdc || closingPaidBill) return
    const id = Number(order.id)
    if (!(id > 0)) return
    const amount = Math.max(
      0.01,
      Number(pendingEdcClose?.amount) ||
        Math.max(0, (Number(order.total) || 0) - orderPaymentsSum(order)) ||
        Number(order.total) ||
        0
    )
    const approvalCode = String(payload.approvalCode || '').trim().toUpperCase()
    if (approvalCode.length < 4) {
      await appAlert(tr('posManualEdcApprovalRequired', 'EDC 전표의 승인번호를 입력해 주세요.'))
      return
    }
    setClosingPendingEdc(true)
    try {
      if (isDemo && onDemoOrderReplace) {
        onDemoOrderReplace({
          ...order,
          paymentCard: amount,
          status: 'completed',
        })
        clearPendingEdcClose(id)
        setShowPendingEdcDialog(false)
        await onLeaveTable?.()
        onServed?.()
        return
      }
      const nowIso = new Date().toISOString()
      const linkposPayment: LinkposPaymentSummary = {
        provider: 'kbtg_linkpos',
        mode: 'manual_edc',
        txCode: '20',
        bankId: '',
        responseCode: '00',
        approvalCode,
        traceNo: String(payload.traceNo || '').trim() || undefined,
        reference1: `MAN${Date.now().toString().slice(-14)}`.slice(0, 20),
        requestedAmount: amount,
        approvedAmount: amount,
        requestedAt: nowIso,
        respondedAt: nowIso,
      }
      const saveRes = await updatePosOrder({
        id,
        terminalStoreCode: storeCode || undefined,
        paymentCard: amount,
        linkposPayment,
      })
      if (!saveRes.success) {
        await appAlert(
          localizeApiMessage(
            saveRes.message,
            t,
            t('msg_save_fail') || '저장 실패',
            lang
          )
        )
        return
      }
      const orderTypeKey =
        order.type === 'dine-in' ? 'dine_in' : order.type === 'takeout' ? 'takeout' : 'delivery'
      const targetStatus = resolveCounterKbankQrCloseStatus(orderTypeKey)
      const statusRes = await updatePosOrderStatus({ id, status: targetStatus })
      if (!statusRes.success) {
        await appAlert(buildLocalizedPosStatusFailureMessage(statusRes, t, t('processFail'), lang))
        return
      }
      clearPendingEdcClose(id)
      setShowPendingEdcDialog(false)
      await onLeaveTable?.()
      onServed?.()
    } catch (e) {
      await appAlert(i18nTr(tDefault, 'posUnexpectedErrorDetail', { detail: String(e) }))
    } finally {
      setClosingPendingEdc(false)
    }
  }

  /** QR 등 전액 입금됐는데 status가 열린 채 남은 주문 — 원탭 마감 (이중 QR 방지) */
  const handleCloseFullyPaidBill = async () => {
    if (!order || closingPaidBill || clearingPaymentTender) return
    const id = Number(order.id)
    if (!(id > 0)) return
    const orderTypeKey =
      order.type === 'dine-in' ? 'dine_in' : order.type === 'takeout' ? 'takeout' : 'delivery'
    const targetStatus = resolveCounterKbankQrCloseStatus(orderTypeKey)
    setClosingPaidBill(true)
    try {
      if (isDemo && onDemoOrderReplace) {
        onDemoOrderReplace({ ...order, status: targetStatus })
        await onLeaveTable?.()
        onServed?.()
        return
      }
      const first = await updatePosOrderStatus({ id, status: targetStatus })
      if (!first.success) {
        const canRetry = first.statusAlreadyApplied || first.retryAfterQueue
        const msg = buildLocalizedPosStatusFailureMessage(first, t, t('processFail'), lang)
        if (!canRetry) {
          await appAlert(msg)
          return
        }
        if (!await appConfirm(`${msg}\n\n${t('posStatusRetryConfirm')}`)) return
        const retried = await updatePosOrderStatus({
          id,
          status: targetStatus,
          retrySideEffects: true,
        })
        if (!retried.success) {
          await appAlert(buildLocalizedPosStatusFailureMessage(retried, t, t('processFail'), lang))
          return
        }
      }
      clearPendingEdcClose(id)
      await onLeaveTable?.()
      onServed?.()
    } catch (e) {
      await appAlert(i18nTr(tDefault, 'posUnexpectedErrorDetail', { detail: String(e) }))
    } finally {
      setClosingPaidBill(false)
    }
  }

  /**
   * QR 생성 후 취소했는데 payment_qr 가 남아 fullyPaidButOpen 으로 고착된 경우 —
   * 실제 은행 승인이 없을 때만 결제액을 지우고 카드 등 다른 수단으로 다시 결제.
   */
  const handleClearPaymentTenderForMethodChange = async () => {
    if (!order || clearingPaymentTender || closingPaidBill) return
    const id = Number(order.id)
    if (!(id > 0)) return
    const confirmed = await appConfirm(
      t('posClearPaymentTenderConfirm') ||
        '고객이 QR을 결제하지 않았고, 다른 결제수단으로 바꾸려면 확인하세요.\n이미 스캔 결제가 완료됐다면 취소하지 마세요.'
    )
    if (!confirmed) return
    setClearingPaymentTender(true)
    try {
      if (isDemo && onDemoOrderReplace) {
        onDemoOrderReplace({
          ...order,
          paymentCash: 0,
          paymentCard: 0,
          paymentQr: 0,
          paymentOther: 0,
          paymentDeliveryApp: 0,
          paidAt: undefined,
        })
        onServed?.()
        return
      }
      const res = await updatePosOrder({
        id,
        terminalStoreCode: storeCode || undefined,
        paymentCash: 0,
        paymentCashTendered: 0,
        paymentCard: 0,
        paymentQr: 0,
        paymentOther: 0,
        paymentDeliveryApp: 0,
        clearPaymentTender: true,
      })
      if (!res.success) {
        await appAlert(
          localizeApiMessage(
            res.message,
            t,
            t('posClearPaymentTenderFail') || '결제금액 초기화에 실패했습니다. 새로고침 후 다시 시도해 주세요.',
            lang
          )
        )
        return
      }
      onServed?.()
    } catch (e) {
      await appAlert(i18nTr(tDefault, 'posUnexpectedErrorDetail', { detail: String(e) }))
    } finally {
      setClearingPaymentTender(false)
    }
  }

  const handleServeComplete = async () => {
    if (!order || order.status === 'completed' || order.status === 'paid') return
    if (isDemo && onDemoOrderReplace) {
      onDemoOrderReplace({ ...order, status: 'ready' })
      onServed?.()
      return
    }
    const id = Number(order.id)
    if (Number.isNaN(id)) return
    try {
      const first = await updatePosOrderStatus({ id, status: 'ready' })
      const resolved: PosOrderStatusUpdateResult | null = await (async () => {
        if (first.success) return first
        const canRetry = first.statusAlreadyApplied || first.retryAfterQueue
        const msg = buildLocalizedPosStatusFailureMessage(first, t, t('processFail'), lang)
        if (!canRetry) {
          await appAlert(msg)
          return null
        }
        if (!await appConfirm(`${msg}\n\n${t('posStatusRetryConfirm')}`)) return null
        const retried = await updatePosOrderStatus({
          id,
          status: 'ready',
          retrySideEffects: true,
        })
        if (!retried.success) {
          await appAlert(buildLocalizedPosStatusFailureMessage(retried, t, t('processFail'), lang))
          return null
        }
        return retried
      })()
      if (!resolved) return
      onServed?.()
    } catch (e) {
      await appAlert(i18nTr(tDefault, 'posUnexpectedErrorDetail', { detail: String(e) }))
    }
  }

  const handleTableMove = async () => {
    if (!order || order.type !== 'dine-in' || !moveTargetName.trim()) return
    const msg = `${translateReceiptTableDisplayName(tableName, t)} → ${translateReceiptTableDisplayName(moveTargetName.trim(), t)}`
    if (!(await appConfirm(`${t('posTableMoveConfirm') || '이동'}? ${msg}`))) return
    setTransferSubmitting(true)
    try {
      onBeforeTableMove?.(Number(order.id))
      const res = await posDineInTableMove({
        orderId: Number(order.id),
        targetTableName: moveTargetName.trim(),
      })
      if (!res.success) {
        await appAlert(localizeApiMessage(res.message, t, t('processFail') || '처리 실패', lang))
        return
      }
      setMoveOpen(false)
      onTableMovedFrom?.(tableName)
      await onAfterTableTransfer?.(Number(order.id))
      onServed?.()
      onClose?.()
    } catch (e) {
      await appAlert(i18nTr(tDefault, 'posUnexpectedErrorDetail', { detail: String(e) }))
    } finally {
      setTransferSubmitting(false)
    }
  }

  const handleTableMerge = async () => {
    if (!order || order.type !== 'dine-in' || !mergeTargetId.trim()) return
    const peer = mergePeerOptions.find((x) => String(x.id) === String(mergeTargetId.trim()))
    if (!peer?.order) return
    if (peer.order.type === 'takeout' && mergeDirection === 'into_selected') {
      await appAlert(t('posTableMergeTakeoutIntoCurrentOnly') || tDefault('posTableMergeTakeoutIntoCurrentOnly'))
      return
    }
    const peerLabel = translateReceiptTableDisplayName(peer.name, t)
    const hereLabel = translateReceiptTableDisplayName(tableName, t)
    const detail =
      mergeDirection === 'into_selected'
        ? `${hereLabel} → ${peerLabel} (${t('posTableMergeIntoSelected') || ''})`
        : `${peerLabel} → ${hereLabel} (${t('posTableMergeIntoCurrent') || ''})`
    if (
      !(await appConfirm(
        `${t('posTableMergeConfirm') || '합석'}?\n${detail}\n${t('posTableMergeHint') || ''}`
      ))
    )
      return
    setTransferSubmitting(true)
    try {
      const keepId =
        mergeDirection === 'into_selected' ? Number(peer.order.id) : Number(order.id)
      const absorbId =
        mergeDirection === 'into_selected' ? Number(order.id) : Number(peer.order.id)
      onBeforeTableMerge?.(keepId)
      const res = await posDineInTableMerge({ keepOrderId: keepId, absorbOrderId: absorbId })
      if (!res.success) {
        await appAlert(localizeApiMessage(res.message, t, t('processFail') || '처리 실패', lang))
        return
      }
      setMergeOpen(false)
      await onAfterTableTransfer?.(keepId)
      onServed?.()
      if (mergeDirection === 'into_selected') onClose?.()
    } catch (e) {
      await appAlert(i18nTr(tDefault, 'posUnexpectedErrorDetail', { detail: String(e) }))
    } finally {
      setTransferSubmitting(false)
    }
  }

  const tableDisplayName = translateReceiptTableDisplayName(tableName, t)

  const openGuestCountEditor = () => {
    if (!order || order.type !== 'dine-in') return
    if (String(order.status ?? '').toLowerCase() === 'cancelled') return
    const raw = Math.max(0, Math.min(99, Math.trunc(Number(order.guestCount ?? 0) || 0)))
    setGuestDirectValue(String(raw > 9 ? raw : 10))
    setGuestEditOpen(true)
  }

  const persistGuestCount = async (nextGuest: number) => {
    if (!order || order.type !== 'dine-in') return
    const g = Math.max(0, Math.min(99, Math.trunc(nextGuest)))
    const st = String(order.status ?? '').toLowerCase()
    if (st === 'cancelled') {
      await appAlert(tr('posGuestEditCancelledOrder', '취소된 주문은 인원을 바꿀 수 없습니다.'))
      return
    }
    if (isDemo && onDemoOrderReplace) {
      onDemoOrderReplace({ ...order, guestCount: g })
      setGuestEditOpen(false)
      setGuestDirectOpen(false)
      return
    }
    if (!posOrderHasServerId(order.id)) {
      const msg = t('posServedNeedsOrderId')
      await appAlert(msg && msg !== 'posServedNeedsOrderId' ? msg : tDefault('posServedNeedsOrderId'))
      return
    }
    setGuestSaving(true)
    try {
      const res = await updatePosOrder({ id: Number(order.id), guestCount: g, guestCountOnly: true })
      if (!res.success) {
        await appAlert(localizeApiMessage(res.message, t, t('processFail') || '처리 실패', lang))
        return
      }
      setGuestEditOpen(false)
      setGuestDirectOpen(false)
      onServed?.()
    } catch (e) {
      await appAlert(i18nTr(tDefault, 'posUnexpectedErrorDetail', { detail: String(e) }))
    } finally {
      setGuestSaving(false)
    }
  }

  const confirmGuestDirectInput = () => {
    const v = parseIntegerInput(guestDirectValue, 0)
    if (v >= 0) void persistGuestCount(Math.max(0, Math.min(99, v)))
    setGuestDirectOpen(false)
  }

  const listExpanded = checkerView.expanded && !isPaidPrepaid
  const [qrBalance, setQrBalance] = useState<QrTableOrderBalance | null>(null)

  const showTableActions = order?.type === 'dine-in' && !listExpanded

  const [hallReprinting, setHallReprinting] = useState(false)
  const handleReprintHallOrder = async () => {
    const orderId = Number(order?.id ?? 0)
    if (!onReprintHallOrder || !Number.isFinite(orderId) || orderId <= 0) return
    setHallReprinting(true)
    try {
      await onReprintHallOrder(orderId)
    } finally {
      setHallReprinting(false)
    }
  }

  const renderTableActions = () => {
    if (!order || !showTableActions) return null
    const canTransfer = allTables.length > 0
    if (!canTransfer && !onReprintHallOrder) return null
    return (
      <>
        {onReprintHallOrder ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 min-w-8 shrink-0 gap-1 px-1.5 text-xs font-semibold"
            disabled={hallReprinting}
            onClick={() => void handleReprintHallOrder()}
            title={t('posHallOrder') || ''}
            aria-label={t('posHallOrder') || undefined}
          >
            <Printer className="h-4 w-4 shrink-0" aria-hidden />
            <span className="hidden @[21rem]/tbl:inline">{t('posHallOrder')}</span>
          </Button>
        ) : null}
        {canTransfer ? (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 min-w-8 shrink-0 gap-1 px-1.5 text-xs font-semibold"
              disabled={emptyTableOptions.length === 0 || transferSubmitting}
              onClick={() => setMoveOpen(true)}
              title={t('posTableMoveBtn') || ''}
              aria-label={t('posTableMoveBtn') || undefined}
            >
              <ArrowRightLeft className="h-4 w-4 shrink-0" aria-hidden />
              <span className="hidden @[21rem]/tbl:inline">{t('posTableMoveBtn')}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 min-w-8 shrink-0 gap-1 px-1.5 text-xs font-semibold"
              title={mergeDisabledByPayment ? (t('posTableMergeHint') || '') : (t('posTableMergeBtn') || '')}
              aria-label={t('posTableMergeBtn') || undefined}
              disabled={
                mergePeerOptions.length === 0 || mergeDisabledByPayment || transferSubmitting
              }
              onClick={() => setMergeOpen(true)}
            >
              <Combine className="h-4 w-4 shrink-0" aria-hidden />
              <span className="hidden @[21rem]/tbl:inline">{t('posTableMergeBtn')}</span>
            </Button>
          </>
        ) : null}
      </>
    )
  }

  const renderGuestCountButton = () => {
    if (!order || order.type !== 'dine-in') return null
    return (
      <button
        type="button"
        className={cn(
          'flex h-10 shrink-0 items-center gap-1 rounded-full border border-sky-500/45 bg-sky-500/[0.08] px-2.5 text-base shadow-sm',
          'transition-colors hover:bg-sky-500/15 active:scale-[0.98]',
          'dark:border-sky-500/35 dark:bg-sky-950/25 dark:hover:bg-sky-950/40',
          guestSaving || String(order.status ?? '').toLowerCase() === 'cancelled'
            ? 'pointer-events-none opacity-50'
            : 'touch-manipulation'
        )}
        title={t('posOrderGuestCount') || ''}
        aria-label={t('posOrderGuestCount') || undefined}
        onClick={openGuestCountEditor}
      >
        <Users className="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-300" aria-hidden />
        <span className="font-semibold tabular-nums text-foreground">{order.guestCount ?? 0}</span>
      </button>
    )
  }

  const renderCheckerViewToolbar = (leading?: ReactNode) => (
    <div className="@container/tbl flex shrink-0 flex-wrap items-center justify-end gap-1">
      <div className="mr-auto flex min-w-0 items-center gap-1">{leading}</div>
      <Button
        type="button"
        variant={listExpanded ? 'secondary' : 'outline'}
        size="sm"
        className={cn('h-8 gap-1 text-xs font-semibold', listExpanded ? 'px-2' : 'w-8 p-0')}
        onClick={checkerView.toggleExpanded}
        aria-label={
          listExpanded
            ? tr('posCheckerListRestore', '원래대로')
            : tr('posCheckerListExpand', '목록 크게')
        }
        title={
          listExpanded
            ? tr('posCheckerListRestore', '원래대로')
            : tr('posCheckerListExpand', '목록 크게')
        }
      >
        {listExpanded ? (
          <Minimize2 className="h-4 w-4 shrink-0" aria-hidden />
        ) : (
          <Maximize2 className="h-4 w-4 shrink-0" aria-hidden />
        )}
        {listExpanded ? (
          <span className="truncate">{tr('posCheckerListRestore', '원래대로')}</span>
        ) : null}
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 w-8 p-0"
        disabled={!checkerView.canZoomOut}
        onClick={checkerView.zoomOut}
        aria-label={tr('posCheckerZoomOut', '글자 작게')}
        title={tr('posCheckerZoomOut', '글자 작게')}
      >
        <ZoomOut className="h-4 w-4" aria-hidden />
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 w-8 p-0"
        disabled={!checkerView.canZoomIn}
        onClick={checkerView.zoomIn}
        aria-label={tr('posCheckerZoomIn', '글자 크게')}
        title={tr('posCheckerZoomIn', '글자 크게')}
      >
        <ZoomIn className="h-4 w-4" aria-hidden />
      </Button>
      <Button
        type="button"
        variant={checkerView.width === 'normal' ? 'outline' : 'secondary'}
        size="sm"
        className="hidden h-8 w-8 p-0 min-[921px]:inline-flex"
        onClick={checkerView.cycleWidth}
        aria-label={tr('posCheckerWidth', '패널 폭')}
        title={tr('posCheckerWidth', '패널 폭')}
      >
        <MoveHorizontal className="h-4 w-4" aria-hidden />
      </Button>
    </div>
  )

  const renderTotalRow = () => {
    const orderTotal = order ? Number(order.total) || 0 : 0
    const qrPaid = Math.max(0, Number(qrBalance?.paymentQr ?? 0) || 0)
    return (
      <div className="shrink-0 space-y-0.5 rounded-lg bg-muted/50 px-3 py-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-baseline gap-2 text-base font-medium">
            <span className="truncate">{t('posTotal') || '합계'}</span>
            <span className="font-bold tabular-nums">{orderTotal.toLocaleString()} ฿</span>
          </span>
          {!listExpanded ? (
            <PosOrderTaxInvoiceStatusButton
              hasTaxInvoice={hasTaxInvoice}
              onOpen={onOpenTaxInvoice}
              t={(key, fallback) => t(key) || fallback || key}
            />
          ) : null}
        </div>
        {qrPaid > 0.005 ? (
          <div className="flex items-baseline justify-between gap-2 text-xs tabular-nums text-muted-foreground">
            <span className="truncate">
              {tOr(tDefault, 'qrTableSessionPaidQr', 'QR 입금')} ฿{qrPaid.toLocaleString()}
            </span>
            <span className="shrink-0 font-semibold text-amber-800 dark:text-amber-300">
              {tOr(tDefault, 'qrTableSessionBalanceDue', '잔액')} ฿
              {Math.max(0, Math.round((orderTotal - qrPaid) * 100) / 100).toLocaleString()}
            </span>
          </div>
        ) : null}
      </div>
    )
  }

  const renderRoundHeader = (itemPos: number) => {
    if (roundCount < 2) return null
    const itemIndex = displayOrder[itemPos]
    const round = lineRounds[itemIndex]
    if (!round) return null
    const prevIndex = itemPos > 0 ? displayOrder[itemPos - 1] : undefined
    if (prevIndex != null && lineRounds[prevIndex]?.round === round.round) return null
    let total = 0
    let served = 0
    displayOrder.forEach((idx) => {
      if (lineRounds[idx]?.round !== round.round) return
      const key = lineKeys[idx] ?? `line-${idx}`
      if (itemCancelled[key]) return
      total += 1
      if (itemServed[key]) served += 1
    })
    const done = total > 0 && served >= total
    const latest = round.round === roundCount
    return (
      <li
        key={`round-${round.round}`}
        className={cn(
          'sticky top-0 z-10 flex items-center justify-between gap-2 rounded-md border px-2 py-1 text-sm font-bold shadow-sm',
          done
            ? 'border-emerald-300 bg-emerald-100 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-100'
            : latest
              ? 'border-amber-400 bg-amber-100 text-amber-950 dark:border-amber-600 dark:bg-amber-950 dark:text-amber-100'
              : 'border-border bg-muted text-foreground'
        )}
      >
        <span className="truncate">{formatPosOrderRoundLabel(round, roundTemplate)}</span>
        <span className="shrink-0 tabular-nums">
          {served}/{total}
        </span>
      </li>
    )
  }

  return (
    <div className="h-full flex flex-col border-l border-border bg-card" data-tour="pos-tour-serving-panel">
      <div className="px-3 py-2.5 border-b flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span
            className={cn(
              'inline-flex h-10 min-w-[2.5rem] max-w-[9rem] shrink-0 items-center justify-center rounded-full border px-2 shadow-sm',
              'border-emerald-600/45 bg-gradient-to-b from-emerald-50/95 to-emerald-100/90 text-emerald-950',
              'dark:border-emerald-500/40 dark:from-emerald-950/55 dark:to-emerald-900/70 dark:text-emerald-50',
              'ring-1 ring-emerald-700/15 dark:ring-emerald-400/20'
            )}
            title={t('posTableLabel') || ''}
          >
            <span className="truncate text-center text-sm font-extrabold leading-none tracking-tight">
              {tableDisplayName}
            </span>
          </span>
          {renderGuestCountButton()}
          {order && (
            <span
              className="min-w-0 truncate text-sm font-semibold tabular-nums text-muted-foreground"
              title={`${t('posOrderTime') || ''} ${formatPosOrderMonthDayTime(order.createdAt, lang)}`}
            >
              {formatPosOrderMonthDayTime(order.createdAt, lang)}
            </span>
          )}
        </div>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className={cn(
            'h-10 w-10 shrink-0 border-2 border-border bg-muted/50 shadow-sm',
            'text-foreground hover:bg-muted hover:text-foreground',
            'dark:bg-muted/30 dark:hover:bg-muted/60'
          )}
          onClick={onClose}
          aria-label={t('posBack') || '뒤로'}
        >
          <ArrowLeft className="h-5 w-5 shrink-0" strokeWidth={2.5} aria-hidden />
        </Button>
      </div>

      {!order ? (
        <div className="flex-1 min-h-0 p-3 flex flex-col gap-3">
          <div className="text-base text-muted-foreground">{t('posNoOrder') || '주문이 없습니다.'}</div>
          {storeCode ? (
            <QrTableSessionPanel
              storeCode={storeCode}
              tableName={String(tableName || '').trim()}
              storeLabel={storeLabel}
              onChanged={onServed}
            />
          ) : null}
        </div>
      ) : (
        <div className="flex-1 min-h-0 p-2.5 flex flex-col gap-2">
          {order.type === 'dine-in' && storeCode && !listExpanded ? (
            <QrTableSessionPanel
              storeCode={storeCode}
              tableName={String(tableName || '').trim()}
              storeLabel={storeLabel}
              onChanged={onServed}
              hideOrderBalance={!isPaidPrepaid}
              onOrderBalanceChange={setQrBalance}
            />
          ) : null}
          {(isPaidPrepaid || fullyPaidButOpen) && showTableActions ? (
            <div className="@container/tbl flex flex-wrap items-center gap-1">{renderTableActions()}</div>
          ) : null}

          {pendingEdcClose && !fullyPaidButOpen && !isPaidPrepaid ? (
            <div className="flex flex-col gap-2 rounded-lg border border-violet-500/40 bg-violet-50 p-3 text-violet-950 dark:bg-violet-950/40 dark:text-violet-100">
              <p className="text-sm font-semibold leading-snug">
                {t('posPendingEdcCloseBanner') ||
                  '카드(EDC) 승인 후 빌이 아직 서버에 안 닫혔습니다. 「결제 완료」를 다시 누르지 마세요.'}
              </p>
              <p className="text-xs tabular-nums text-muted-foreground">
                {(Number(pendingEdcClose.amount) || 0).toLocaleString()} ฿
                {pendingEdcClose.approvalCode ? ` · ${pendingEdcClose.approvalCode}` : ''}
              </p>
              <Button
                type="button"
                className="h-11 w-full text-base font-semibold"
                disabled={closingPendingEdc || closingPaidBill || cancelling}
                onClick={() => setShowPendingEdcDialog(true)}
              >
                {t('posPendingEdcCloseButton') || '승인번호로 빌 마감'}
              </Button>
            </div>
          ) : null}

          {fullyPaidButOpen ? (
            <>
              <div className="flex flex-col gap-1 rounded-lg bg-amber-50 p-3 text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
                <div className="flex items-center gap-2 text-base font-semibold">
                  <CheckCircle className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    {t('posFullyPaidButOpenHint') ||
                      '결제는 완료됐지만 테이블이 아직 열려 있습니다. 아래 버튼으로 마감하세요.'}
                  </span>
                </div>
                <div className="pl-7 text-sm tabular-nums text-muted-foreground">
                  {(Number(order?.total) || 0).toLocaleString()} ฿ ·{' '}
                  {t('posPaymentQr') || 'QR'}{' '}
                  {(Number(order?.paymentQr) || 0).toLocaleString()} ฿
                </div>
              </div>
              {renderTotalRow()}
              <Button
                className="h-11 w-full text-base font-semibold"
                disabled={closingPaidBill || clearingPaymentTender || cancelling}
                onClick={() => {
                  void handleCloseFullyPaidBill()
                }}
              >
                {closingPaidBill
                  ? t('posPaymentProcessing') || '처리 중…'
                  : t('posClosePaidBillButton') || '결제 완료 · 테이블 닫기'}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-10 w-full text-sm"
                disabled={closingPaidBill || clearingPaymentTender || cancelling}
                onClick={() => {
                  void handleClearPaymentTenderForMethodChange()
                }}
              >
                {clearingPaymentTender
                  ? t('posPaymentProcessing') || '처리 중…'
                  : t('posClearPaymentTenderButton') || '결제수단 변경 (QR 미결제)'}
              </Button>
              {canCancel && !listExpanded ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 w-full text-xs text-destructive border-destructive/50 hover:bg-destructive/10"
                  disabled={cancelling || closingPaidBill || clearingPaymentTender || removingItemId !== null}
                  onClick={handleCancelOrder}
                >
                  {t('posOrderCancelFull') || tDefault('posOrderCancelFull')}
                </Button>
              ) : null}
            </>
          ) : isPaidPrepaid ? (
            <>
              <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 text-base rounded-lg bg-muted/50 p-3">
                <CheckCircle className="w-5 h-5 shrink-0" />
                <span>{t('posPrepaidPaid') || '선불 결제 완료'}</span>
                <PosOrderTaxInvoiceStatusButton
                  hasTaxInvoice={hasTaxInvoice}
                  onOpen={onOpenTaxInvoice}
                  t={(key, fallback) => t(key) || fallback || key}
                  className="ml-auto"
                />
              </div>
              <Button
                className="w-full h-11 text-base font-semibold"
                onClick={async () => {
                  if (!order) return
                  try {
                    const id = Number(order.id)
                    const first = await updatePosOrderStatus({ id, status: 'completed' })
                    if (!first.success) {
                      const canRetry = first.statusAlreadyApplied || first.retryAfterQueue
                      const msg = buildLocalizedPosStatusFailureMessage(first, t, t('processFail'), lang)
                      if (!canRetry) {
                        await appAlert(msg)
                        return
                      }
                      if (!await appConfirm(`${msg}\n\n${t('posStatusRetryConfirm')}`)) return
                      const retried = await updatePosOrderStatus({
                        id,
                        status: 'completed',
                        retrySideEffects: true,
                      })
                      if (!retried.success) {
                        await appAlert(buildLocalizedPosStatusFailureMessage(retried, t, t('processFail'), lang))
                        return
                      }
                    }
                    await onLeaveTable?.()
                  } catch (e) {
                    await appAlert(i18nTr(tDefault, 'posUnexpectedErrorDetail', { detail: String(e) }))
                  }
                }}
              >
                {t('posTableLeave') || '퇴장 (테이블 비우기)'}
              </Button>
              {canCancel && (
                <Button variant="outline" size="sm" className="w-full text-destructive border-destructive/50 hover:bg-destructive/10" disabled={cancelling} onClick={handleCancelOrder}>
                  {t('posOrderCancelFull') || t('posOrderCancel') || '전체 취소'}
                </Button>
              )}
            </>
          ) : isServedReadyForPayment ? (
            <>
              {renderCheckerViewToolbar(
                <>
                  <span
                    className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-emerald-600 dark:text-emerald-400"
                    title={t('posTableStatusServed') || '서빙 완료'}
                  >
                    <CheckCircle className="h-4 w-4 shrink-0" />
                    {showTableActions ? null : (
                      <span className="truncate">{t('posTableStatusServed') || '서빙 완료'}</span>
                    )}
                  </span>
                  {renderTableActions()}
                </>
              )}
              <ScrollArea className="flex-1 min-h-0 rounded-md border" data-tour="pos-tour-serving-items">
                <ul className="p-1 space-y-1" style={{ zoom: checkerView.zoom }}>
                  {order.items.map((item) => {
                    const cancelled = itemCancelled[item.id]
                    const optMatch = item.name.match(/^(.+?)\s*\(([^)]+)\)\s*$/)
                    const mainName = optMatch ? optMatch[1].trim() : item.name
                    const optionPart = optMatch ? optMatch[2].trim() : null
                    const noteTrim = (item.note ?? '').trim()
                    const mainNameT = translatePosMenuLineForReceipt(mainName, t)
                    const optionPartT = optionPart ? translatePosMenuLineForReceipt(optionPart, t) : undefined
                    const fullNameT = translatePosMenuLineForReceipt(item.name, t)
                    return (
                      <li
                        key={item.id}
                        className={cn(
                          'grid cursor-default grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 py-1 px-2 rounded-md border border-border/50 transition-shadow',
                          cancelled
                            ? 'bg-rose-50/80 border-rose-300/60 dark:bg-rose-950/20 dark:border-rose-700/40'
                            : 'bg-emerald-50 dark:bg-emerald-950/30 dark:border-emerald-800',
                          selectedLineItemId === item.id &&
                            !cancelled &&
                            'ring-2 ring-primary/45 border-primary/50 bg-primary/5 dark:bg-primary/10'
                        )}
                        onClick={() => {
                          if (cancelled) return
                          setSelectedLineItemId(null)
                        }}
                      >
                        <div className="min-w-0 text-base leading-snug break-words">
                          <button
                            type="button"
                            className="inline rounded-sm text-left font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35"
                            onClick={(e) => {
                              e.stopPropagation()
                              if (cancelled) return
                              setSelectedLineItemId((prev) => (prev === item.id ? null : item.id))
                            }}
                            title={fullNameT}
                          >
                            {mainNameT}
                          </button>
                          {cancelled && (
                            <span className="ml-1.5 text-xs font-semibold text-rose-600 dark:text-rose-300">
                              {t('posLineCancelled') || '취소 처리됨'}
                            </span>
                          )}
                          {optionPart && (
                            <span className="block text-sm leading-tight text-muted-foreground" title={optionPartT}>
                              {optionPartT}
                            </span>
                          )}
                          {noteTrim && (
                            <span
                              className="mt-0.5 line-clamp-2 block text-sm leading-tight text-blue-700 dark:text-blue-300/90"
                              title={noteTrim}
                            >
                              - {noteTrim}
                            </span>
                          )}
                        </div>
                        <div className="flex shrink-0 flex-col items-end whitespace-nowrap leading-tight tabular-nums">
                          <span className="text-base font-bold text-foreground">×{item.quantity}</span>
                          <span className="text-xs text-muted-foreground">
                            {(item.price * item.quantity).toLocaleString()} ฿
                          </span>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </ScrollArea>
              {renderTotalRow()}
              <div className={cn('grid gap-2', addOrderModeActive ? 'grid-cols-1' : 'grid-cols-2')}>
                {!addOrderModeActive && onAddOrder ? (
                  <Button
                    className="h-11 text-base font-semibold bg-amber-600 hover:bg-amber-700 text-white"
                    onClick={onAddOrder}
                  >
                    {t('posAddOrderButton') || '추가 주문'}
                  </Button>
                ) : null}
                <Button className="h-11 text-base font-semibold" onClick={handlePayClick}>
                  {t('posPayButton') || '결제'}
                </Button>
              </div>
              {canCancel && !listExpanded && (
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs text-destructive border-destructive/50 hover:bg-destructive/10"
                    disabled={
                      cancelling ||
                      removingItemId !== null ||
                      !canStartPosLinePartialCancel(order)
                    }
                    onClick={() => {
                      void handlePartialCancel()
                    }}
                  >
                    {t('posOrderCancelPartial') || tDefault('posOrderCancelPartial')}
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    className="h-8 text-xs disabled:opacity-50"
                    disabled={cancelling || removingItemId !== null}
                    onClick={handleCancelOrder}
                  >
                    {t('posOrderCancelFull') || tDefault('posOrderCancelFull')}
                  </Button>
                </div>
              )}
            </>
          ) : (
            <>
              {renderCheckerViewToolbar(renderTableActions())}
              <ScrollArea className="flex-1 min-h-0 rounded-md border" data-tour="pos-tour-serving-items">
                <ul className="p-1 space-y-1" style={{ zoom: checkerView.zoom }}>
                  {displayOrder.map((itemIndex, itemPos) => {
                    const item = displayItems[itemIndex]
                    const lineKey = lineKeys[itemIndex] ?? `line-${itemIndex}`
                    const served = itemServed[lineKey]
                    const cancelled = itemCancelled[lineKey]
                    const optMatch = item.name.match(/^(.+?)\s*\(([^)]+)\)\s*$/)
                    const mainName = optMatch ? optMatch[1].trim() : item.name
                    const optionPart = optMatch ? optMatch[2].trim() : null
                    const noteTrim = (item.note ?? '').trim()
                    const hasSetChildren = Array.isArray(item.promoItems) && item.promoItems.length > 0
                    const mainNameT = translatePosMenuLineForReceipt(mainName, t)
                    const optionPartT = optionPart ? translatePosMenuLineForReceipt(optionPart, t) : undefined
                    const fullNameT = translatePosMenuLineForReceipt(item.name, t)
                    return (
                      <Fragment key={lineKey}>
                      {renderRoundHeader(itemPos)}
                      <li
                        className={cn(
                          'grid cursor-default grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 gap-y-1 py-1 px-2 rounded-md border border-border/50 transition-shadow',
                          cancelled && 'bg-rose-50/80 border-rose-300/60 dark:bg-rose-950/20 dark:border-rose-700/40',
                          served && 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800',
                          selectedLineItemId === lineKey &&
                            'ring-2 ring-primary/45 border-primary/50 bg-primary/5 dark:bg-primary/10'
                        )}
                        onClick={() => {
                          if (cancelled) return
                          setSelectedLineItemId(null)
                        }}
                      >
                        <div className="min-w-0 text-base leading-snug break-words">
                          <button
                            type="button"
                            className="inline rounded-sm text-left font-medium hover:underline"
                            onClick={(e) => {
                              e.stopPropagation()
                              if (cancelled) return
                              setSelectedLineItemId((prev) => (prev === lineKey ? null : lineKey))
                            }}
                            title={fullNameT}
                          >
                            {mainNameT}
                          </button>
                          {cancelled && (
                            <span className="ml-1.5 text-xs font-semibold text-rose-600 dark:text-rose-300">
                              {t('posLineCancelled') || '취소 처리됨'}
                            </span>
                          )}
                          {optionPart && (
                            <span className="block text-sm leading-tight text-muted-foreground" title={optionPartT}>
                              {optionPartT}
                            </span>
                          )}
                          {noteTrim && (
                            <span
                              className="mt-0.5 line-clamp-2 block text-sm leading-tight text-blue-700 dark:text-blue-300/90"
                              title={noteTrim}
                            >
                              - {noteTrim}
                            </span>
                          )}
                        </div>
                        <div className="flex shrink-0 flex-col items-end whitespace-nowrap leading-tight tabular-nums">
                          <span className="text-base font-bold text-foreground">×{item.quantity}</span>
                          <span className="text-xs text-muted-foreground">
                            {(item.price * item.quantity).toLocaleString()} ฿
                          </span>
                        </div>
                        <Button
                          size="sm"
                          variant={served ? 'default' : 'outline'}
                          className="shrink-0 h-9 w-9 p-0"
                          onClick={(e) => {
                            e.stopPropagation()
                            void toggleItemServed(lineKey)
                          }}
                          disabled={Boolean(savingItemIds[lineKey]) || removingItemId !== null || cancelled}
                          aria-label={
                            served
                              ? (t('cancel') || '취소')
                              : serveActionLabel
                          }
                        >
                          {served ? <Check className="w-5 h-5" /> : <CheckCircle className="w-5 h-5" />}
                        </Button>
                        {hasSetChildren && (
                          <div className="col-span-3 grid w-full grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-1 overflow-hidden rounded-md border border-border/50 bg-background/70 p-1">
                            {item.promoItems!.flatMap((line, idx) => {
                              const qty = Math.max(1, Math.trunc(Number(line.quantity ?? 1) || 1))
                              const menuId = String(line.menuId ?? '').trim()
                              const menuLabel = menuId
                                ? resolvePosOrderItemMenuDisplayName(
                                    {
                                      id: menuId,
                                      name: String(line.menuName ?? menuId).trim() || menuId,
                                      menuId,
                                    },
                                    menusFromProps
                                  )
                                : `Set ${idx + 1}`
                              const optName = String(line.optionName ?? '').trim()
                              const optId = String(line.optionId ?? '').trim()
                              const childLabel = optName || (optId ? `${menuLabel} (${optId})` : menuLabel)
                              return Array.from({ length: qty }).map((_, n) => {
                                const childKey = buildPosSetChildKey(line, idx, n)
                                const mapKey = `${lineKey}::${childKey}`
                                const childDone = Boolean(itemChildServed[mapKey])
                                return (
                                  <button
                                    key={`${lineKey}-${childKey}`}
                                    type="button"
                                    className={cn(
                                      'grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-1 rounded pl-2 pr-0.5 py-1.5 text-left text-base font-medium transition-colors',
                                      childDone
                                        ? 'bg-emerald-100/80 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                                        : 'bg-muted/50 text-muted-foreground hover:bg-muted'
                                    )}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      void toggleSetChildServed(lineKey, childKey)
                                    }}
                                    disabled={Boolean(savingItemIds[lineKey]) || removingItemId !== null || cancelled}
                                  >
                                    <span className="truncate pr-1">{translatePosMenuLineForReceipt(childLabel, t)}</span>
                                    {childDone ? <Check className="h-5 w-5 shrink-0" /> : <CheckCircle className="h-5 w-5 shrink-0" />}
                                  </button>
                                )
                              })
                            })}
                          </div>
                        )}
                      </li>
                      </Fragment>
                    )
                  })}
                </ul>
              </ScrollArea>
              {renderTotalRow()}

              <Button
                data-tour="pos-tour-serving-complete"
                onClick={handleServeComplete}
                className="w-full h-11 text-base font-semibold"
                disabled={!allServed}
              >
                <CheckCircle className="w-4 h-4 mr-2" />
                {allServed
                  ? t('posTableStatusServed') || '서빙 완료'
                  : `${t('posTableStatusServed') || '서빙 완료'} (${servedCount}/${activeItems.length || order.items.length})`}
              </Button>
              <div className={cn('grid gap-2', addOrderModeActive ? 'grid-cols-1' : 'grid-cols-2')}>
                {!addOrderModeActive && onAddOrder ? (
                  <Button
                    className="h-11 text-base font-semibold bg-amber-600 hover:bg-amber-700 text-white"
                    onClick={onAddOrder}
                  >
                    {t('posAddOrderButton') || '추가 주문'}
                  </Button>
                ) : null}
                <Button className="h-11 text-base font-semibold" onClick={handlePayClick}>
                  {t('posPayButton') || '결제'}
                </Button>
              </div>
              {canCancel && !listExpanded && (
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs text-destructive border-destructive/50 hover:bg-destructive/10"
                    disabled={
                      cancelling ||
                      removingItemId !== null ||
                      !canStartPosLinePartialCancel(order)
                    }
                    onClick={() => { void handlePartialCancel() }}
                  >
                    {t('posOrderCancelPartial') || tDefault('posOrderCancelPartial')}
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    className="h-8 text-xs disabled:opacity-50"
                    disabled={cancelling || removingItemId !== null}
                    onClick={handleCancelOrder}
                  >
                    {t('posOrderCancelFull') || tDefault('posOrderCancelFull')}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      <Dialog open={moveOpen} onOpenChange={setMoveOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('posTableMoveTitle') || '테이블 이동'}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">{t('posTableMoveHint') || ''}</p>
          {emptyTableOptions.length === 0 ? (
            <p className="text-sm text-amber-700 dark:text-amber-400 py-2">{t('posTableMoveEmpty') || ''}</p>
          ) : (
            <div className="space-y-2 py-2">
              <Label className="text-xs font-semibold">{t('posTableMoveTarget') || '이동할 테이블'}</Label>
              <Select value={moveTargetName} onValueChange={setMoveTargetName}>
                <SelectTrigger className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {emptyTableOptions.map((tab) => (
                    <SelectItem key={tab.id} value={String(tab.name ?? '').trim()}>
                      {translateReceiptTableDisplayName(String(tab.name ?? ''), t)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                className="w-full"
                disabled={!moveTargetName || transferSubmitting}
                onClick={() => { void handleTableMove() }}
              >
                {transferSubmitting ? '…' : (t('posTableMoveConfirm') || '이동')}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={mergeOpen} onOpenChange={setMergeOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('posTableMergeTitle') || '테이블 합석'}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">{t('posTableMergeHint') || ''}</p>
          <p className="text-xs text-muted-foreground border-l-2 border-muted pl-2">
            {t('posTableMergeLineRuleHint') || ''}
          </p>
          {mergePeerOptions.length === 0 ? (
            <p className="text-sm text-amber-700 dark:text-amber-400 py-2">{t('posTableMergeNoPeer') || ''}</p>
          ) : (
            <div className="space-y-3 py-2">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">{t('posTableMergePickTable') || ''}</Label>
                <Select value={mergeTargetId} onValueChange={setMergeTargetId}>
                  <SelectTrigger className="h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {mergePeerOptions.map((tab) => (
                      <SelectItem key={tab.id} value={String(tab.id)}>
                        {translateReceiptTableDisplayName(String(tab.name ?? ''), t)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {mergePeerIsTakeout ? (
                <p className="text-xs text-muted-foreground border-l-2 border-muted pl-2">
                  {t('posTableMergeTakeoutIntoCurrentOnly') || tDefault('posTableMergeTakeoutIntoCurrentOnly')}
                </p>
              ) : null}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">{t('posTableMergeDirection') || ''}</Label>
                <Select
                  value={mergeDirection}
                  onValueChange={(v) =>
                    setMergeDirection(v === 'into_current' ? 'into_current' : 'into_selected')
                  }
                >
                  <SelectTrigger className="h-auto min-h-10 py-2 whitespace-normal text-left">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {!mergePeerIsTakeout ? (
                      <SelectItem value="into_selected">{t('posTableMergeIntoSelected') || ''}</SelectItem>
                    ) : null}
                    <SelectItem value="into_current">{t('posTableMergeIntoCurrent') || ''}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Button
                className="w-full"
                disabled={!mergeTargetId || transferSubmitting}
                onClick={() => { void handleTableMerge() }}
              >
                {transferSubmitting ? '…' : (t('posTableMergeConfirm') || '합석')}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={guestEditOpen}
        onOpenChange={(open) => {
          if (guestSaving) return
          setGuestEditOpen(open)
          if (!open) setGuestDirectOpen(false)
        }}
      >
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>{t('posOrderGuestCount') || '손님 수'}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3 py-2">
            <p className="text-xs text-muted-foreground">{tr('posTableGuestTapHint', '숫자를 선택하거나 직접 입력하세요.')}</p>
            <Select
              value={(() => {
                const n = Math.max(0, Math.min(99, Math.trunc(Number(order?.guestCount ?? 0) || 0)))
                if (n === 0) return '__zero__'
                if (n >= 1 && n <= 9) return String(n)
                return '__direct__'
              })()}
              onValueChange={(v) => {
                if (v === '__zero__') void persistGuestCount(0)
                else if (v === '__direct__') {
                  const cur = Math.max(0, Math.min(99, Math.trunc(Number(order?.guestCount ?? 0) || 0)))
                  setGuestDirectValue(String(cur > 9 ? cur : 10))
                  setGuestDirectOpen(true)
                } else void persistGuestCount(Number(v))
              }}
              disabled={guestSaving}
            >
              <SelectTrigger className="h-11 border-sky-600/35 bg-background/90 dark:border-sky-500/40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__zero__">0</SelectItem>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n}
                  </SelectItem>
                ))}
                <SelectItem value="__direct__">{t('posGuestDirectInput') || '직접 입력'}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" disabled={guestSaving} onClick={() => setGuestEditOpen(false)}>
              {t('posCancel') ?? '취소'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={guestDirectOpen} onOpenChange={(o) => !guestSaving && setGuestDirectOpen(o)}>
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
              className="tabular-nums"
              value={guestDirectValue}
              onChange={(e) => setGuestDirectValue(formatIntegerInputDisplay(e.target.value, 2))}
              onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), confirmGuestDirectInput())}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setGuestDirectOpen(false)}>
              {t('posCancel') ?? '취소'}
            </Button>
            <Button type="button" size="sm" disabled={guestSaving} onClick={() => void confirmGuestDirectInput()}>
              {t('posConfirm') || '확인'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <PosLineCancelQtyDialog
        open={cancelQtyDialogOpen}
        onOpenChange={setCancelQtyDialogOpen}
        item={cancelQtyTargetItem}
        displayName={
          cancelQtyTargetItem
            ? translatePosMenuLineForReceipt(cancelQtyTargetItem.name, t)
            : ''
        }
        allItems={order?.items ?? []}
        submitting={removingItemId !== null}
        onConfirm={(cq) => {
          if (!selectedLineItemId) return
          void applyLineCancel(selectedLineItemId, cq, false)
        }}
      />

      <PosManualEdcConfirmDialog
        open={showPendingEdcDialog}
        onOpenChange={(open) => {
          if (!closingPendingEdc) setShowPendingEdcDialog(open)
        }}
        cardAmountBaht={Math.max(
          0,
          Number(pendingEdcClose?.amount) ||
            Math.max(0, (Number(order?.total) || 0) - (order ? orderPaymentsSum(order) : 0)) ||
            Number(order?.total) ||
            0
        )}
        loading={closingPendingEdc}
        initialApprovalCode={pendingEdcClose?.approvalCode || ''}
        initialTraceNo={pendingEdcClose?.traceNo || ''}
        onConfirm={(payload) => void handleConfirmPendingEdcClose(payload)}
      />
    </div>
  )
}

