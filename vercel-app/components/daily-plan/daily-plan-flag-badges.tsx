"use client"

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { getUiString } from "@/lib/i18n"
import { cn } from "@/lib/utils"
import type { DailyPlanFlagCounts, DailyPlanSuspicionFlag } from "@/lib/daily-plan-history"

const ORDER: DailyPlanSuspicionFlag[] = ["TOO_FAST", "BULK", "OUTSIDE_SHIFT", "LEFT_OPEN"]

const LABEL: Record<DailyPlanSuspicionFlag, string> = {
  TOO_FAST: "dp_flag_too_fast",
  BULK: "dp_flag_bulk",
  OUTSIDE_SHIFT: "dp_flag_outside",
  LEFT_OPEN: "dp_flag_left_open",
}

const TIP: Record<DailyPlanSuspicionFlag, string> = {
  TOO_FAST: "dp_flag_tip_too_fast",
  BULK: "dp_flag_tip_bulk",
  OUTSIDE_SHIFT: "dp_flag_tip_outside",
  LEFT_OPEN: "dp_flag_tip_left_open",
}

const TONE: Record<DailyPlanSuspicionFlag, string> = {
  TOO_FAST: "border-orange-200 bg-orange-100 text-orange-900",
  BULK: "border-fuchsia-200 bg-fuchsia-100 text-fuchsia-900",
  OUTSIDE_SHIFT: "border-sky-200 bg-sky-100 text-sky-950",
  LEFT_OPEN: "border-amber-200 bg-amber-100 text-amber-950",
}

type T = (k: string) => string

/** 배지 글자는 화면 언어, 설명 툴팁은 태국어(매장 직원 기준) */
export function DailyPlanFlagBadges({
  flags,
  counts,
  t,
}: {
  flags: string[]
  counts?: Partial<DailyPlanFlagCounts> | null
  t: T
}) {
  const shown = ORDER.filter((f) => flags.includes(f))
  if (shown.length === 0) return null
  return (
    <TooltipProvider delayDuration={200}>
      <span className="inline-flex flex-wrap gap-1">
        {shown.map((flag) => {
          const n = counts?.[flag] || 0
          const tip = getUiString("th", TIP[flag])
          return (
            <Tooltip key={flag}>
              <TooltipTrigger asChild>
                <span
                  className={cn(
                    "inline-flex items-center rounded border px-1 py-0 text-[10px] font-medium leading-4",
                    TONE[flag]
                  )}
                  aria-label={tip}
                >
                  {t(LABEL[flag])}
                  {n > 1 ? ` ${n}` : ""}
                </span>
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-xs">
                {tip}
              </TooltipContent>
            </Tooltip>
          )
        })}
      </span>
    </TooltipProvider>
  )
}
