"use client"

import { Button } from "@/components/ui/button"
import { useT } from "@/lib/i18n"
import { useLang } from "@/lib/lang-context"
import { cn } from "@/lib/utils"

export function ListPaginationBar({
  page,
  pageSize,
  total,
  onPageChange,
  disabled,
  className,
}: {
  page: number
  pageSize: number
  total: number
  onPageChange: (p: number) => void
  disabled?: boolean
  className?: string
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const safePage = Math.min(page, totalPages)
  const canPrev = safePage > 1
  const canNext = safePage < totalPages
  const from = total === 0 ? 0 : (safePage - 1) * pageSize + 1
  const to = Math.min(safePage * pageSize, total)
  const { lang } = useLang()
  const t = useT(lang)
  const rangeLabel =
    total === 0
      ? t("listPageEmpty")
      : t("listPageRange")
          .replace("{from}", String(from))
          .replace("{to}", String(to))
          .replace("{total}", String(total))

  return (
    <div
      className={cn(
        "flex flex-col gap-2 border-t border-border/60 pt-3 sm:flex-row sm:items-center sm:justify-between",
        className
      )}
    >
      <span className="text-xs text-muted-foreground">{rangeLabel}</span>
      <div className="flex items-center justify-end gap-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 min-w-[4rem] text-xs"
          disabled={disabled || !canPrev}
          onClick={() => onPageChange(safePage - 1)}
        >
          {t("btnPrev")}
        </Button>
        <span className="px-2 text-xs text-muted-foreground tabular-nums">
          {safePage} / {totalPages}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 min-w-[4rem] text-xs"
          disabled={disabled || !canNext}
          onClick={() => onPageChange(safePage + 1)}
        >
          {t("btnNext")}
        </Button>
      </div>
    </div>
  )
}
