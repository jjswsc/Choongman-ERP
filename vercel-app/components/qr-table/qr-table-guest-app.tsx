'use client'

import * as React from 'react'
import { createPortal } from 'react-dom'
import {
  qrTableCallStaff,
  qrTableClaimSession,
  qrTableGetMenus,
  qrTableGetOrder,
  qrTableGetSession,
  qrTableIssueBillQr,
  qrTableIssueEntryQr,
  qrTableIssueExtrasQr,
  qrTableLinkMember,
  qrTableOpenSession,
  qrTablePollBillPay,
  qrTablePollEntryPay,
  qrTablePollExtrasPay,
  qrTableSubmitCart,
} from '@/lib/api-client/qr-table'
import type { QrBuffetTier, QrOrderStoreSettings, QrTableSession } from '@/lib/qr-table-types'
import { buffetTierDisplayName } from '@/lib/qr-table-types'
import { isQrBillPayAmountStale } from '@/lib/qr-table-bill-pay'
import {
  aggregateQrGuestSentLines,
  qrGuestCartLineKey,
  qrGuestMenuNeedsOptionPicker,
  type QrGuestMenuOption,
} from '@/lib/qr-table-guest-menu'
import {
  formatQrPromoSelectionSummary,
  qrPromoNeedsGuestChoice,
  type QrGuestPromoCompose,
  type QrPromoPick,
} from '@/lib/qr-table-promo'
import { QrTableGuestSetSheet } from '@/components/qr-table/qr-table-guest-set-sheet'
import {
  QrTableGuestBillPaidScreen,
  QrTableGuestBillPaySheet,
  QrTableGuestOrderDoneScreen,
  QrTableGuestOrderHistorySheet,
  QrTableGuestOrderStatusSheet,
  latestOrderTimeLabel,
} from '@/components/qr-table/qr-table-guest-journey'
import {
  normalizeQrGuestLang,
  qrGuestLangOption,
  qrGuestT,
  QR_GUEST_LANG_OPTIONS,
  type QrGuestLang,
} from '@/lib/i18n-qr-table-guest'
import {
  QrTableGuestMemberLoginSheet,
  type QrGuestMemberInfo,
} from '@/components/qr-table/qr-table-guest-member-sheet'
import { QrTableGuestOptionSheet, type QrGuestOptionPick } from '@/components/qr-table/qr-table-guest-option-sheet'
import { QrTableGuestCategoryNav } from '@/components/qr-table/qr-table-guest-category-nav'
import { QrTableGuestCategoryHome } from '@/components/qr-table/qr-table-guest-category-home'
import { QrTableGuestScrollRow } from '@/components/qr-table/qr-table-guest-scroll-row'
import {
  formatQrGuestTableLabel,
  isQrGuestCategoryHomeEnabled,
  pickQrGuestCategoryImageRaw,
} from '@/lib/qr-table-guest-category-home'
import { isQrGuestCompactHeaderEnabled } from '@/lib/qr-table-guest-compact-header'
import type { QrGuestBackAction, QrGuestBackSnapshot } from '@/lib/qr-table-guest-hardware-back'
import { useQrGuestHardwareBack } from '@/lib/use-qr-guest-hardware-back'
import { QrGuestMenuThumb } from '@/components/qr-table/qr-guest-menu-thumb'
import {
  QR_GUEST_CATEGORY_THUMB_WIDTH,
  toQrGuestMenuThumbHref,
} from '@/lib/pos-menu-image-url'
import { orderPosMainCategoryTabs, uniqueSubcategoriesForMainMenu } from '@/lib/pos-promo-constants'
import { emptyPosCategoryTabOrder, sanitizePosCategoryTabOrder, type PosCategoryTabOrder } from '@/lib/pos-category-tab-order'
import { QrTableGuestSwipeSheet } from '@/components/qr-table/qr-table-guest-swipe-sheet'
import { PosQrGuidelineCard } from '@/components/pos/pos-qr-guideline-card'
import type { PosMenu, PosMenuOption } from '@/lib/api-client'
import {
  posMenuGuestSearchHaystack,
  resolvePosMenuGuestLabel,
  resolvePosMenuGuestName,
  type PosMenuGuestI18nMap,
} from '@/lib/pos-menu-guest-i18n'
import { translateQrGuestDescriptions, uniqueQrGuestDescriptions } from '@/lib/qr-table-guest-translate'
import { QR_TABLE_GUEST_PAY_POLL_MS } from '@/lib/qr-table-poll-interval'
import { QR_STAFF_CALL_BILL, QR_STAFF_CALL_HELP } from '@/lib/qr-table-staff-call'
import QRCode from 'qrcode'

type MenuItem = {
  menuId: number
  name: string
  nameI18n?: PosMenuGuestI18nMap
  code?: string
  price: number
  listPrice: number
  imageUrl: string
  soldOut?: boolean
  /** Banban 피커에서만 숨김 (단품 soldOut 과 분리) */
  banbanFlavorSoldOut?: boolean
  buffetIncluded: boolean
  description: string
  descriptionDefault?: string
  descriptionI18n?: PosMenuGuestI18nMap
  category: string
  categoryMain: string
  isBanban?: boolean
  banbanFlavorMenuIds?: string[]
  optionSelectionGroups?: string[]
  optionSelectionConfig?: PosMenu['optionSelectionConfig']
  options?: QrGuestMenuOption[]
  promo?: QrGuestPromoCompose | null
}

type CartLine = {
  key: string
  menuId: number
  qty: number
  optionIds: number[]
  optionName: string
  menuId1?: number
  menuId2?: number
  promoPicks?: QrPromoPick[]
  setDetail?: string
  note?: string
}

/** 서버 `submitQrCart`도 200자로 자른다. */
const QR_GUEST_LINE_NOTE_MAX = 200

const qrGuestHeaderActionBtnClass =
  'inline-flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 py-1.5 text-center text-[11px] font-bold leading-tight shadow-sm touch-manipulation disabled:opacity-50'

/** office 파일럿: 아이콘만 한 줄 — 터치 영역은 유지하고 세로 카드 행을 없앤다 */
const qrGuestHeaderCompactBtnClass =
  'relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-[var(--qr-brand,#b45309)] shadow-sm touch-manipulation disabled:opacity-50'

function QrGuestHeaderIcon({ children }: { children: React.ReactNode }) {
  return (
    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--qr-brand,#b45309)]/12 text-[var(--qr-brand,#b45309)]">
      {children}
    </span>
  )
}

function QrGuestIconMember() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
      <path d="M20 21a8 8 0 0 0-16 0" strokeLinecap="round" />
      <circle cx="12" cy="8" r="3.5" />
    </svg>
  )
}

function QrGuestIconOrders() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
      <path d="M8 6h11M8 12h11M8 18h11" strokeLinecap="round" />
      <path d="M5 6h.01M5 12h.01M5 18h.01" strokeLinecap="round" />
    </svg>
  )
}

function QrGuestIconCallStaff() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
      <path d="M6 9a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M10 21h4" strokeLinecap="round" />
    </svg>
  )
}

type OrderSummaryItem = {
  id?: string
  menuId?: string | number
  name?: string
  qty?: number
  quantity?: number
  price?: number
  buffetIncluded?: boolean
  cancelled?: boolean
  cancelledAt?: string
  addedAt?: string
  servedAt?: string
  imageUrl?: string
  isBuffetEntry?: boolean
}

type OrderSummaryState = {
  orderId: number | null
  subtotal: number
  total: number
  paymentQr: number
  balanceDue: number
  items: OrderSummaryItem[]
}

function toOrderSummary(order: {
  orderId?: number | null
  subtotal?: number
  total?: number
  paymentQr?: number
  balanceDue?: number
  items?: unknown
}): OrderSummaryState {
  return {
    orderId: order.orderId != null && Number(order.orderId) > 0 ? Number(order.orderId) : null,
    subtotal: Number(order.subtotal || 0),
    total: Number(order.total || 0),
    paymentQr: Number(order.paymentQr || 0),
    balanceDue: Number(order.balanceDue || 0),
    items: (Array.isArray(order.items) ? order.items : []) as OrderSummaryItem[],
  }
}

function GuestLangPickerGrid({
  lang,
  onChange,
  compact,
}: {
  lang: QrGuestLang
  onChange: (next: QrGuestLang) => void
  compact?: boolean
}) {
  if (compact) {
    return (
      <div className="flex flex-wrap gap-1.5">
        {QR_GUEST_LANG_OPTIONS.map((opt) => {
          const selected = lang === opt.id
          return (
            <button
              key={opt.id}
              type="button"
              className={`min-h-9 rounded-full px-3 text-sm font-bold touch-manipulation ${
                selected
                  ? 'bg-[var(--qr-brand,#b45309)] text-white shadow-sm'
                  : 'bg-white text-stone-800 ring-1 ring-amber-200'
              }`}
              onClick={() => onChange(opt.id)}
            >
              {opt.hint}
            </button>
          )
        })}
      </div>
    )
  }
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {QR_GUEST_LANG_OPTIONS.map((opt) => {
        const selected = lang === opt.id
        return (
          <button
            key={opt.id}
            type="button"
            className={`flex min-h-10 flex-col items-center justify-center rounded-xl px-1.5 py-1.5 text-center touch-manipulation ${
              selected
                ? 'bg-[var(--qr-brand,#b45309)] text-white shadow-sm'
                : 'bg-white text-stone-800 ring-1 ring-amber-200'
            }`}
            onClick={() => onChange(opt.id)}
          >
            <span className={`text-[11px] font-bold leading-none ${selected ? 'text-white/80' : 'text-stone-400'}`}>
              {opt.hint}
            </span>
            <span className="mt-0.5 max-w-full truncate text-[12px] font-semibold leading-tight">{opt.label}</span>
          </button>
        )
      })}
    </div>
  )
}

function GuestLangSheet({
  open,
  lang,
  onChange,
  onClose,
}: {
  open: boolean
  lang: QrGuestLang
  onChange: (next: QrGuestLang) => void
  onClose: () => void
}) {
  if (!open || typeof document === 'undefined') return null
  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/45 p-0"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-label={qrGuestT(lang, 'languageBar')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center pt-2.5">
          <span className="h-1.5 w-10 rounded-full bg-stone-200" />
        </div>
        <p className="px-4 pb-1 pt-1 text-base font-semibold">{qrGuestT(lang, 'languageBar')}</p>
        <div className="overflow-y-auto overscroll-contain px-4 pb-3">
          <GuestLangPickerGrid
            lang={lang}
            onChange={(next) => {
              onChange(next)
              onClose()
            }}
          />
        </div>
      </div>
    </div>,
    document.body
  )
}

function GuestLangHeaderButton({
  lang,
  onClick,
}: {
  lang: QrGuestLang
  onClick: () => void
}) {
  const current = qrGuestLangOption(lang)
  return (
    <button
      type="button"
      className="inline-flex min-h-8 shrink-0 items-center gap-0.5 rounded-full bg-[#fff7ed] px-2 py-1 text-[11px] font-bold text-stone-800 shadow-sm ring-1 ring-amber-400 touch-manipulation"
      aria-label={qrGuestT(lang, 'languageBar')}
      aria-haspopup="dialog"
      onClick={onClick}
    >
      <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" aria-hidden>
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.75" />
        <path
          d="M3 12h18M12 3c2.5 3 3.8 6 3.8 9s-1.3 6-3.8 9c-2.5-3-3.8-6-3.8-9S9.5 6 12 3Z"
          stroke="currentColor"
          strokeWidth="1.75"
        />
      </svg>
      {current.hint}
    </button>
  )
}

function GuestPayPlainQrImg({
  payload,
  alt,
  className,
}: {
  payload: string
  alt: string
  className?: string
}) {
  const [src, setSrc] = React.useState('')
  React.useEffect(() => {
    let cancelled = false
    if (!payload) {
      setSrc('')
      return
    }
    void QRCode.toDataURL(payload, { width: 280, margin: 1, errorCorrectionLevel: 'M' })
      .then((url) => {
        if (!cancelled) setSrc(url)
      })
      .catch(() => {
        if (!cancelled) setSrc('')
      })
    return () => {
      cancelled = true
    }
  }, [payload])
  if (!src) {
    return <div className={`${className || ''} animate-pulse rounded-xl bg-stone-100`} aria-hidden />
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img alt={alt} className={className} src={src} />
}

function GuestPayQrImg({
  payload,
  alt,
  className,
}: {
  payload: string
  alt: string
  className?: string
}) {
  const raw = String(payload || '').trim()
  if (raw.startsWith('000201')) {
    return (
      <div className="mx-auto w-fit">
        <PosQrGuidelineCard payload={raw} kind="THAI_QR" qrClassName="w-[224px] h-[224px]" />
      </div>
    )
  }
  return <GuestPayPlainQrImg payload={payload} alt={alt} className={className} />
}

type Step = 'boot' | 'tier' | 'pay_entry' | 'wait_staff' | 'category_home' | 'menu' | 'error'

const AUTH_KEY = 'cm_qr_table_session_auth'
const LANG_KEY = 'cm_qr_table_guest_lang'

function brandCss(settings: QrOrderStoreSettings | null): React.CSSProperties {
  const brand = String(settings?.printBrandColor || '').trim() || '#b45309'
  const accent = String(settings?.printAccentColor || '').trim() || '#faf7f2'
  return {
    ['--qr-brand' as string]: brand,
    ['--qr-accent' as string]: accent,
  }
}

export function QrTableGuestApp({ token }: { token: string }) {
  const [step, setStep] = React.useState<Step>('boot')
  const [error, setError] = React.useState('')
  const [toast, setToast] = React.useState('')
  const [settings, setSettings] = React.useState<QrOrderStoreSettings | null>(null)
  const [tiers, setTiers] = React.useState<QrBuffetTier[]>([])
  const [tableName, setTableName] = React.useState('')
  const [storeCode, setStoreCode] = React.useState('')
  const [guestCount, setGuestCount] = React.useState(2)
  const [tierId, setTierId] = React.useState<number>(0)
  const [entryChoice, setEntryChoice] = React.useState<'prepay' | 'postpay'>('postpay')
  const [extrasChoice, setExtrasChoice] = React.useState<'prepay' | 'postpay'>('postpay')
  const [sessionAuth, setSessionAuth] = React.useState('')
  const [session, setSession] = React.useState<QrTableSession | null>(null)
  const [includedMenus, setIncludedMenus] = React.useState<MenuItem[]>([])
  const [extraMenus, setExtraMenus] = React.useState<MenuItem[]>([])
  const [categoryTabOrder, setCategoryTabOrder] = React.useState<PosCategoryTabOrder>(emptyPosCategoryTabOrder)
  const [cart, setCart] = React.useState<CartLine[]>([])
  const [editingNoteKey, setEditingNoteKey] = React.useState<string | null>(null)
  const [optionMenu, setOptionMenu] = React.useState<MenuItem | null>(null)
  const [setMenu, setSetMenu] = React.useState<MenuItem | null>(null)
  const [tab, setTab] = React.useState<'included' | 'extras'>('included')
  const [mainCategory, setMainCategory] = React.useState('')
  const [subCategory, setSubCategory] = React.useState('')
  /** 카테고리 홈 배너: 대표/신메뉴 컬렉션 (카테고리 필터 대신) */
  const [homeCollection, setHomeCollection] = React.useState<'featured' | 'new' | null>(null)
  const [search, setSearch] = React.useState('')
  const [qrPayload, setQrPayload] = React.useState('')
  const [qrAmount, setQrAmount] = React.useState(0)
  const [busy, setBusy] = React.useState(false)
  const [cartSheetOpen, setCartSheetOpen] = React.useState(false)
  const [finalConfirmOpen, setFinalConfirmOpen] = React.useState(false)
  const [orderDoneOpen, setOrderDoneOpen] = React.useState(false)
  const [statusOpen, setStatusOpen] = React.useState(false)
  const [billPayOpen, setBillPayOpen] = React.useState(false)
  /** 미로그인 시 포인트 유도 → 건너뛰면 할인 안내 → QR */
  const [billPayMemberNudge, setBillPayMemberNudge] = React.useState(false)
  /** 할인 안내를 먼저 보여 주고, 손님이 계속을 눌러야 QR 발급 */
  const [billPayNotice, setBillPayNotice] = React.useState(false)
  /** 결제 플로우에서 연 회원 로그인 — 성공 시 할인 안내로 */
  const [memberLoginFromBillPay, setMemberLoginFromBillPay] = React.useState(false)
  const [billPaidOpen, setBillPaidOpen] = React.useState(false)
  const [billQrPayload, setBillQrPayload] = React.useState('')
  const [billQrAmount, setBillQrAmount] = React.useState(0)
  const [member, setMember] = React.useState<QrGuestMemberInfo | null>(null)
  const [memberLoginOpen, setMemberLoginOpen] = React.useState(false)
  const [memberBusy, setMemberBusy] = React.useState(false)
  const [memberError, setMemberError] = React.useState('')
  const [memberLinked, setMemberLinked] = React.useState(false)
  const submitLockRef = React.useRef(false)
  /** 주문 홈 진입 직전 메뉴+주문 병렬 prefetch — step effect와 동일 결과를 재사용 */
  const orderingCatalogPrefetchRef = React.useRef<{
    auth: string
    promise: Promise<{
      menus: Awaited<ReturnType<typeof qrTableGetMenus>>
      order: Awaited<ReturnType<typeof qrTableGetOrder>>
    }>
  } | null>(null)
  const [callOpen, setCallOpen] = React.useState(false)
  const [historyOpen, setHistoryOpen] = React.useState(false)
  const [orderSummary, setOrderSummary] = React.useState<OrderSummaryState | null>(null)
  const [lang, setLang] = React.useState<QrGuestLang>('th')
  const [langSheetOpen, setLangSheetOpen] = React.useState(false)
  const [descByLang, setDescByLang] = React.useState<Record<string, Record<string, string>>>({})
  const extrasPayPollRef = React.useRef<number | null>(null)
  const billPayPollRef = React.useRef<number | null>(null)

  const prefetchOrderingCatalog = React.useCallback((auth: string) => {
    type CatalogBundle = {
      menus: Awaited<ReturnType<typeof qrTableGetMenus>>
      order: Awaited<ReturnType<typeof qrTableGetOrder>>
    }
    const key = String(auth || '').trim()
    if (!key) {
      return Promise.resolve({
        menus: { success: false, message: 'session_required' },
        order: { success: false },
      } satisfies CatalogBundle)
    }
    const existing = orderingCatalogPrefetchRef.current
    if (existing?.auth === key) return existing.promise
    const promise: Promise<CatalogBundle> = Promise.all([
      qrTableGetMenus(key),
      qrTableGetOrder(key),
    ]).then(([menus, order]) => ({ menus, order }))
    orderingCatalogPrefetchRef.current = { auth: key, promise }
    return promise
  }, [])

  const clearExtrasPayPoll = React.useCallback(() => {
    if (extrasPayPollRef.current != null) {
      window.clearInterval(extrasPayPollRef.current)
      extrasPayPollRef.current = null
    }
  }, [])

  const clearBillPayPoll = React.useCallback(() => {
    if (billPayPollRef.current != null) {
      window.clearInterval(billPayPollRef.current)
      billPayPollRef.current = null
    }
  }, [])

  React.useEffect(
    () => () => {
      clearExtrasPayPoll()
      clearBillPayPoll()
    },
    [clearExtrasPayPoll, clearBillPayPoll]
  )

  const g = React.useCallback((key: string) => qrGuestT(lang, key), [lang])

  const goToOrderingHome = React.useCallback((_code?: string) => {
    setStep(isQrGuestCategoryHomeEnabled() ? 'category_home' : 'menu')
  }, [])

  const categoryHomeEnabled = isQrGuestCategoryHomeEnabled(storeCode)
  const compactHeaderEnabled = isQrGuestCompactHeaderEnabled(storeCode)

  function humanizeApiError(raw: string): string {
    const msg = String(raw || '').trim()
    if (!msg) return g('cannotOpen')
    if (msg === 'store_disabled') return g('storeDisabled')
    if (msg === 'staff_open_required') return g('staffOpenRequired')
    if (msg === 'session_expired' || msg === 'session_closed' || msg.includes('expired')) return g('sessionExpired')
    if (msg === 'session_forbidden' || msg === 'session_required') return g('sessionForbidden')
    if (msg === 'session_device_limit') return g('sessionDeviceLimit')
    if (msg === 'invalid_token') return g('invalidToken')
    if (msg === 'option_required' || msg.startsWith('option_not_')) return g('optionRequired')
    if (msg === 'promo_choice_required') return g('setChoiceRequired')
    if (msg === 'banban_required' || msg === 'banban_flavor_missing') return g('banbanRequired')
    if (msg === 'order_already_paid' || msg === 'already_paid') return g('orderAlreadyPaid')
    if (msg === 'guest_pay_disabled') return g('guestPayDisabled')
    if (msg === 'nothing_to_pay') return g('nothingToPay')
    if (msg === 'extras_pay_pending') return g('extrasPayPending')
    if (msg === 'member_conflict') return g('memberConflict')
    if (msg === 'member_tenant_mismatch') return g('memberTenantMismatch')
    if (msg === 'member_required') return g('memberRequired')
    if (msg === 'not_found' || msg === 'login_not_found') return g('memberNotFound')
    if (msg === 'missing_phone') return g('memberMissingPhone')
    if (msg === 'missing_birth') return g('memberMissingBirth')
    if (msg === 'inactive') return g('memberInactive')
    if (msg === 'rate_limited') return g('memberRateLimited')
    return msg
  }

  function showToast(msg: string, ms = 4200) {
    setToast(msg)
    window.setTimeout(() => setToast(''), ms)
  }

  React.useEffect(() => {
    if (typeof window === 'undefined') return
    setLang(normalizeQrGuestLang(sessionStorage.getItem(LANG_KEY)))
  }, [])

  const guestDescSources = React.useMemo(
    () => uniqueQrGuestDescriptions([...includedMenus, ...extraMenus]),
    [includedMenus, extraMenus]
  )

  React.useEffect(() => {
    let cancelled = false
    if (guestDescSources.length === 0) {
      return
    }
    void translateQrGuestDescriptions(guestDescSources, lang).then((map) => {
      if (!cancelled) {
        setDescByLang((prev) => ({ ...prev, [lang]: map }))
      }
    })
    return () => {
      cancelled = true
    }
  }, [guestDescSources, lang])

  React.useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const data = await qrTableGetSession(token)
        if (cancelled) return
        if (!data.success) {
          setError(humanizeApiError(data.message || 'invalid'))
          setStep('error')
          return
        }
        setSettings(data.settings || null)
        setTiers(data.tiers || [])
        setTableName(formatQrGuestTableLabel(data.token?.tableName || ''))
        setStoreCode(data.token?.storeCode || '')
        if (data.settings?.entryPaymentMode === 'prepay') setEntryChoice('prepay')
        if (data.settings?.extrasPaymentMode === 'prepay') setExtrasChoice('prepay')
        const saved = typeof window !== 'undefined' ? sessionStorage.getItem(AUTH_KEY) : null
        if (data.activeSession) {
          const claimed = await qrTableClaimSession(token, saved)
          if (claimed.success && claimed.sessionAuth && claimed.session) {
            sessionStorage.setItem(AUTH_KEY, claimed.sessionAuth)
            setSessionAuth(claimed.sessionAuth)
            setSession(claimed.session)
            if (claimed.session.status === 'active' && claimed.session.entryPaid) {
              prefetchOrderingCatalog(claimed.sessionAuth)
              goToOrderingHome(data.token?.storeCode || '')
              return
            }
            if (
              claimed.session.entryPaymentModeResolved === 'prepay' &&
              !claimed.session.entryPaid &&
              data.settings?.guestBillPayEnabled !== false
            ) {
              setStep('pay_entry')
              return
            }
            setStep('wait_staff')
            return
          }
        }
        if (saved) setSessionAuth(saved)
        if (data.settings?.requireStaffOpen && !data.activeSession) {
          setError(g('staffOpenRequired'))
        }
        setStep('tier')
      } catch (e) {
        if (!cancelled) {
          setError(humanizeApiError(e instanceof Error ? e.message : 'boot_failed'))
          setStep('error')
        }
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- boot once per token
  }, [token])

  React.useEffect(() => {
    if ((step !== 'menu' && step !== 'category_home') || !sessionAuth) return
    let cancelled = false
    ;(async () => {
      const { menus, order } = await prefetchOrderingCatalog(sessionAuth)
      if (cancelled) return
      if (!menus?.success) {
        orderingCatalogPrefetchRef.current = null
        if (menus?.message === 'session_expired') {
          setError(g('sessionExpired'))
          setStep('error')
        } else if (menus?.message === 'session_forbidden' || menus?.message === 'session_required') {
          const claimed = await qrTableClaimSession(token, sessionAuth)
          if (!cancelled && claimed.success && claimed.sessionAuth && claimed.sessionAuth !== sessionAuth) {
            sessionStorage.setItem(AUTH_KEY, claimed.sessionAuth)
            setSessionAuth(claimed.sessionAuth)
            if (claimed.session) setSession(claimed.session)
            if (claimed.session?.entryPaid) prefetchOrderingCatalog(claimed.sessionAuth)
          } else if (!cancelled) {
            setError(g('sessionForbidden'))
          }
        }
        return
      }
      setIncludedMenus((menus.includedMenus || []) as MenuItem[])
      setExtraMenus((menus.extraMenus || []) as MenuItem[])
      setCategoryTabOrder(sanitizePosCategoryTabOrder(menus.categoryTabOrder))
      setSession(menus.session || null)
      if (!(menus.includedMenus || []).length) setTab('extras')
      if (order?.success && order.order) {
        setOrderSummary(toOrderSummary(order.order))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [step, sessionAuth, g, token, prefetchOrderingCatalog])

  React.useEffect(() => {
    if (!historyOpen || !sessionAuth) return
    let cancelled = false
    ;(async () => {
      const order = await qrTableGetOrder(sessionAuth)
      if (cancelled || !order?.success || !order.order) return
      setOrderSummary(toOrderSummary(order.order))
    })()
    return () => {
      cancelled = true
    }
  }, [historyOpen, sessionAuth])

  React.useEffect(() => {
    if (step !== 'pay_entry' || !sessionAuth || !qrPayload) return
    const t = window.setInterval(async () => {
      const st = await qrTablePollEntryPay(sessionAuth)
      if (st?.entryPaid) {
        setQrPayload('')
        prefetchOrderingCatalog(sessionAuth)
        goToOrderingHome()
      }
    }, QR_TABLE_GUEST_PAY_POLL_MS)
    return () => window.clearInterval(t)
  }, [step, sessionAuth, qrPayload, goToOrderingHome, prefetchOrderingCatalog])

  function persistLang(next: QrGuestLang) {
    setLang(next)
    try {
      sessionStorage.setItem(LANG_KEY, next)
    } catch {
      /* ignore */
    }
  }

  function changeLang(next: QrGuestLang) {
    persistLang(next)
  }

  async function handleOpen(forceAlaCarte = false) {
    persistLang(lang)
    const useAla =
      forceAlaCarte ||
      settings?.mode === 'a_la_carte' ||
      (settings?.mode === 'both' && !tierId)
    if (!useAla && !tierId) {
      setError(g('selectTier'))
      return
    }
    setBusy(true)
    setError('')
    try {
      const res = await qrTableOpenSession({
        token,
        guestCount,
        tierId: useAla ? 0 : tierId,
        entryPaymentChoice: entryChoice,
        extrasPaymentChoice: extrasChoice,
      })
      if (!res.success || !res.session || !res.sessionAuth) {
        const msg = String(res.message || 'open_failed')
        setError(msg === 'staff_open_required' ? g('staffOpenRequired') : msg)
        return
      }
      sessionStorage.setItem(AUTH_KEY, res.sessionAuth)
      setSessionAuth(res.sessionAuth)
      setSession(res.session)
      if (res.session.entryPaymentModeResolved === 'prepay' && !res.session.entryPaid) {
        setStep('pay_entry')
      } else if (res.session.status === 'active' && res.session.entryPaid) {
        prefetchOrderingCatalog(res.sessionAuth)
        goToOrderingHome()
      } else {
        setStep('wait_staff')
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleEntryQr() {
    setBusy(true)
    try {
      const res = await qrTableIssueEntryQr(sessionAuth)
      if (!res.success) {
        setError(res.message || 'qr_failed')
        return
      }
      setQrPayload(String(res.qrPayload || ''))
      setQrAmount(Number(res.qrAmount || 0))
    } finally {
      setBusy(false)
    }
  }

  function qtyForMenu(menuId: number): number {
    return cart.filter((line) => line.menuId === menuId).reduce((n, line) => n + line.qty, 0)
  }

  function cartLinesForMenu(menuId: number): CartLine[] {
    return cart.filter((line) => line.menuId === menuId)
  }

  function addCartLine(menu: MenuItem, pick?: QrGuestOptionPick, promoPicks?: QrPromoPick[]) {
    if (menu.soldOut) return
    const optionIds = pick?.optionIds || []
    const banban =
      pick?.menuId1 && pick?.menuId2 ? { menuId1: pick.menuId1, menuId2: pick.menuId2 } : undefined
    const picks = promoPicks && promoPicks.length ? promoPicks : undefined
    const key = qrGuestCartLineKey(menu.menuId, optionIds, banban, picks)
    const setDetail = formatQrPromoSelectionSummary(menu.promo?.lines, picks)
    setCart((prev) => {
      const i = prev.findIndex((line) => line.key === key)
      if (i >= 0) {
        const next = [...prev]
        next[i] = { ...next[i], qty: Math.min(99, next[i].qty + 1) }
        return next
      }
      return [
        ...prev,
        {
          key,
          menuId: menu.menuId,
          qty: 1,
          optionIds,
          optionName: pick?.optionName || '',
          menuId1: pick?.menuId1,
          menuId2: pick?.menuId2,
          ...(picks ? { promoPicks: picks } : {}),
          ...(setDetail ? { setDetail } : {}),
        },
      ]
    })
    setOptionMenu(null)
    setSetMenu(null)
  }

  function requestAddMenu(menu: MenuItem) {
    if (menu.soldOut) return
    if (qrPromoNeedsGuestChoice(menu.promo?.lines)) {
      setSetMenu(menu)
      return
    }
    if (qrGuestMenuNeedsOptionPicker(menu)) {
      setOptionMenu(menu)
      return
    }
    addCartLine(menu)
  }

  function decMenu(menuId: number) {
    setCart((prev) => {
      const last = [...prev].reverse().find((line) => line.menuId === menuId)
      if (!last) return prev
      return prev
        .map((line) => (line.key === last.key ? { ...line, qty: line.qty - 1 } : line))
        .filter((line) => line.qty > 0)
    })
  }

  function incCartLine(key: string) {
    setCart((prev) =>
      prev.map((line) => (line.key === key ? { ...line, qty: Math.min(99, line.qty + 1) } : line))
    )
  }

  function decCartLine(key: string) {
    setCart((prev) =>
      prev
        .map((line) => (line.key === key ? { ...line, qty: line.qty - 1 } : line))
        .filter((line) => line.qty > 0)
    )
  }

  function removeCartLine(key: string) {
    setCart((prev) => prev.filter((line) => line.key !== key))
  }

  function setCartLineNote(key: string, note: string) {
    const next = note.slice(0, QR_GUEST_LINE_NOTE_MAX)
    setCart((prev) => prev.map((line) => (line.key === key ? { ...line, note: next } : line)))
  }

  function requestSubmit() {
    if (submitLockRef.current || busy || cart.length === 0) return
    setFinalConfirmOpen(false)
    setCartSheetOpen(true)
  }

  function requestFinalConfirm() {
    if (submitLockRef.current || busy || cart.length === 0) return
    setFinalConfirmOpen(true)
  }

  function closeCartSheets() {
    setFinalConfirmOpen(false)
    setCartSheetOpen(false)
  }

  React.useEffect(() => {
    if (cart.length === 0 && (cartSheetOpen || finalConfirmOpen)) {
      closeCartSheets()
    }
  }, [cart.length, cartSheetOpen, finalConfirmOpen])

  async function handleSubmit() {
    const lines = cart.map((line) => ({
      menuId: line.menuId,
      qty: line.qty,
      optionIds: line.optionIds.length ? line.optionIds : undefined,
      menuId1: line.menuId1,
      menuId2: line.menuId2,
      promoPicks: line.promoPicks && line.promoPicks.length ? line.promoPicks : undefined,
      note: line.note?.trim() || undefined,
    }))
    if (!lines.length || submitLockRef.current) return
    submitLockRef.current = true
    closeCartSheets()
    setBusy(true)
    setError('')
    const extrasPrepay = session?.extrasPaymentModeResolved === 'prepay' || extrasChoice === 'prepay'
    const extrasTotal = extrasPrepay
      ? lines.reduce((sum, l) => {
          const m = extraMenus.find((x) => x.menuId === l.menuId)
          if (!m) return sum
          const modifier = (l.optionIds || []).reduce((n, id) => {
            const opt = (m.options || []).find((o) => o.id === id)
            return n + (opt ? Number(opt.priceModifier) || 0 : 0)
          }, 0)
          const unit = Math.max(0, Number(m.price) || Number(m.listPrice) || 0) + modifier
          return sum + unit * l.qty
        }, 0)
      : 0
    let auth = sessionAuth
    let submitted = false
    try {
      let res = await qrTableSubmitCart(auth, lines)
      if (!res.success && (res.message === 'session_forbidden' || res.message === 'session_required')) {
        const claimed = await qrTableClaimSession(token, auth)
        if (claimed.success && claimed.sessionAuth) {
          auth = claimed.sessionAuth
          sessionStorage.setItem(AUTH_KEY, auth)
          setSessionAuth(auth)
          if (claimed.session) setSession(claimed.session)
          res = await qrTableSubmitCart(auth, lines)
        }
      }
      if (!res.success) {
        setError(humanizeApiError(res.message || 'submit_failed'))
        return
      }
      setCart([])
      submitted = true
      if (res.order) {
        setOrderSummary(toOrderSummary(res.order))
      }
      if (extrasTotal >= 1) {
        showToast(g('extrasPayThenKitchen'), 5600)
      } else {
        setOrderDoneOpen(true)
      }
    } catch (e) {
      setError(humanizeApiError(e instanceof Error ? e.message : 'submit_failed'))
      return
    } finally {
      setBusy(false)
      submitLockRef.current = false
    }
    if (submitted && extrasTotal >= 1) {
      try {
        const qr = await qrTableIssueExtrasQr(auth)
        if (qr?.success) {
          setQrPayload(String(qr.qrPayload || ''))
          setQrAmount(Number(qr.qrAmount || 0))
          clearExtrasPayPoll()
          extrasPayPollRef.current = window.setInterval(async () => {
            const st = await qrTablePollExtrasPay(auth)
            if (st?.paid) {
              clearExtrasPayPoll()
              setQrPayload('')
              setOrderDoneOpen(true)
              const order = await qrTableGetOrder(auth)
              if (order?.success && order.order) {
                setOrderSummary(toOrderSummary(order.order))
              }
            }
          }, QR_TABLE_GUEST_PAY_POLL_MS)
        }
      } catch {
        /* extras QR is not on the kitchen-send path */
      }
    }
  }

  async function handleCall(note: string) {
    if (!sessionAuth) return
    setBusy(true)
    try {
      const res = await qrTableCallStaff(sessionAuth, note)
      if (!res.success) {
        setError(humanizeApiError(res.message || 'call_failed'))
        return
      }
      setSession(res.session || null)
      setCallOpen(false)
      showToast(g('callStaffDone'))
    } finally {
      setBusy(false)
    }
  }

  function goBillPayDiscountNotice() {
    setBillPayMemberNudge(false)
    setBillPayNotice(true)
  }

  async function openBillPay() {
    if (!sessionAuth) return
    if (settings?.guestBillPayEnabled === false) return
    if (busy) return
    const due = Number(orderSummary?.balanceDue || 0)
    if (due < 1) {
      showToast(g('payBillDoneHint'))
      return
    }
    setOrderDoneOpen(false)
    setStatusOpen(false)
    setHistoryOpen(false)
    setCallOpen(false)
    setBillPaidOpen(false)
    clearBillPayPoll()
    setBillQrPayload('')
    setBillQrAmount(due)
    setMemberLoginFromBillPay(false)
    if (member?.id) {
      setBillPayMemberNudge(false)
      setBillPayNotice(true)
    } else {
      setBillPayMemberNudge(true)
      setBillPayNotice(false)
    }
    setBillPayOpen(true)
  }

  async function startBillQr() {
    if (!sessionAuth) return
    if (busy) return
    const due = Number(orderSummary?.balanceDue || 0)
    if (due < 1) {
      setBillPayOpen(false)
      showToast(g('payBillDoneHint'))
      return
    }
    setBillPayNotice(false)
    setBillQrPayload('')
    setBillQrAmount(due)
    setBusy(true)
    clearBillPayPoll()
    try {
      const qr = await qrTableIssueBillQr(sessionAuth)
      if (!qr?.success) {
        setBillPayOpen(false)
        setError(humanizeApiError(qr?.message || 'qr_failed'))
        return
      }
      setBillQrPayload(String(qr.qrPayload || ''))
      const issuedAmount = Number(qr.qrAmount || due)
      setBillQrAmount(issuedAmount)
      billPayPollRef.current = window.setInterval(async () => {
        const st = await qrTablePollBillPay(sessionAuth)
        if (st?.paid) {
          clearBillPayPoll()
          setBillQrPayload('')
          setBillPayOpen(false)
          setBillPaidOpen(true)
          if (st.order) {
            setOrderSummary(toOrderSummary(st.order))
          } else {
            const order = await qrTableGetOrder(sessionAuth)
            if (order?.success && order.order) {
              setOrderSummary(toOrderSummary(order.order))
            }
          }
          return
        }
        if (st?.order) {
          setOrderSummary(toOrderSummary(st.order))
        }
        const liveDue = Number(st?.balanceDue ?? 0)
        if (st?.partialPaid) {
          clearBillPayPoll()
          setBillQrPayload('')
          setBillPayOpen(false)
          showToast(
            g('payBillPartialHint').replace(/\{n\}/g, String(Math.round(liveDue))),
            7200
          )
          return
        }
        if (isQrBillPayAmountStale({ issuedQrAmount: issuedAmount, currentBalanceDue: liveDue })) {
          clearBillPayPoll()
          setBillQrPayload('')
          setBillPayOpen(false)
          showToast(g('payBillAmountChanged'), 7200)
        }
      }, QR_TABLE_GUEST_PAY_POLL_MS)
    } catch (e) {
      setBillPayOpen(false)
      setError(humanizeApiError(e instanceof Error ? e.message : 'qr_failed'))
    } finally {
      setBusy(false)
    }
  }

  async function linkMemberToOrder(auth = sessionAuth) {
    if (!auth) return false
    try {
      const res = await qrTableLinkMember(auth)
      if (!res.success) {
        const msg = String(res.message || '')
        if (msg === 'order_missing') {
          setMemberLinked(false)
          return false
        }
        setMemberError(humanizeApiError(msg || 'member_required'))
        return false
      }
      if (res.member) {
        setMember({
          id: res.member.id,
          memberNo: res.member.memberNo,
          name: res.member.name,
          pointBalance: res.member.pointBalance,
        })
      }
      setMemberLinked(true)
      setMemberError('')
      return true
    } catch (e) {
      setMemberError(humanizeApiError(e instanceof Error ? e.message : 'member_required'))
      return false
    }
  }

  async function refreshMemberSession(auth = sessionAuth) {
    try {
      const res = await fetch('/api/member-portal/me', { cache: 'no-store', credentials: 'same-origin' })
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean
        member?: { id: number; memberNo?: string; name?: string; fullName?: string; pointBalance?: number }
      }
      if (!data.success || !data.member?.id) {
        setMember(null)
        setMemberLinked(false)
        return
      }
      setMember({
        id: data.member.id,
        memberNo: String(data.member.memberNo || ''),
        name: String(data.member.name || data.member.fullName || ''),
        pointBalance: data.member.pointBalance,
      })
      if (auth) {
        await linkMemberToOrder(auth)
      }
    } catch {
      setMember(null)
      setMemberLinked(false)
    }
  }

  async function handleMemberLogin(phone: string, birthDate: string) {
    setMemberBusy(true)
    setMemberError('')
    try {
      if (!phone) {
        setMemberError(g('memberMissingPhone'))
        return
      }
      if (!birthDate) {
        setMemberError(g('memberMissingBirth'))
        return
      }
      const res = await fetch('/api/member-portal/auth/phone-birth', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, birthDate, deviceLabel: 'qr-table-guest' }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean
        code?: string
        message?: string
        member?: { id: number; memberNo?: string; name?: string; fullName?: string; pointBalance?: number }
      }
      if (!data.success) {
        setMemberError(humanizeApiError(data.code || data.message || 'memberLoginFailed'))
        return
      }
      if (data.member?.id) {
        setMember({
          id: data.member.id,
          memberNo: String(data.member.memberNo || ''),
          name: String(data.member.name || data.member.fullName || ''),
          pointBalance: data.member.pointBalance,
        })
      }
      const linked = await linkMemberToOrder()
      if (linked) {
        setMemberLoginOpen(false)
        showToast(g('memberLinkedHint'), 4200)
        if (memberLoginFromBillPay) {
          setMemberLoginFromBillPay(false)
          goBillPayDiscountNotice()
          setBillPayOpen(true)
        }
      }
    } catch (e) {
      setMemberError(humanizeApiError(e instanceof Error ? e.message : 'memberLoginFailed'))
    } finally {
      setMemberBusy(false)
    }
  }

  async function handleMemberLogout() {
    setMemberBusy(true)
    try {
      await fetch('/api/member-portal/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
      })
    } catch {
      /* ignore */
    } finally {
      setMember(null)
      setMemberLinked(false)
      setMemberBusy(false)
    }
  }

  React.useEffect(() => {
    if (!sessionAuth) return
    void refreshMemberSession(sessionAuth)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- boot once per sessionAuth
  }, [sessionAuth])

  const selectedTier = tiers.filter((t) => t.active !== false)
  const listRaw = tab === 'included' ? includedMenus : extraMenus
  const allMenusForHome = React.useMemo(() => {
    const seen = new Set<number>()
    const out: MenuItem[] = []
    for (const m of [...includedMenus, ...extraMenus]) {
      if (seen.has(m.menuId)) continue
      seen.add(m.menuId)
      out.push(m)
    }
    return out
  }, [includedMenus, extraMenus])
  const homeCollectionIdSet = React.useMemo(() => {
    if (homeCollection === 'featured') return new Set(settings?.guestHomeFeaturedMenuIds || [])
    if (homeCollection === 'new') return new Set(settings?.guestHomeNewMenuIds || [])
    return null
  }, [homeCollection, settings?.guestHomeFeaturedMenuIds, settings?.guestHomeNewMenuIds])
  const listBase = React.useMemo(() => {
    if (!homeCollectionIdSet) return listRaw
    return allMenusForHome.filter((m) => homeCollectionIdSet.has(m.menuId))
  }, [homeCollectionIdSet, listRaw, allMenusForHome])
  const uncategorizedLabel = g('uncategorized')
  const cartQty = cart.reduce((n, line) => n + line.qty, 0)
  const menuById = React.useMemo(() => {
    const map = new Map<number, MenuItem>()
    for (const m of [...includedMenus, ...extraMenus]) map.set(m.menuId, m)
    return map
  }, [includedMenus, extraMenus])
  /** 과거 주문 줄에 imageUrl이 없어도 menuId로 메뉴 사진을 붙인다. */
  const historyItems = React.useMemo(() => {
    return (orderSummary?.items || []).map((it) => {
      const existing = String(it.imageUrl || '').trim()
      if (existing) return it
      const mid = Math.floor(Number(it.menuId) || 0)
      const url = mid > 0 ? String(menuById.get(mid)?.imageUrl || '').trim() : ''
      return url ? { ...it, imageUrl: url } : it
    })
  }, [orderSummary?.items, menuById])
  const sentLines = React.useMemo(() => aggregateQrGuestSentLines(historyItems), [historyItems])

  const cartTotal = React.useMemo(() => {
    return cart.reduce((sum, line) => {
      const m = menuById.get(line.menuId)
      if (!m || m.buffetIncluded) return sum
      const modifier = (line.optionIds || []).reduce((n, id) => {
        const opt = (m.options || []).find((o) => o.id === id)
        return n + (opt ? Number(opt.priceModifier) || 0 : 0)
      }, 0)
      const unit = Math.max(0, Number(m.price) || Number(m.listPrice) || 0) + modifier
      return sum + unit * line.qty
    }, 0)
  }, [cart, menuById])

  const mainCategories = React.useMemo(() => {
    if (homeCollectionIdSet) return [] as string[]
    const set = new Set<string>()
    let hasEmpty = false
    for (const m of listRaw) {
      const main = String(m.categoryMain || '').trim()
      if (main) set.add(main)
      else hasEmpty = true
    }
    const list = orderPosMainCategoryTabs(set, categoryTabOrder.mains)
    if (hasEmpty) list.push(uncategorizedLabel)
    return list
  }, [listRaw, uncategorizedLabel, categoryTabOrder, homeCollectionIdSet])

  const subCategories = React.useMemo(() => {
    if (homeCollectionIdSet || !mainCategory) return [] as string[]
    const set = new Set<string>()
    for (const m of listRaw) {
      const main = String(m.categoryMain || '').trim() || uncategorizedLabel
      if (main !== mainCategory) continue
      const sub = String(m.category || '').trim()
      if (sub) set.add(sub)
    }
    return uniqueSubcategoriesForMainMenu(
      mainCategory,
      [...set],
      categoryTabOrder.subsByMain[mainCategory]
    )
  }, [listRaw, mainCategory, uncategorizedLabel, categoryTabOrder, homeCollectionIdSet])

  const subCategoryCounts = React.useMemo(() => {
    const map = new Map<string, number>()
    let all = 0
    for (const m of listRaw) {
      const main = String(m.categoryMain || '').trim() || uncategorizedLabel
      if (mainCategory && main !== mainCategory) continue
      all += 1
      const sub = String(m.category || '').trim()
      if (!sub) continue
      map.set(sub, (map.get(sub) || 0) + 1)
    }
    map.set('', all)
    return map
  }, [listRaw, mainCategory, uncategorizedLabel])

  React.useEffect(() => {
    if (homeCollectionIdSet) {
      setMainCategory('')
      setSubCategory('')
      return
    }
    if (!mainCategories.length) {
      setMainCategory('')
      setSubCategory('')
      return
    }
    if (!mainCategories.includes(mainCategory)) {
      setMainCategory(mainCategories[0])
      setSubCategory('')
      return
    }
    if (subCategories.length === 0) {
      if (subCategory) setSubCategory('')
      return
    }
    // 소분류 2개 이상: Grab 섹션 헤더 모드 — 칩 필터 없이 전체 표시
    if (subCategories.length >= 2) {
      if (subCategory) setSubCategory('')
      return
    }
    // 소분류 1개: 빈 값 = 전체. 잘못된 값만 교정
    if (subCategory && !subCategories.includes(subCategory)) {
      setSubCategory(subCategories[0])
    }
  }, [mainCategories, mainCategory, subCategories, subCategory, homeCollectionIdSet])

  const q = search.trim().toLowerCase()
  /** 소분류 2개 이상이면 Grab식 섹션 헤더 — 칩 필터 대신 전체 + 헤더 분리 */
  const useSubSections = !homeCollectionIdSet && subCategories.length >= 2
  const list = listBase.filter((m) => {
    if (!homeCollectionIdSet) {
      const main = String(m.categoryMain || '').trim() || uncategorizedLabel
      if (mainCategory && main !== mainCategory) return false
      if (!useSubSections && subCategory) {
        const sub = String(m.category || '').trim()
        if (sub !== subCategory) return false
      }
    }
    if (!q) return true
    return (
      posMenuGuestSearchHaystack({
        name: m.name,
        description: m.description,
        category: m.category,
        categoryMain: m.categoryMain,
        nameI18n: m.nameI18n,
        descriptionI18n: m.descriptionI18n,
        lang,
      }).includes(q) ||
      String(descByLang[lang]?.[String(m.description || '').trim()] || '')
        .toLowerCase()
        .includes(q)
    )
  })

  const listSections = React.useMemo(() => {
    if (!useSubSections) {
      return [{ key: '', title: '', items: list }] as {
        key: string
        title: string
        items: typeof list
      }[]
    }
    const bySub = new Map<string, typeof list>()
    const emptyKey = ''
    for (const m of list) {
      const sub = String(m.category || '').trim() || emptyKey
      const arr = bySub.get(sub) || []
      arr.push(m)
      bySub.set(sub, arr)
    }
    const orderedKeys = [
      ...subCategories.filter((s) => bySub.has(s)),
      ...(bySub.has(emptyKey) ? [emptyKey] : []),
    ]
    for (const k of bySub.keys()) {
      if (!orderedKeys.includes(k)) orderedKeys.push(k)
    }
    return orderedKeys.map((k) => ({
      key: k || '__uncat',
      title: k ? guestLabel(k) : g('uncategorized'),
      items: bySub.get(k) || [],
    }))
  }, [list, useSubSections, subCategories, g, lang])

  function cartLineUnitPrice(line: CartLine): number | null {
    const m = menuById.get(line.menuId)
    if (!m || m.buffetIncluded) return null
    const modifier = (line.optionIds || []).reduce((n, id) => {
      const opt = (m.options || []).find((o) => o.id === id)
      return n + (opt ? Number(opt.priceModifier) || 0 : 0)
    }, 0)
    return Math.max(0, Number(m.price) || Number(m.listPrice) || 0) + modifier
  }

  function toPosMenu(m: MenuItem): PosMenu {
    return {
      id: String(m.menuId),
      code: m.code || '',
      name: m.name,
      category: m.category,
      categoryMain: m.categoryMain,
      price: m.listPrice,
      imageUrl: m.imageUrl,
      vatIncluded: true,
      isActive: true,
      sortOrder: 0,
      isBanban: m.isBanban,
      banbanFlavorMenuIds: m.banbanFlavorMenuIds,
      optionSelectionGroups: m.optionSelectionGroups,
      optionSelectionConfig: m.optionSelectionConfig,
      soldOutDate: m.soldOut ? getBangkokSoldOutFlag() : undefined,
      banbanFlavorSoldOutDate: m.banbanFlavorSoldOut ? getBangkokSoldOutFlag() : undefined,
      banbanFlavorSoldOutScope: m.banbanFlavorSoldOut ? 'store' : null,
    }
  }

  function toPosOptions(options: QrGuestMenuOption[] | undefined): PosMenuOption[] {
    return (options || []).map((o) => ({
      id: String(o.id),
      menuId: String(o.menuId),
      name: o.name,
      optionCode: o.optionCode,
      priceModifier: o.priceModifier,
      sortOrder: o.sortOrder,
      optionType: o.optionType,
      optionStepValues: o.optionStepValues,
      sellHall: o.sellHall !== false,
      imageUrl: String(o.imageUrl || '').trim(),
      ...(o.nameI18n && Object.keys(o.nameI18n).length ? { nameI18n: o.nameI18n } : {}),
    }))
  }

  function getBangkokSoldOutFlag(): string {
    return new Date().toLocaleString('en-CA', { timeZone: 'Asia/Bangkok' }).slice(0, 10)
  }

  function guestMenuName(m: Pick<MenuItem, 'name' | 'nameI18n'> | { name?: string }) {
    return resolvePosMenuGuestName({ name: String(m.name || ''), nameI18n: 'nameI18n' in m ? m.nameI18n : undefined, lang })
  }

  function guestMenuDesc(m: Pick<MenuItem, 'description' | 'descriptionDefault'>) {
    const src = String(m.description || m.descriptionDefault || '').trim()
    if (!src) return ''
    return descByLang[lang]?.[src] || src
  }

  function guestLabel(raw: string) {
    return resolvePosMenuGuestLabel(raw)
  }

  function switchTab(next: 'included' | 'extras') {
    setTab(next)
    setHomeCollection(null)
    setMainCategory('')
    setSubCategory('')
    setSearch('')
  }

  const categoryImageByMain = React.useMemo(() => {
    const map = new Map<string, string>()
    const admin = settings?.guestHomeCategoryImageUrls || {}
    const urlsByCat = new Map<string, string[]>()
    for (const m of allMenusForHome) {
      const key = String(m.categoryMain || '').trim() || uncategorizedLabel
      const url = String(m.imageUrl || '').trim()
      const list = urlsByCat.get(key)
      if (list) {
        if (url) list.push(url)
      } else {
        urlsByCat.set(key, url ? [url] : [])
      }
    }
    for (const [key, urls] of urlsByCat) {
      const raw = pickQrGuestCategoryImageRaw({ categoryKey: key, adminUrls: admin, menuImageUrls: urls })
      const href = raw ? toQrGuestMenuThumbHref(raw, { width: QR_GUEST_CATEGORY_THUMB_WIDTH }) : ''
      if (href) map.set(key, href)
    }
    return map
  }, [allMenusForHome, uncategorizedLabel, settings?.guestHomeCategoryImageUrls])

  const categoryHomeTiles = React.useMemo(() => {
    const homeMenus = allMenusForHome
    const set = new Set<string>()
    let hasEmpty = false
    for (const m of homeMenus) {
      const main = String(m.categoryMain || '').trim()
      if (main) set.add(main)
      else hasEmpty = true
    }
    const list = orderPosMainCategoryTabs(set, categoryTabOrder.mains)
    if (hasEmpty) list.push(uncategorizedLabel)
    return list.map((key) => {
      const count = homeMenus.filter(
        (m) => (String(m.categoryMain || '').trim() || uncategorizedLabel) === key
      ).length
      return {
        key,
        label: resolvePosMenuGuestLabel(key),
        imageUrl: categoryImageByMain.get(key) || '',
        count,
      }
    })
  }, [allMenusForHome, categoryTabOrder, uncategorizedLabel, categoryImageByMain])

  const featuredHomeMenus = React.useMemo(() => {
    const ids = new Set(settings?.guestHomeFeaturedMenuIds || [])
    return allMenusForHome.filter((m) => ids.has(m.menuId))
  }, [allMenusForHome, settings?.guestHomeFeaturedMenuIds])

  const newHomeMenus = React.useMemo(() => {
    const ids = new Set(settings?.guestHomeNewMenuIds || [])
    return allMenusForHome.filter((m) => ids.has(m.menuId))
  }, [allMenusForHome, settings?.guestHomeNewMenuIds])

  const heroBannerResolved = (() => {
    const custom = String(settings?.guestHomeHeroBannerUrl || '').trim()
    if (custom) return toQrGuestMenuThumbHref(custom, { width: 640, quality: 70 }) || custom
    const fromMenu = featuredHomeMenus.find((m) => m.imageUrl)?.imageUrl || ''
    return fromMenu ? toQrGuestMenuThumbHref(fromMenu, { width: 640, quality: 70 }) : ''
  })()
  const newMenuBannerResolved = (() => {
    const custom = String(settings?.guestHomeNewMenuBannerUrl || '').trim()
    if (custom) return toQrGuestMenuThumbHref(custom, { width: 640, quality: 70 }) || custom
    const fromMenu = newHomeMenus.find((m) => m.imageUrl)?.imageUrl || ''
    return fromMenu ? toQrGuestMenuThumbHref(fromMenu, { width: 640, quality: 70 }) : ''
  })()

  function openHomeCollection(kind: 'featured' | 'new') {
    setHomeCollection(kind)
    setMainCategory('')
    setSubCategory('')
    setSearch('')
    setStep('menu')
  }

  function openCategoryFromHome(categoryKey: string) {
    const inIncluded = includedMenus.some(
      (m) => (String(m.categoryMain || '').trim() || uncategorizedLabel) === categoryKey
    )
    const inExtras = extraMenus.some(
      (m) => (String(m.categoryMain || '').trim() || uncategorizedLabel) === categoryKey
    )
    if (inIncluded && includedMenus.length > 0) setTab('included')
    else if (inExtras) setTab('extras')
    setHomeCollection(null)
    setMainCategory(categoryKey)
    setSubCategory('')
    setSearch('')
    setStep('menu')
  }

  function backToCategoryHome() {
    setHomeCollection(null)
    setSearch('')
    setStep('category_home')
  }

  const hardwareBackSnapshot: QrGuestBackSnapshot = {
    optionMenu: !!optionMenu,
    setMenu: !!setMenu,
    finalConfirmOpen,
    cartSheetOpen,
    memberLoginOpen,
    billPayOpen,
    billPaidOpen,
    langSheetOpen,
    historyOpen,
    statusOpen,
    orderDoneOpen,
    callOpen,
    canBackToCategoryHome: step === 'menu' && categoryHomeEnabled,
  }

  const applyHardwareBack = React.useCallback((action: QrGuestBackAction) => {
    switch (action) {
      case 'closeOption':
        setOptionMenu(null)
        return
      case 'closeSet':
        setSetMenu(null)
        return
      case 'closeFinalConfirm':
        setFinalConfirmOpen(false)
        return
      case 'closeCart':
        closeCartSheets()
        return
      case 'closeMemberLogin':
        setMemberLoginOpen(false)
        setMemberError('')
        if (memberLoginFromBillPay) {
          setMemberLoginFromBillPay(false)
          setBillPayMemberNudge(true)
          setBillPayNotice(false)
          setBillPayOpen(true)
        }
        return
      case 'closeBillPay':
        clearBillPayPoll()
        setBillPayOpen(false)
        setBillQrPayload('')
        setBillPayMemberNudge(false)
        setBillPayNotice(false)
        setMemberLoginFromBillPay(false)
        return
      case 'closeBillPaid':
        setBillPaidOpen(false)
        return
      case 'closeLang':
        setLangSheetOpen(false)
        return
      case 'closeHistory':
        setHistoryOpen(false)
        return
      case 'closeStatus':
        setStatusOpen(false)
        return
      case 'closeOrderDone':
        setOrderDoneOpen(false)
        return
      case 'closeCall':
        setCallOpen(false)
        return
      case 'backToCategoryHome':
        backToCategoryHome()
        return
      default:
        return
    }
  }, [clearBillPayPoll, memberLoginFromBillPay])

  useQrGuestHardwareBack(
    step !== 'boot' && step !== 'error',
    hardwareBackSnapshot,
    applyHardwareBack
  )

  if (step === 'boot') {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--qr-accent,#faf7f2)] text-stone-600" style={brandCss(settings)}>
        {g('loading')}
      </div>
    )
  }
  if (step === 'error') {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-[var(--qr-accent,#faf7f2)] p-6 text-center" style={brandCss(settings)}>
        <div className="w-full max-w-sm">
          <p className="mb-2 text-sm font-medium text-stone-700">{g('languageBar')}</p>
          <GuestLangPickerGrid lang={lang} onChange={changeLang} compact />
        </div>
        <p className="text-lg font-semibold text-stone-900">{g('cannotOpen')}</p>
        <p className="text-sm text-stone-600">{error}</p>
      </div>
    )
  }

  const brandBtn = 'bg-[var(--qr-brand,#b45309)] text-white'
  const guestPayEnabled = settings?.guestBillPayEnabled !== false
  const onPayBillHandler = guestPayEnabled ? () => void openBillPay() : undefined
  const showHeaderPay =
    (step === 'menu' || step === 'category_home') &&
    !!sessionAuth &&
    guestPayEnabled &&
    Number(orderSummary?.balanceDue || 0) >= 1
  const showHeaderOrders = (step === 'menu' || step === 'category_home') && !!sessionAuth
  const showHeaderCall =
    (step === 'menu' || step === 'category_home' || step === 'wait_staff' || step === 'pay_entry') &&
    !!sessionAuth
  const sentQty = sentLines.reduce((n, l) => n + l.qty, 0)
  const openMemberLogin = () => {
    setMemberError('')
    setMemberLoginOpen(true)
  }
  const logoutMember = () => {
    void handleMemberLogout().then(() => showToast(g('memberLogout'), 2800))
  }

  const headerTitle = (
    <h1 className="flex min-w-0 items-center gap-1.5 text-[15px] font-semibold leading-tight">
      {step === 'menu' && categoryHomeEnabled ? (
        <button
          type="button"
          className="mr-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-stone-100 text-stone-700 touch-manipulation"
          onClick={backToCategoryHome}
          aria-label={g('backToCategories')}
        >
          ←
        </button>
      ) : null}
      {homeCollection ? (
        <span className="truncate text-[15px] font-bold text-stone-900">
          {homeCollection === 'featured' ? g('homeHeroTitle') : g('homeNewMenuTitle')}
        </span>
      ) : (
        <>
          <span className="shrink-0 text-stone-500">{g('table')}</span>
          <span className="truncate rounded-lg bg-[var(--qr-brand,#b45309)] px-2 py-0.5 font-bold text-white">
            {tableName || '—'}
          </span>
        </>
      )}
    </h1>
  )

  const classicHeaderActions =
    sessionAuth || showHeaderPay || showHeaderOrders || showHeaderCall ? (
      <div className="flex items-stretch gap-2 border-t border-[var(--qr-brand,#b45309)]/10 bg-[var(--qr-brand,#b45309)]/[0.06] px-3 py-2 empty:hidden">
        {sessionAuth ? (
          member ? (
            <button
              type="button"
              disabled={memberBusy}
              className={`${qrGuestHeaderActionBtnClass} max-w-[9.5rem] border border-emerald-300/80 bg-emerald-50 text-emerald-900`}
              onClick={logoutMember}
              title={g('memberLogout')}
            >
              <QrGuestHeaderIcon>
                <QrGuestIconMember />
              </QrGuestHeaderIcon>
              <span className="line-clamp-2 w-full">
                {g('memberLogout')} · {(member.name || member.memberNo || '').slice(0, 8)}
              </span>
            </button>
          ) : (
            <button
              type="button"
              className={`${qrGuestHeaderActionBtnClass} border border-[var(--qr-brand,#b45309)]/30 bg-white text-stone-800`}
              onClick={openMemberLogin}
            >
              <QrGuestHeaderIcon>
                <QrGuestIconMember />
              </QrGuestHeaderIcon>
              <span className="line-clamp-2 w-full">{g('memberLogin')}</span>
            </button>
          )
        ) : null}
        {showHeaderPay ? (
          <button
            type="button"
            disabled={busy}
            className={`${qrGuestHeaderActionBtnClass} border border-[var(--qr-brand,#b45309)] bg-[var(--qr-brand,#b45309)] text-white`}
            onClick={() => void openBillPay()}
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/20 text-[13px] font-black">
              ฿
            </span>
            <span className="line-clamp-2 w-full">{g('payBill')}</span>
          </button>
        ) : null}
        {showHeaderOrders ? (
          <button
            type="button"
            className={`${qrGuestHeaderActionBtnClass} relative border border-[var(--qr-brand,#b45309)]/30 bg-white text-stone-800`}
            onClick={() => setHistoryOpen(true)}
          >
            <QrGuestHeaderIcon>
              <QrGuestIconOrders />
            </QrGuestHeaderIcon>
            <span className="line-clamp-2 w-full">
              {g('orderHistory')}
              {sentQty > 0 ? ` (${sentQty})` : ''}
            </span>
          </button>
        ) : null}
        {showHeaderCall ? (
          <button
            type="button"
            className={`${qrGuestHeaderActionBtnClass} border border-[var(--qr-brand,#b45309)]/45 bg-[var(--qr-brand,#b45309)]/12 text-[var(--qr-brand,#b45309)] ${
              callOpen ? 'ring-2 ring-[var(--qr-brand,#b45309)]/50' : ''
            }`}
            onClick={() => setCallOpen((v) => !v)}
          >
            <QrGuestHeaderIcon>
              <QrGuestIconCallStaff />
            </QrGuestHeaderIcon>
            <span className="line-clamp-2 w-full">{g('callStaff')}</span>
          </button>
        ) : null}
      </div>
    ) : null

  const compactHeaderActions = (
    <div className="flex shrink-0 items-center gap-1">
      {sessionAuth ? (
        member ? (
          <button
            type="button"
            disabled={memberBusy}
            className={`${qrGuestHeaderCompactBtnClass} border-emerald-300/90 bg-emerald-50 text-emerald-800`}
            onClick={logoutMember}
            aria-label={g('memberLogout')}
            title={`${g('memberLogout')} · ${(member.name || member.memberNo || '').slice(0, 12)}`}
          >
            <QrGuestIconMember />
          </button>
        ) : (
          <button
            type="button"
            className={`${qrGuestHeaderCompactBtnClass} border-[var(--qr-brand,#b45309)]/30 bg-white`}
            onClick={openMemberLogin}
            aria-label={g('memberLogin')}
            title={g('memberLogin')}
          >
            <QrGuestIconMember />
          </button>
        )
      ) : null}
      {showHeaderPay ? (
        <button
          type="button"
          disabled={busy}
          className={`${qrGuestHeaderCompactBtnClass} border-[var(--qr-brand,#b45309)] bg-[var(--qr-brand,#b45309)] text-white`}
          onClick={() => void openBillPay()}
          aria-label={g('payBill')}
          title={g('payBill')}
        >
          <span className="text-[13px] font-black leading-none">฿</span>
        </button>
      ) : null}
      {showHeaderOrders ? (
        <button
          type="button"
          className={`${qrGuestHeaderCompactBtnClass} border-[var(--qr-brand,#b45309)]/30 bg-white`}
          onClick={() => setHistoryOpen(true)}
          aria-label={sentQty > 0 ? `${g('orderHistory')} (${sentQty})` : g('orderHistory')}
          title={g('orderHistory')}
        >
          <QrGuestIconOrders />
          {sentQty > 0 ? (
            <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--qr-brand,#b45309)] px-0.5 text-[9px] font-bold leading-none text-white">
              {sentQty > 99 ? '99+' : sentQty}
            </span>
          ) : null}
        </button>
      ) : null}
      {showHeaderCall ? (
        <button
          type="button"
          className={`${qrGuestHeaderCompactBtnClass} border-[var(--qr-brand,#b45309)]/45 bg-[var(--qr-brand,#b45309)]/12 ${
            callOpen ? 'ring-2 ring-[var(--qr-brand,#b45309)]/50' : ''
          }`}
          onClick={() => setCallOpen((v) => !v)}
          aria-label={g('callStaff')}
          title={g('callStaff')}
          aria-expanded={callOpen}
        >
          <QrGuestIconCallStaff />
        </button>
      ) : null}
      <GuestLangHeaderButton lang={lang} onClick={() => setLangSheetOpen(true)} />
    </div>
  )

  return (
    <div className="mx-auto min-h-dvh max-w-lg bg-[var(--qr-accent,#faf7f2)] text-stone-900" style={brandCss(settings)}>
      <header className="sticky top-0 z-10 border-b border-stone-200/80 bg-white/95 pt-[env(safe-area-inset-top)] backdrop-blur">
        {compactHeaderEnabled ? (
          <div className="flex items-center gap-2 px-2.5 py-1.5">
            <div className="min-w-0 flex-1">{headerTitle}</div>
            {compactHeaderActions}
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 px-3 pt-1.5">
              {headerTitle}
              <GuestLangHeaderButton lang={lang} onClick={() => setLangSheetOpen(true)} />
            </div>
            {classicHeaderActions}
          </>
        )}
        {step === 'menu' ? (
          <div className="flex items-center gap-1.5 border-t border-stone-100 px-3 py-1.5">
            {includedMenus.length > 0 && !homeCollection ? (
              <div className="flex shrink-0 gap-1">
                <button
                  type="button"
                  className={`min-h-8 rounded-full px-2.5 text-[11px] font-semibold touch-manipulation ${
                    tab === 'included'
                      ? 'bg-[var(--qr-brand,#b45309)]/15 text-[var(--qr-brand,#b45309)]'
                      : 'bg-stone-100 text-stone-700'
                  }`}
                  onClick={() => switchTab('included')}
                >
                  {g('included')}
                </button>
                <button
                  type="button"
                  className={`min-h-8 rounded-full px-2.5 text-[11px] font-semibold touch-manipulation ${
                    tab === 'extras'
                      ? 'bg-[var(--qr-brand,#b45309)]/15 text-[var(--qr-brand,#b45309)]'
                      : 'bg-stone-100 text-stone-700'
                  }`}
                  onClick={() => switchTab('extras')}
                >
                  {g('extras')}
                </button>
              </div>
            ) : null}
            <input
              className="min-h-8 min-w-0 flex-1 rounded-lg border border-stone-200 bg-stone-50 px-2.5 text-[13px]"
              placeholder={g('search')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        ) : null}
        {callOpen ? (
          <div className="grid grid-cols-2 gap-2 px-3 pb-2">
            <button type="button" disabled={busy} className="rounded-lg bg-stone-100 py-2 text-xs font-medium" onClick={() => void handleCall(QR_STAFF_CALL_BILL)}>
              {g('callBill')}
            </button>
            <button type="button" disabled={busy} className="rounded-lg bg-stone-100 py-2 text-xs font-medium" onClick={() => void handleCall(QR_STAFF_CALL_HELP)}>
              {g('callHelp')}
            </button>
          </div>
        ) : null}
      </header>

      {toast ? (
        <div className="fixed left-1/2 top-16 z-20 -translate-x-1/2 rounded-full bg-emerald-700 px-4 py-2 text-sm font-medium text-white shadow-lg">
          {toast}
        </div>
      ) : null}

      <QrTableGuestOrderHistorySheet
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        items={historyItems}
        sessionCreatedAt={session?.createdAt}
        tableName={tableName}
        orderId={orderSummary?.orderId ?? null}
        balanceDue={Number(orderSummary?.balanceDue || 0)}
        foodSubtotal={Number(orderSummary?.subtotal || 0)}
        orderTotal={Number(orderSummary?.total || 0)}
        g={g}
        labelFor={guestLabel}
        onAddMenu={() => {
          setHistoryOpen(false)
          setOrderDoneOpen(false)
          setStatusOpen(false)
        }}
        onViewStatus={() => {
          setHistoryOpen(false)
          setStatusOpen(true)
        }}
        onPayBill={onPayBillHandler}
      />

      {error ? <p className="mx-4 mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}

      {step === 'tier' ? (
        <section className="space-y-4 p-4">
          <div>
            <p className="text-sm font-medium">{g('languageBar')}</p>
            <div className="mt-1.5">
              <GuestLangPickerGrid lang={lang} onChange={changeLang} compact />
            </div>
          </div>
          <div>
            <label className="text-sm font-medium">{g('guests')}</label>
            <div className="mt-1 flex items-center gap-3">
              <button type="button" className="h-11 w-11 rounded-full bg-white text-xl shadow-sm" onClick={() => setGuestCount((n) => Math.max(1, n - 1))}>
                −
              </button>
              <span className="text-xl font-semibold">{guestCount}</span>
              <button type="button" className="h-11 w-11 rounded-full bg-white text-xl shadow-sm" onClick={() => setGuestCount((n) => Math.min(99, n + 1))}>
                +
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">{g('buffetTier')}</p>
            {settings?.mode === 'a_la_carte' ? (
              <p className="rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm text-stone-600">
                {g('alaCarteOnly')}
              </p>
            ) : (
              <>
                {selectedTier.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTierId(t.id)}
                    className={`w-full rounded-2xl border px-4 py-3.5 text-left shadow-sm ${
                      tierId === t.id ? 'border-[var(--qr-brand,#b45309)] bg-white ring-2 ring-[var(--qr-brand,#b45309)]/30' : 'border-stone-200 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{buffetTierDisplayName(t, lang)}</span>
                      <span className="font-semibold">
                        ฿{t.pricePerPerson.toLocaleString()}
                        {g('perPax')}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-stone-500">
                      {g('includedMenusCount').replace('{n}', String((t.includedMenuIds || []).length))}
                    </p>
                  </button>
                ))}
                {settings?.mode === 'both' ? (
                  <button
                    type="button"
                    onClick={() => setTierId(0)}
                    className={`w-full rounded-2xl border px-4 py-3 text-left text-sm ${
                      tierId === 0 ? 'border-[var(--qr-brand)] bg-white' : 'border-dashed border-stone-300 bg-white/70'
                    }`}
                  >
                    {g('alaCarteOnly')}
                  </button>
                ) : null}
              </>
            )}
          </div>

          {guestPayEnabled && settings?.entryPaymentMode === 'guest_choice' ? (
            <div className="space-y-2">
              <p className="text-sm font-medium">{g('entryPayment')}</p>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className={`rounded-xl border px-3 py-2.5 ${entryChoice === 'prepay' ? 'border-[var(--qr-brand)] bg-white' : 'bg-white/70'}`} onClick={() => setEntryChoice('prepay')}>
                  {g('payNow')}
                </button>
                <button type="button" className={`rounded-xl border px-3 py-2.5 ${entryChoice === 'postpay' ? 'border-[var(--qr-brand)] bg-white' : 'bg-white/70'}`} onClick={() => setEntryChoice('postpay')}>
                  {g('payLater')}
                </button>
              </div>
            </div>
          ) : null}

          {guestPayEnabled && settings?.extrasPaymentMode === 'guest_choice' ? (
            <div className="space-y-2">
              <p className="text-sm font-medium">{g('extrasPayment')}</p>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className={`rounded-xl border px-3 py-2.5 ${extrasChoice === 'prepay' ? 'border-[var(--qr-brand)] bg-white' : 'bg-white/70'}`} onClick={() => setExtrasChoice('prepay')}>
                  {g('payNow')}
                </button>
                <button type="button" className={`rounded-xl border px-3 py-2.5 ${extrasChoice === 'postpay' ? 'border-[var(--qr-brand)] bg-white' : 'bg-white/70'}`} onClick={() => setExtrasChoice('postpay')}>
                  {g('payLater')}
                </button>
              </div>
            </div>
          ) : null}

          <button type="button" disabled={busy || Boolean(settings?.requireStaffOpen && !session)} onClick={() => void handleOpen(false)} className={`w-full rounded-2xl py-3.5 font-semibold disabled:opacity-60 ${brandBtn}`}>
            {busy ? g('opening') : g('continue')}
          </button>
          {settings?.requireStaffOpen ? <p className="text-xs text-stone-500">{g('staffOpenHint')}</p> : null}
        </section>
      ) : null}

      {step === 'pay_entry' ? (
        <section className="space-y-4 p-4">
          <p className="text-sm text-stone-600">{g('payEntryHint')}</p>
          <p className="text-2xl font-semibold">฿{(session?.entryTotal || 0).toLocaleString()}</p>
          {!qrPayload ? (
            <button type="button" disabled={busy} onClick={handleEntryQr} className={`w-full rounded-2xl py-3.5 font-semibold ${brandBtn}`}>
              {g('showQr')}
            </button>
          ) : (
            <div className="rounded-2xl border border-stone-200 bg-white p-4 text-center shadow-sm">
              <p className="mb-2 text-sm">
                {g('amount')} ฿{qrAmount.toLocaleString()}
              </p>
              <GuestPayQrImg alt="PromptPay QR" className="mx-auto h-56 w-56 object-contain" payload={qrPayload} />
              <p className="mt-2 text-xs text-stone-500">{g('waitingPay')}</p>
            </div>
          )}
        </section>
      ) : null}

      {step === 'wait_staff' ? (
        <section className="space-y-3 p-4 text-center">
          <p className="text-lg font-semibold">{g('waitStaffTitle')}</p>
          <p className="text-sm text-stone-600">{g('waitStaffBody')}</p>
          <button type="button" className="rounded-2xl bg-stone-800 px-4 py-2.5 text-white" onClick={() => window.location.reload()}>
            {g('refresh')}
          </button>
        </section>
      ) : null}

      {step === 'category_home' ? (
        <>
          <QrTableGuestCategoryHome
            brandLine={String(settings?.printBrandLine || '').trim() || undefined}
            logoUrl={String(settings?.printLogoUrl || '').trim() || undefined}
            heroBannerUrl={heroBannerResolved || undefined}
            newMenuBannerUrl={newMenuBannerResolved || undefined}
            featuredCount={featuredHomeMenus.length}
            newMenuCount={newHomeMenus.length}
            categories={categoryHomeTiles}
            heroTitle={g('homeHeroTitle')}
            newMenuTitle={g('homeNewMenuTitle')}
            newMenuEmptyHint={g('homeNewMenuEmpty')}
            featuredEmptyHint={g('homeFeaturedEmpty')}
            qrOrderLabel={g('qrOrderLabel')}
            onSelectFeatured={() => openHomeCollection('featured')}
            onSelectNewMenu={() => openHomeCollection('new')}
            onSelectCategory={openCategoryFromHome}
          />
          {cartQty > 0 ? (
            <div className="fixed inset-x-0 bottom-0 z-20 mx-auto max-w-lg border-t border-stone-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
              <div className="px-2 py-2">
                <button
                  type="button"
                  disabled={busy || cart.length === 0}
                  onClick={requestSubmit}
                  className={`w-full rounded-2xl py-3 font-semibold disabled:opacity-50 ${brandBtn}`}
                >
                  {busy ? g('sendingKitchen') : g('sendKitchen')}
                  {!busy && cartQty > 0 ? ` · ${cartQty}` : ''}
                  {!busy && cartTotal >= 1 ? ` · ฿${Math.round(cartTotal).toLocaleString()}` : ''}
                </button>
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      {step === 'menu' ? (
        <section className="pb-[calc(11rem+env(safe-area-inset-bottom))]">
          {!useSubSections && subCategories.length > 0 ? (
            <QrTableGuestScrollRow
              className="border-b border-stone-100 bg-white/80"
              scrollerClassName="flex gap-1.5 overflow-x-auto overscroll-x-contain px-3 py-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              prevLabel={g('scrollPrevCategories')}
              nextLabel={g('scrollNextCategories')}
            >
              {['', ...subCategories].map((c) => {
                const selected = c ? subCategory === c : !subCategory
                const label = c || g('allCategories')
                const count = subCategoryCounts.get(c) || 0
                return (
                  <button
                    key={c || 'all'}
                    type="button"
                    className={`flex min-h-9 shrink-0 items-center gap-1 rounded-full px-3.5 text-[13px] font-semibold touch-manipulation ${
                      selected
                        ? 'bg-stone-900 text-white shadow-sm'
                        : 'bg-white text-stone-700 ring-1 ring-stone-200'
                    }`}
                    onClick={() => setSubCategory(c)}
                  >
                    <span>{c ? guestLabel(label) : label}</span>
                    <span className={`tabular-nums text-[11px] ${selected ? 'text-white/70' : 'text-stone-400'}`}>
                      {count}
                    </span>
                  </button>
                )
              })}
            </QrTableGuestScrollRow>
          ) : null}
          <div className="space-y-2.5 px-3 pt-1 pb-1">
            {list.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-stone-200 bg-white px-4 py-8 text-center text-sm text-stone-500">
                {homeCollection ? g('homeCollectionEmpty') : g('search')}
              </p>
            ) : null}
            {listSections.map((section) => (
              <div key={section.key || 'flat'}>
                {section.title ? (
                  <h2 className="px-0.5 pb-2 pt-3 text-[1.25rem] font-black uppercase tracking-wide text-stone-900">
                    {section.title}
                  </h2>
                ) : null}
                <ul className="space-y-2.5">
                  {section.items.map((m) => (
                    <li
                      key={m.menuId}
                      className={`flex gap-3 rounded-2xl border border-stone-100 bg-white p-2.5 shadow-sm ${m.soldOut ? 'opacity-55' : ''}`}
                    >
                      {m.imageUrl ? (
                        <QrGuestMenuThumb
                          src={m.imageUrl}
                          className="h-[4.75rem] w-[4.75rem] shrink-0 rounded-2xl object-cover bg-stone-100"
                        />
                      ) : (
                        <div className="h-[4.75rem] w-[4.75rem] shrink-0 rounded-2xl bg-stone-200/60" />
                      )}
                      <div className="min-w-0 flex-1 self-center">
                        <p className="text-[15px] font-semibold leading-snug text-stone-900">{guestMenuName(m)}</p>
                        {guestMenuDesc(m) ? (
                          <p className="mt-0.5 line-clamp-2 text-xs text-stone-500">{guestMenuDesc(m)}</p>
                        ) : null}
                        {formatQrPromoSelectionSummary(m.promo?.lines) ? (
                          <p className="mt-0.5 line-clamp-2 text-xs text-stone-500">
                            {formatQrPromoSelectionSummary(m.promo?.lines)}
                          </p>
                        ) : qrPromoNeedsGuestChoice(m.promo?.lines) ? (
                          <p className="mt-0.5 text-xs text-stone-500">{g('setChoose')}</p>
                        ) : null}
                        {cartLinesForMenu(m.menuId).some((line) => line.optionName || line.setDetail) ? (
                          <p className="mt-0.5 text-[11px] leading-snug text-[var(--qr-brand,#b45309)]">
                            {cartLinesForMenu(m.menuId)
                              .filter((line) => line.optionName || line.setDetail)
                              .map((line) => `${line.setDetail || guestLabel(line.optionName)} ×${line.qty}`)
                              .join(' · ')}
                          </p>
                        ) : null}
                        <p className="mt-1 text-[15px] font-bold tabular-nums text-stone-900">
                          {m.soldOut ? (
                            <span className="text-red-600">{g('soldOut')}</span>
                          ) : m.buffetIncluded ? (
                            <span className="text-emerald-700">{g('included')}</span>
                          ) : (
                            `฿${m.price.toLocaleString()}`
                          )}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5 self-center">
                        <button
                          type="button"
                          className="flex h-9 w-9 items-center justify-center rounded-full bg-stone-100 text-lg font-bold text-stone-700 disabled:opacity-40"
                          disabled={m.soldOut || qtyForMenu(m.menuId) <= 0}
                          onClick={() => decMenu(m.menuId)}
                          aria-label="−"
                        >
                          −
                        </button>
                        <span className="w-5 text-center text-sm font-semibold tabular-nums">{qtyForMenu(m.menuId)}</span>
                        <button
                          type="button"
                          className={`flex h-9 w-9 items-center justify-center rounded-full text-lg text-white shadow-sm disabled:opacity-40 ${brandBtn}`}
                          disabled={m.soldOut}
                          onClick={() => requestAddMenu(m)}
                          aria-label="+"
                        >
                          +
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          {qrPayload ? (
            <div className="mx-4 mt-3 rounded-2xl border border-amber-200 bg-white p-3 text-center shadow-sm">
              <p className="mb-1 text-sm font-semibold">
                {g('payExtras')} ฿{qrAmount.toLocaleString()}
              </p>
              <p className="mb-2 text-xs text-stone-600">{g('extrasPayThenKitchen')}</p>
              <GuestPayQrImg alt="Extras QR" className="mx-auto h-48 w-48 object-contain" payload={qrPayload} />
            </div>
          ) : null}

          <div className="fixed inset-x-0 bottom-0 z-20 mx-auto max-w-lg border-t border-stone-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
            <div className="px-2 pt-2">
              <button
                type="button"
                disabled={busy || cart.length === 0}
                onClick={requestSubmit}
                className={`w-full rounded-2xl py-3 font-semibold disabled:opacity-50 ${brandBtn}`}
              >
                {busy ? g('sendingKitchen') : g('sendKitchen')}
                {!busy && cartQty > 0 ? ` · ${cartQty}` : ''}
                {!busy && cartTotal >= 1 ? ` · ฿${Math.round(cartTotal).toLocaleString()}` : ''}
              </button>
            </div>
            {!homeCollection ? (
              <QrTableGuestCategoryNav
                categories={categoryHomeTiles.map((t) => t.key)}
                selected={mainCategory}
                counts={new Map(categoryHomeTiles.map((t) => [t.key, t.count]))}
                imageFor={(c) => categoryHomeTiles.find((t) => t.key === c)?.imageUrl || ''}
                labelFor={guestLabel}
                ariaLabel={g('mainCategory')}
                scrollPrevLabel={g('scrollPrevCategories')}
                scrollNextLabel={g('scrollNextCategories')}
                onSelect={openCategoryFromHome}
              />
            ) : null}
          </div>
        </section>
      ) : null}

      {cartSheetOpen ? (
        <QrTableGuestSwipeSheet
          open={cartSheetOpen}
          onClose={closeCartSheets}
          zClass="z-40"
          initialSnap="mid"
          ariaLabel={g('cartTitle')}
          header={
            <div className="flex items-center justify-between gap-3 px-4 pb-2">
              <p className="text-base font-semibold">{g('cartTitle')}</p>
              <button
                type="button"
                className="rounded-full bg-stone-100 px-3 py-1.5 text-sm font-semibold text-stone-700"
                onClick={closeCartSheets}
              >
                {g('close')}
              </button>
            </div>
          }
          footer={
            <div className="px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
              <div className="mb-3 flex items-baseline justify-between gap-2">
                <span className="text-sm font-medium text-stone-600">{g('totalPay')}</span>
                <span className="text-lg font-bold tabular-nums text-[var(--qr-brand,#b45309)]">
                  {cartTotal >= 1 ? `฿${Math.round(cartTotal).toLocaleString()}` : cartQty > 0 ? g('included') : '—'}
                </span>
              </div>
              <button
                type="button"
                disabled={busy || cart.length === 0}
                className={`w-full rounded-2xl py-3.5 text-[15px] font-semibold disabled:opacity-50 ${brandBtn}`}
                onClick={requestFinalConfirm}
              >
                {g('placeOrder')}
                {cartQty > 0 ? ` · ${cartQty}` : ''}
              </button>
            </div>
          }
        >
          {cart.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-stone-500">{g('orderHistoryEmpty')}</p>
          ) : (
            <ul className="space-y-2 px-4 py-2">
              {cart.map((line) => {
                const m = menuById.get(line.menuId)
                const unit = cartLineUnitPrice(line)
                const name = m ? guestMenuName(m) : `#${line.menuId}`
                const lineTotal = unit != null ? Math.round(unit * line.qty) : null
                return (
                  <li
                    key={line.key}
                    className="flex gap-2.5 rounded-2xl border border-stone-100 bg-white p-2.5 shadow-sm"
                  >
                    {m?.imageUrl ? (
                      <QrGuestMenuThumb
                        src={m.imageUrl}
                        className="h-16 w-16 shrink-0 rounded-xl object-cover bg-stone-100"
                      />
                    ) : (
                      <div className="h-16 w-16 shrink-0 rounded-xl bg-stone-200/60" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] font-semibold leading-snug text-stone-900">{name}</p>
                      {line.setDetail ? (
                        <p className="mt-0.5 line-clamp-3 text-[12px] leading-snug text-stone-500">{line.setDetail}</p>
                      ) : null}
                      {line.optionName ? (
                        <p className="mt-0.5 text-[12px] text-[var(--qr-brand,#b45309)]">
                          {guestLabel(line.optionName)}
                        </p>
                      ) : null}
                      {editingNoteKey === line.key ? (
                        <input
                          type="text"
                          autoFocus
                          value={line.note ?? ''}
                          maxLength={QR_GUEST_LINE_NOTE_MAX}
                          placeholder={g('itemNotePh')}
                          className="mt-1.5 h-9 w-full rounded-lg border border-stone-300 bg-white px-2.5 text-[16px] text-stone-900 outline-none focus:border-[var(--qr-brand,#b45309)]"
                          onChange={(e) => setCartLineNote(line.key, e.target.value)}
                          onBlur={() => {
                            setCartLineNote(line.key, (line.note ?? '').trim())
                            setEditingNoteKey(null)
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                          }}
                        />
                      ) : line.note?.trim() ? (
                        <button
                          type="button"
                          className="mt-1.5 flex w-full items-start gap-1.5 rounded-lg bg-stone-100 px-2.5 py-1.5 text-left text-[13px] leading-snug text-stone-700"
                          onClick={() => setEditingNoteKey(line.key)}
                        >
                          <svg className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-500" viewBox="0 0 24 24" fill="none" aria-hidden>
                            <path
                              d="M4 20h4L19 9l-4-4L4 16v4Zm9-13 4 4"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                          <span className="min-w-0 break-words">{line.note}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-dashed border-stone-300 px-2.5 py-1 text-[12px] font-semibold text-stone-600"
                          onClick={() => setEditingNoteKey(line.key)}
                        >
                          + {g('itemNote')}
                        </button>
                      )}
                      <p className="mt-1 text-sm font-bold tabular-nums text-stone-800">
                        {m?.buffetIncluded ? (
                          <span className="text-emerald-700">{g('included')}</span>
                        ) : lineTotal != null ? (
                          `฿${lineTotal.toLocaleString()}`
                        ) : (
                          '—'
                        )}
                      </p>
                      <div className="mt-2 flex items-center gap-2">
                        <div className="flex items-center gap-1.5 rounded-full bg-stone-50 px-1 py-0.5 ring-1 ring-stone-200">
                          <button
                            type="button"
                            className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-lg shadow-sm"
                            aria-label="−"
                            onClick={() => decCartLine(line.key)}
                          >
                            −
                          </button>
                          <span className="w-6 text-center text-sm font-semibold tabular-nums">{line.qty}</span>
                          <button
                            type="button"
                            className={`flex h-8 w-8 items-center justify-center rounded-full text-lg text-white shadow-sm ${brandBtn}`}
                            aria-label="+"
                            onClick={() => incCartLine(line.key)}
                          >
                            +
                          </button>
                        </div>
                        <button
                          type="button"
                          className="ml-auto inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[12px] font-semibold text-red-600"
                          onClick={() => removeCartLine(line.key)}
                        >
                          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" aria-hidden>
                            <path
                              d="M5 7h14M10 7V5h4v2m-6 3v8m4-8v8M7 7l1 12a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2l1-12"
                              stroke="currentColor"
                              strokeWidth="1.7"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                          {g('deleteItem')}
                        </button>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </QrTableGuestSwipeSheet>
      ) : null}

      {finalConfirmOpen ? (
        <QrTableGuestSwipeSheet
          open={finalConfirmOpen}
          onClose={() => setFinalConfirmOpen(false)}
          zClass="z-50"
          initialSnap="mid"
          ariaLabel={g('confirmSendKitchen')}
          header={
            <div className="px-4 pb-2 pt-1 text-center">
              <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--qr-brand,#b45309)]/12 text-[var(--qr-brand,#b45309)]">
                <span className="text-lg font-black" aria-hidden>
                  !
                </span>
              </div>
              <p className="text-base font-semibold text-stone-900">{g('confirmSendKitchen')}</p>
              <p className="mt-1 text-sm text-stone-600">{g('confirmSendKitchenHint')}</p>
            </div>
          }
          footer={
            <div className="grid grid-cols-2 gap-2 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
              <button
                type="button"
                className="rounded-2xl bg-stone-100 py-3.5 text-[15px] font-semibold text-stone-800"
                onClick={() => setFinalConfirmOpen(false)}
              >
                {g('cancel')}
              </button>
              <button
                type="button"
                disabled={busy || cart.length === 0}
                className={`rounded-2xl py-3.5 text-[15px] font-semibold disabled:opacity-50 ${brandBtn}`}
                onClick={() => void handleSubmit()}
              >
                {busy ? g('sendingKitchen') : g('confirm')}
              </button>
            </div>
          }
        >
          <ul className="space-y-2 px-4 py-2">
            {cart.map((line) => {
              const m = menuById.get(line.menuId)
              const unit = cartLineUnitPrice(line)
              const name = m ? guestMenuName(m) : `#${line.menuId}`
              return (
                <li
                  key={line.key}
                  className="flex items-center justify-between gap-3 rounded-xl bg-stone-50 px-3 py-2.5 text-sm"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold leading-snug">{name}</p>
                    {line.setDetail ? (
                      <p className="mt-0.5 line-clamp-3 text-[12px] leading-snug text-stone-500">{line.setDetail}</p>
                    ) : null}
                    {line.optionName ? (
                      <p className="mt-0.5 text-[12px] text-[var(--qr-brand,#b45309)]">
                        {guestLabel(line.optionName)}
                      </p>
                    ) : null}
                    {line.note?.trim() ? (
                      <p className="mt-0.5 break-words text-[12px] text-stone-600">- {line.note.trim()}</p>
                    ) : null}
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-semibold tabular-nums">×{line.qty}</p>
                    {m?.buffetIncluded ? (
                      <p className="text-xs text-emerald-700">{g('included')}</p>
                    ) : unit != null ? (
                      <p className="text-xs tabular-nums text-stone-500">
                        ฿{Math.round(unit * line.qty).toLocaleString()}
                      </p>
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ul>
          {cartQty > 0 ? (
            <p className="px-4 pb-3 text-center text-sm font-bold tabular-nums text-stone-800">
              {cartQty}
              {cartTotal >= 1 ? ` · ฿${Math.round(cartTotal).toLocaleString()}` : ''}
            </p>
          ) : null}
        </QrTableGuestSwipeSheet>
      ) : null}

      <QrTableGuestOrderDoneScreen
        open={orderDoneOpen}
        tableName={tableName}
        orderId={orderSummary?.orderId ?? null}
        timeLabel={latestOrderTimeLabel(historyItems, session?.createdAt)}
        balanceDue={Number(orderSummary?.balanceDue || 0)}
        g={g}
        brandBtn={brandBtn}
        onViewStatus={() => {
          setOrderDoneOpen(false)
          setStatusOpen(true)
        }}
        onMoreMenu={() => {
          setOrderDoneOpen(false)
          if (categoryHomeEnabled) backToCategoryHome()
        }}
        onPayBill={onPayBillHandler}
      />

      <QrTableGuestOrderStatusSheet
        open={statusOpen}
        onClose={() => setStatusOpen(false)}
        items={historyItems}
        orderId={orderSummary?.orderId ?? null}
        timeLabel={latestOrderTimeLabel(historyItems, session?.createdAt)}
        g={g}
        brandBtn={brandBtn}
        onMoreMenu={() => {
          setStatusOpen(false)
          setOrderDoneOpen(false)
          if (categoryHomeEnabled) backToCategoryHome()
        }}
      />

      <QrTableGuestBillPaySheet
        open={billPayOpen}
        onClose={() => {
          clearBillPayPoll()
          setBillPayOpen(false)
          setBillQrPayload('')
          setBillPayMemberNudge(false)
          setBillPayNotice(false)
          setMemberLoginFromBillPay(false)
        }}
        amount={billQrAmount}
        qrPayload={billQrPayload}
        busy={busy}
        memberNudge={billPayMemberNudge}
        onLoginForPoints={() => {
          setMemberLoginFromBillPay(true)
          setBillPayOpen(false)
          setMemberError('')
          setMemberLoginOpen(true)
        }}
        onSkipNoPoints={() => goBillPayDiscountNotice()}
        discountNotice={billPayNotice}
        onContinueQr={() => void startBillQr()}
        brandBtn={brandBtn}
        g={g}
        renderQr={(payload) => (
          <GuestPayQrImg alt="Bill PromptPay QR" className="mx-auto h-56 w-56 object-contain" payload={payload} />
        )}
      />

      <QrTableGuestBillPaidScreen
        open={billPaidOpen}
        g={g}
        brandBtn={brandBtn}
        onClose={() => setBillPaidOpen(false)}
      />

      <QrTableGuestMemberLoginSheet
        open={memberLoginOpen}
        onClose={() => {
          setMemberLoginOpen(false)
          setMemberError('')
          if (memberLoginFromBillPay) {
            setMemberLoginFromBillPay(false)
            setBillPayMemberNudge(true)
            setBillPayNotice(false)
            setBillPayOpen(true)
          }
        }}
        g={g}
        brandBtn={brandBtn}
        busy={memberBusy}
        error={memberError}
        onSubmit={handleMemberLogin}
      />

      <GuestLangSheet
        open={langSheetOpen}
        lang={lang}
        onChange={changeLang}
        onClose={() => setLangSheetOpen(false)}
      />

      <QrTableGuestSetSheet
        open={!!setMenu}
        menuName={setMenu ? guestMenuName(setMenu) : ''}
        lines={setMenu?.promo?.lines || []}
        t={g}
        onClose={() => setSetMenu(null)}
        onPick={(picks) => {
          if (setMenu) addCartLine(setMenu, undefined, picks)
        }}
      />

      <QrTableGuestOptionSheet
        open={!!optionMenu}
        menu={optionMenu ? toPosMenu(optionMenu) : null}
        options={optionMenu ? toPosOptions(optionMenu.options) : []}
        flavorMenus={[...includedMenus, ...extraMenus].map(toPosMenu)}
        buffetIncluded={optionMenu?.buffetIncluded === true}
        storeCode={storeCode}
        lang={lang}
        t={g}
        onClose={() => setOptionMenu(null)}
        onPick={(pick) => {
          if (optionMenu) addCartLine(optionMenu, pick)
        }}
      />
    </div>
  )
}
