"use client"

import * as React from "react"
import { Cake } from "lucide-react"
import { formatCalendarDate } from "@/components/member-portal/portal-ui"
import type { MemberBirthdayCouponWindow } from "@/lib/member-birthday-coupon"
import type { MemberPortalKey } from "@/lib/member-portal-i18n"

export function MemberPortalBirthdayCouponNote({
  window: birthday,
  dateLocale,
  t,
}: {
  window: MemberBirthdayCouponWindow
  dateLocale: string
  t: (key: MemberPortalKey, vars?: Record<string, string>) => string
}) {
  const sameYear = birthday.start.slice(0, 4) === birthday.end.slice(0, 4)
  return (
    <div className="space-y-0.5 text-[11px] leading-snug text-stone-600">
      {birthday.hasBirthDate ? (
        <p className="flex items-start gap-1.5">
          <Cake className="mt-px h-3.5 w-3.5 shrink-0 text-rose-600/80" aria-hidden />
          <span>
            <span className="text-stone-400">{t("birthdayCouponPeriod")}</span>{" "}
            <span className="font-medium text-stone-800">
              {formatCalendarDate(birthday.start, dateLocale, !sameYear)} – {formatCalendarDate(birthday.end, dateLocale)}
            </span>
          </span>
        </p>
      ) : (
        <p className="font-medium text-rose-700">{t("birthdayCouponNoBirthDate")}</p>
      )}
      <p className="text-[10px] text-rose-700/90">
        {t("birthdayCouponRule", { days: String(birthday.windowDays) })}
      </p>
    </div>
  )
}

/** 쿠폰 자체 만료가 생일 사용 기간 종료보다 빠르면 만료일도 함께 보여 준다 */
export function shouldShowBirthdayCouponExpiry(birthday: MemberBirthdayCouponWindow, expiresRaw: string): boolean {
  const expiresOn = String(expiresRaw || "").trim().slice(0, 10)
  if (!expiresOn) return false
  if (!birthday.hasBirthDate) return true
  return expiresOn < birthday.end
}
