"use client"

import * as React from "react"
import { CalendarDays, Gift, History, Loader2, Sparkles, Star, Ticket } from "lucide-react"
import {
  MemberPortalPointExpiryButton,
  MemberPortalPointExpiryCard,
} from "@/components/member-portal/member-portal-point-expiry"
import { memberPointCreditExpiresOn } from "@/lib/member-point-expiry"
import type { LangCode } from "@/lib/lang-context"
import type { MemberPortalKey } from "@/lib/member-portal-i18n"
import { MP_CARD_TEXT_MUTED, MP_CARD_TEXT_PRIMARY, MP_CARD_TEXT_SECONDARY, MP_CARD_TEXT_SUBTLE } from "@/lib/member-portal-design"
import {
  GlassCard,
  SectionTitle,
} from "@/components/member-portal/member-portal-premium-ui"
import { MemberPortalCouponCard } from "@/components/member-portal/member-portal-coupon-card"
import { MemberPortalCouponOfferCard } from "@/components/member-portal/member-portal-coupon-offer-card"
import { MemberPortalStampCard } from "@/components/member-portal/member-portal-stamp-card"
import { MemberPortalOrderDetailSheet } from "@/components/member-portal/member-portal-order-detail-sheet"
import { MemberPortalTierEntryButton } from "@/components/member-portal/member-portal-tier-guide"
import type { MemberStampCardStatus } from "@/lib/member-stamp-card"
import type { PortalCouponOfferRow } from "@/lib/member-portal-coupon-claim"
import {
  formatBaht,
  formatCalendarDate,
  formatDateTime,
  formatVisitDateTimeCompact,
  formatPoints,
  type PortalCouponRow,
  type PortalDashboard,
  type PortalPointRow,
  type PortalVisitRow,
} from "@/components/member-portal/portal-ui"
import { memberPortalPointKindLabel, memberPortalPointNoteLabel } from "@/lib/member-portal-i18n"
import { isMemberPortalCouponReady } from "@/lib/member-portal-coupon-status"
import { cn } from "@/lib/utils"

type PrivilegeSection = "coupons" | "benefits" | "history"
type CouponWalletTab = "offers" | "wallet"
type CouponFilter = "active" | "used" | "all"

type MemberPortalPrivilegeTabProps = {
  lang: LangCode
  dateLocale: string
  memberNo: string
  member: { id: number; memberNo: string; pointBalance?: number; tierPoints?: number }
  dashboard: PortalDashboard
  coupons: PortalCouponRow[]
  offers: PortalCouponOfferRow[]
  offersLoading?: boolean
  claimingCode?: string | null
  redeemingPromo?: boolean
  visits: PortalVisitRow[]
  points: PortalPointRow[]
  stampStatus: MemberStampCardStatus | null
  stampLoading: boolean
  stampFoodImageUrl: string
  portalTiersCount: number
  pointRetentionYears?: number
  onOpenTierBenefits: () => void
  onClaimOffer: (couponCode: string) => void
  onRedeemPromoCode?: (code: string) => boolean | Promise<boolean>
  onPointBalanceChange?: (balance: number) => void
  stores: Array<{ storeCode: string; displayName?: string }>
  t: (key: MemberPortalKey, vars?: Record<string, string>) => string
}

function PrivilegeSegment({
  active,
  label,
  icon: Icon,
  onClick,
}: {
  active: boolean
  label: string
  icon: React.ComponentType<{ className?: string }>
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-1 items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-semibold transition",
        active
          ? "bg-white text-amber-900 shadow-sm ring-1 ring-amber-200/80"
          : "text-stone-500 hover:bg-white/60 hover:text-stone-700"
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="truncate">{label}</span>
    </button>
  )
}

function CouponFilterPill({
  active,
  label,
  count,
  onClick,
}: {
  active: boolean
  label: string
  count: number
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1.5 text-xs font-medium transition",
        active
          ? "border-amber-400/70 bg-amber-50 text-amber-900"
          : "border-stone-200/80 bg-white/70 text-stone-600 hover:border-amber-200"
      )}
    >
      {label}
      {count > 0 ? <span className="ml-1 tabular-nums opacity-70">({count})</span> : null}
    </button>
  )
}

export function MemberPortalPrivilegeTab({
  lang,
  dateLocale,
  memberNo,
  member,
  dashboard,
  coupons,
  offers,
  offersLoading = false,
  claimingCode = null,
  redeemingPromo = false,
  visits,
  points,
  stampStatus,
  stampLoading,
  stampFoodImageUrl,
  portalTiersCount,
  pointRetentionYears = 2,
  onOpenTierBenefits,
  onClaimOffer,
  onRedeemPromoCode,
  stores,
  t,
}: MemberPortalPrivilegeTabProps) {
  const [section, setSection] = React.useState<PrivilegeSection>("coupons")
  const [walletTab, setWalletTab] = React.useState<CouponWalletTab>("offers")
  const [couponFilter, setCouponFilter] = React.useState<CouponFilter>("active")
  const [detailVisit, setDetailVisit] = React.useState<PortalVisitRow | null>(null)
  const [promoCodeInput, setPromoCodeInput] = React.useState("")

  const submitPromoCode = () => {
    const code = promoCodeInput.trim()
    if (!code || redeemingPromo || !onRedeemPromoCode) return
    void Promise.resolve(onRedeemPromoCode(code)).then((ok) => {
      if (ok) {
        setPromoCodeInput("")
        setWalletTab("wallet")
        setCouponFilter("active")
      }
    })
  }

  const activeCoupons = React.useMemo(
    () => coupons.filter((c) => isMemberPortalCouponReady(c.status)),
    [coupons]
  )
  const usedCoupons = React.useMemo(
    () => coupons.filter((c) => !isMemberPortalCouponReady(c.status)),
    [coupons]
  )
  const claimableOffers = React.useMemo(
    () => offers.filter((o) => o.status === "claimable"),
    [offers]
  )

  const filteredCoupons = React.useMemo(() => {
    if (couponFilter === "active") return activeCoupons
    if (couponFilter === "used") return usedCoupons
    return coupons
  }, [couponFilter, activeCoupons, usedCoupons, coupons])

  const retentionYears = dashboard.pointExpiry?.retentionYears ?? pointRetentionYears

  const storeName = (code: string) =>
    stores.find((s) => s.storeCode === code)?.displayName || t("store")

  return (
    <div className="space-y-4">
      <SectionTitle title={t("privilegeTitle")} />

      <GlassCard soft className="relative overflow-hidden p-0">
        <div
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(251,191,36,0.14),transparent_55%),radial-gradient(ellipse_at_bottom_right,rgba(249,115,22,0.08),transparent_50%)]"
          aria-hidden
        />
        <div className="relative flex items-stretch divide-x divide-stone-200/60">
          <div className="flex min-w-0 flex-[1.35] flex-col justify-center px-3.5 py-2.5">
            <p className={`text-[9px] font-bold uppercase tracking-[0.16em] ${MP_CARD_TEXT_SUBTLE}`}>
              {t("availablePoints")}
            </p>
            <p className={`text-xl font-bold tabular-nums leading-tight ${MP_CARD_TEXT_PRIMARY}`}>
              {formatPoints(member.pointBalance || 0)}
            </p>
            <p className={`mt-0.5 truncate text-[10px] ${MP_CARD_TEXT_MUTED}`}>
              {t("cumulativeTierPoints", { years: String(retentionYears) })}{" "}
              <span className={`font-semibold ${MP_CARD_TEXT_SECONDARY}`}>
                {formatPoints(member.tierPoints ?? dashboard.stats.tierQualificationPoints ?? 0)}
              </span>
            </p>
          </div>
          {(
            [
              { value: activeCoupons.length, label: t("statCoupons") },
              { value: claimableOffers.length, label: t("couponOffersAvailable") },
              { value: dashboard.stats.visitCount, label: t("statVisits") },
            ] as const
          ).map((stat) => (
            <div key={stat.label} className="flex flex-1 flex-col items-center justify-center px-1.5 py-2 text-center">
              <p className={`text-base font-bold tabular-nums leading-none ${MP_CARD_TEXT_PRIMARY}`}>
                {stat.value}
              </p>
              <p className={`mt-1 line-clamp-2 text-[8px] font-semibold uppercase leading-tight tracking-wide ${MP_CARD_TEXT_SUBTLE}`}>
                {stat.label}
              </p>
            </div>
          ))}
        </div>
        <MemberPortalPointExpiryButton
          schedule={dashboard.pointExpiry}
          dateLocale={dateLocale}
          t={t}
          className="border-t border-stone-200/60 px-3.5 py-2 text-[11px] font-medium text-amber-800"
        />
      </GlassCard>

      <div className="flex gap-1.5 rounded-2xl border border-stone-200/70 bg-stone-100/60 p-1">
        <PrivilegeSegment
          active={section === "coupons"}
          label={t("privilegeTabCoupons")}
          icon={Ticket}
          onClick={() => setSection("coupons")}
        />
        <PrivilegeSegment
          active={section === "benefits"}
          label={t("privilegeTabBenefits")}
          icon={Gift}
          onClick={() => setSection("benefits")}
        />
        <PrivilegeSegment
          active={section === "history"}
          label={t("privilegeTabHistory")}
          icon={History}
          onClick={() => setSection("history")}
        />
      </div>

      {section === "coupons" ? (
        <div className="space-y-3">
          {onRedeemPromoCode ? (
            <GlassCard soft className="space-y-2.5 px-4 py-3.5">
              <div>
                <p className={`text-sm font-semibold ${MP_CARD_TEXT_PRIMARY}`}>{t("promoCodeTitle")}</p>
                <p className={`mt-0.5 text-[11px] leading-snug ${MP_CARD_TEXT_MUTED}`}>{t("promoCodeHint")}</p>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="text"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  value={promoCodeInput}
                  onChange={(e) => setPromoCodeInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault()
                      submitPromoCode()
                    }
                  }}
                  disabled={redeemingPromo}
                  placeholder={t("promoCodePlaceholder")}
                  className="min-w-0 flex-1 rounded-xl border border-stone-200/90 bg-white px-3 py-2.5 text-sm font-semibold tracking-wide text-stone-800 outline-none ring-amber-300/60 placeholder:font-normal placeholder:tracking-normal placeholder:text-stone-400 focus:ring-2 disabled:opacity-60"
                  aria-label={t("promoCodePlaceholder")}
                />
                <button
                  type="button"
                  onClick={submitPromoCode}
                  disabled={redeemingPromo || !promoCodeInput.trim()}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {redeemingPromo ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  ) : null}
                  {t("promoCodeSubmit")}
                </button>
              </div>
            </GlassCard>
          ) : null}

          <div className="flex gap-1.5 rounded-xl border border-stone-200/70 bg-white/70 p-1">
            <button
              type="button"
              onClick={() => setWalletTab("offers")}
              className={cn(
                "flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition",
                walletTab === "offers"
                  ? "bg-amber-100 text-amber-900"
                  : "text-stone-500 hover:bg-stone-50"
              )}
            >
              {t("couponTabOffers")}
              {offers.length > 0 ? (
                <span className="ml-1 tabular-nums opacity-70">({offers.length})</span>
              ) : null}
            </button>
            <button
              type="button"
              onClick={() => setWalletTab("wallet")}
              className={cn(
                "flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition",
                walletTab === "wallet"
                  ? "bg-emerald-100 text-emerald-900"
                  : "text-stone-500 hover:bg-stone-50"
              )}
            >
              {t("couponTabWallet")}
              {activeCoupons.length > 0 ? (
                <span className="ml-1 tabular-nums opacity-70">({activeCoupons.length})</span>
              ) : null}
            </button>
          </div>

          {walletTab === "offers" ? (
            offersLoading ? (
              <GlassCard soft className={`flex items-center justify-center gap-2 px-5 py-12 ${MP_CARD_TEXT_MUTED}`}>
                <Loader2 className="h-5 w-5 animate-spin text-amber-500" aria-hidden />
                {t("loginChecking")}
              </GlassCard>
            ) : offers.length === 0 ? (
              <GlassCard soft className={`px-5 py-12 text-center ${MP_CARD_TEXT_MUTED}`}>
                <Sparkles className="mx-auto mb-3 h-8 w-8 text-amber-300/80" aria-hidden />
                {t("noCouponOffers")}
              </GlassCard>
            ) : (
              <div className="space-y-3">
                {offers.map((offer) => (
                  <MemberPortalCouponOfferCard
                    key={offer.couponCode}
                    offer={offer}
                    lang={lang}
                    dateLocale={dateLocale}
                    claiming={claimingCode === offer.couponCode}
                    t={t}
                    onClaim={onClaimOffer}
                  />
                ))}
              </div>
            )
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                <CouponFilterPill
                  active={couponFilter === "active"}
                  label={t("couponFilterActive")}
                  count={activeCoupons.length}
                  onClick={() => setCouponFilter("active")}
                />
                <CouponFilterPill
                  active={couponFilter === "used"}
                  label={t("couponFilterUsed")}
                  count={usedCoupons.length}
                  onClick={() => setCouponFilter("used")}
                />
                <CouponFilterPill
                  active={couponFilter === "all"}
                  label={t("couponFilterAll")}
                  count={coupons.length}
                  onClick={() => setCouponFilter("all")}
                />
              </div>

              {filteredCoupons.length === 0 ? (
                <GlassCard soft className={`px-5 py-12 text-center ${MP_CARD_TEXT_MUTED}`}>
                  {t("noCoupons")}
                </GlassCard>
              ) : (
                <div className="space-y-3">
                  {filteredCoupons.map((c) => (
                    <MemberPortalCouponCard
                      key={c.id}
                      coupon={c}
                      memberNo={memberNo}
                      lang={lang}
                      dateLocale={dateLocale}
                      t={t}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      ) : null}

      {section === "benefits" ? (
        <div className="space-y-3">
          <MemberPortalStampCard
            lang={lang}
            memberId={member.id}
            status={stampStatus}
            loading={stampLoading}
            foodImageUrl={stampFoodImageUrl}
            onGoCoupons={() => {
              setSection("coupons")
              setWalletTab("offers")
            }}
          />
          <MemberPortalPointExpiryCard schedule={dashboard.pointExpiry} dateLocale={dateLocale} t={t} />
          <GlassCard soft className={`px-4 py-3 ${MP_CARD_TEXT_SUBTLE}`}>
            <p className={`text-xs font-semibold ${MP_CARD_TEXT_SECONDARY}`}>{t("tierPointExpiryPolicyTitle")}</p>
            <p className={`mt-1.5 text-xs leading-relaxed ${MP_CARD_TEXT_MUTED}`}>
              {t("tierPointExpiryPolicyDesc", { years: String(pointRetentionYears) })}
            </p>
          </GlassCard>
          {portalTiersCount > 0 ? (
            <MemberPortalTierEntryButton
              title={t("tierBenefitsTitle")}
              description={t("tierBenefitsDesc")}
              onClick={onOpenTierBenefits}
            />
          ) : null}
        </div>
      ) : null}

      {section === "history" ? (
        <div className="space-y-5">
          <div>
            <h3 className={`mb-3 flex items-center gap-2 text-sm font-semibold ${MP_CARD_TEXT_SECONDARY}`}>
              <Star className="h-4 w-4 text-amber-600" aria-hidden />
              {t("recentOrders")}
            </h3>
            <div className="space-y-2">
              {visits.length === 0 ? (
                <GlassCard soft className={`px-5 py-10 text-center ${MP_CARD_TEXT_MUTED}`}>
                  {t("noOrders")}
                </GlassCard>
              ) : (
                visits.map((v) => (
                  <button
                    key={v.orderId}
                    type="button"
                    onClick={() => setDetailVisit(v)}
                    className={`${MP_CARD_TEXT_PRIMARY} w-full text-left transition hover:opacity-90 active:scale-[0.99]`}
                  >
                    <GlassCard soft className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <p className={`min-w-0 flex-1 truncate text-sm ${MP_CARD_TEXT_PRIMARY}`}>
                          <span className="font-medium">{storeName(v.storeCode)}</span>
                          <span className={`mx-1.5 ${MP_CARD_TEXT_MUTED}`}>·</span>
                          <span className={`text-xs font-normal ${MP_CARD_TEXT_MUTED}`}>
                            {formatVisitDateTimeCompact(v.visitedAt, dateLocale)}
                          </span>
                        </p>
                        <p className={`shrink-0 text-sm font-semibold tabular-nums ${MP_CARD_TEXT_PRIMARY}`}>
                          {formatBaht(v.total)}
                        </p>
                      </div>
                    </GlassCard>
                  </button>
                ))
              )}
            </div>
          </div>

          <div>
            <h3 className={`mb-3 flex items-center gap-2 text-sm font-semibold ${MP_CARD_TEXT_SECONDARY}`}>
              <CalendarDays className="h-4 w-4 text-rose-600" aria-hidden />
              {t("pointsHistory")}
            </h3>
            <div className="space-y-2">
              <MemberPortalPointExpiryCard schedule={dashboard.pointExpiry} dateLocale={dateLocale} t={t} />
              {points.length === 0 ? (
                <GlassCard soft className={`px-5 py-10 text-center ${MP_CARD_TEXT_MUTED}`}>
                  {t("noPoints")}
                </GlassCard>
              ) : (
                points.map((p) => {
                  const expiresOn = memberPointCreditExpiresOn(p.kind, p.points, p.createdAt, retentionYears)
                  return (
                  <GlassCard key={p.id} soft className="px-4 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 break-words">
                        <p className={`font-medium ${p.points >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                          {p.points >= 0 ? "+" : ""}
                          {formatPoints(p.points)}
                        </p>
                        <p className={`text-xs ${MP_CARD_TEXT_MUTED}`}>
                          {memberPortalPointKindLabel(lang, p.kind)} · {memberPortalPointNoteLabel(lang, p.note)}
                        </p>
                      </div>
                      <div className={`shrink-0 text-right text-xs ${MP_CARD_TEXT_MUTED}`}>
                        <p>{formatDateTime(p.createdAt, dateLocale)}</p>
                        {expiresOn ? (
                          <p className="mt-0.5 text-[10px] text-amber-800">
                            {t("pointExpiresOn", { date: formatCalendarDate(expiresOn, dateLocale) })}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </GlassCard>
                  )
                })
              )}
            </div>
          </div>
        </div>
      ) : null}

      <MemberPortalOrderDetailSheet
        open={Boolean(detailVisit)}
        orderId={detailVisit?.orderId ?? 0}
        storeLabel={
          detailVisit
            ? storeName(detailVisit.storeCode)
            : ""
        }
        dateLocale={dateLocale}
        closeLabel={t("contactMenuClose")}
        onClose={() => setDetailVisit(null)}
        t={t}
      />
    </div>
  )
}
