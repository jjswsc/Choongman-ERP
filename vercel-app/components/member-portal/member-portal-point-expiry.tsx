"use client"

import * as React from "react"
import { createPortal } from "react-dom"
import { CalendarClock, ChevronRight, X } from "lucide-react"
import { GlassCard } from "@/components/member-portal/member-portal-premium-ui"
import { formatCalendarDate, formatCalendarMonth, formatPoints } from "@/components/member-portal/portal-ui"
import type { MemberPointExpirySchedule } from "@/lib/member-point-expiry"
import { MP_CARD_TEXT_MUTED, MP_CARD_TEXT_PRIMARY, MP_CARD_TEXT_SECONDARY } from "@/lib/member-portal-design"
import type { MemberPortalKey } from "@/lib/member-portal-i18n"
import { cn } from "@/lib/utils"

type T = (key: MemberPortalKey, vars?: Record<string, string>) => string

function pointExpiryNextText(schedule: MemberPointExpirySchedule, dateLocale: string, t: T) {
  const next = schedule.next
  if (!next) return ""
  const total = schedule.months.reduce((sum, row) => sum + row.points, 0)
  const partial = total - next.points > 0.005
  return t(partial ? "pointExpiryNextPartial" : "pointExpiryNext", {
    points: formatPoints(next.points),
    date: formatCalendarDate(next.expiresOn, dateLocale),
  })
}

function PointExpiryScheduleBody({
  schedule,
  dateLocale,
  t,
}: {
  schedule: MemberPointExpirySchedule
  dateLocale: string
  t: T
}) {
  return (
    <>
      <p className={`mt-1 text-[11px] leading-relaxed ${MP_CARD_TEXT_MUTED}`}>
        {t("pointExpiryScheduleHint", { years: String(schedule.retentionYears) })}
      </p>
      <ul className="mt-2 divide-y divide-stone-200/60">
        {schedule.months.map((row) => (
          <li key={row.expiresOn} className="flex items-center justify-between gap-3 py-1.5 text-xs">
            <span className={MP_CARD_TEXT_SECONDARY}>{formatCalendarMonth(row.expiresOn, dateLocale)}</span>
            <span className={`font-semibold tabular-nums ${MP_CARD_TEXT_PRIMARY}`}>{formatPoints(row.points)}</span>
          </li>
        ))}
      </ul>
    </>
  )
}

export function MemberPortalPointExpiryCard({
  schedule,
  dateLocale,
  t,
}: {
  schedule: MemberPointExpirySchedule | null | undefined
  dateLocale: string
  t: T
}) {
  if (!schedule?.next) return null
  return (
    <GlassCard soft className="px-4 py-3">
      <p className={`flex items-center gap-1.5 text-xs font-semibold ${MP_CARD_TEXT_SECONDARY}`}>
        <CalendarClock className="h-3.5 w-3.5 text-amber-600" aria-hidden />
        {t("pointExpiryScheduleTitle")}
      </p>
      <PointExpiryScheduleBody schedule={schedule} dateLocale={dateLocale} t={t} />
    </GlassCard>
  )
}

/** 다음 소멸 예정 한 줄 — 누르면 전체 소멸 일정 시트를 연다 */
export function MemberPortalPointExpiryButton({
  schedule,
  dateLocale,
  t,
  className,
}: {
  schedule: MemberPointExpirySchedule | null | undefined
  dateLocale: string
  t: T
  className?: string
}) {
  const [open, setOpen] = React.useState(false)

  React.useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open])

  if (!schedule?.next) return null

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn("relative z-[1] flex w-full items-center gap-1.5 text-left leading-snug", className)}
      >
        <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">{pointExpiryNextText(schedule, dateLocale, t)}</span>
        <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold">
          {t("pointExpiryViewAll")}
          <ChevronRight className="h-3 w-3" aria-hidden />
        </span>
      </button>
      {open
        ? createPortal(
            <div className="fixed inset-0 z-[90] flex items-end justify-center sm:items-center">
              <button
                type="button"
                className="absolute inset-0 bg-black/60 backdrop-blur-sm"
                aria-label={t("contactMenuClose")}
                onClick={() => setOpen(false)}
              />
              <div
                className="relative mx-auto flex max-h-[80dvh] w-full max-w-sm flex-col rounded-t-[1.75rem] border border-stone-200/90 bg-white px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4 text-stone-900 shadow-2xl sm:rounded-[1.75rem]"
                role="dialog"
                aria-modal="true"
                aria-labelledby="point-expiry-sheet-title"
              >
                <div className="mx-auto mb-3 h-1 w-10 shrink-0 rounded-full bg-stone-200 sm:hidden" />
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="absolute right-3 top-3 rounded-full border border-stone-200 bg-white p-2 text-stone-500 shadow-sm transition hover:bg-stone-50 hover:text-stone-800"
                  aria-label={t("contactMenuClose")}
                >
                  <X className="h-4 w-4" />
                </button>
                <p
                  id="point-expiry-sheet-title"
                  className="flex items-center gap-2 pr-10 text-sm font-semibold text-stone-900"
                >
                  <CalendarClock className="h-4 w-4 text-amber-600" aria-hidden />
                  {t("pointExpiryScheduleTitle")}
                </p>
                <div className="min-h-0 overflow-y-auto">
                  <PointExpiryScheduleBody schedule={schedule} dateLocale={dateLocale} t={t} />
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  )
}
