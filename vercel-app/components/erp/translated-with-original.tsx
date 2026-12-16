"use client"

import { useLang } from "@/lib/lang-context"
import { useT } from "@/lib/i18n"
import { shouldShowTranslatedOriginal } from "@/lib/translated-with-original"
import { cn } from "@/lib/utils"

export { shouldShowTranslatedOriginal }

type TranslatedWithOriginalProps = {
  original?: string | null
  translated?: string | null
  empty?: string
  className?: string
  textClassName?: string
  originalClassName?: string
  preserveWhitespace?: boolean
  inline?: boolean
}

/** 번역문을 앞에 두고, 번역이 원문과 다르면 원문을 아래에 남긴다. `<p>` 안에서도 쓸 수 있게 span만 사용. */
export function TranslatedWithOriginal({
  original,
  translated,
  empty = "",
  className,
  textClassName,
  originalClassName,
  preserveWhitespace,
  inline,
}: TranslatedWithOriginalProps) {
  const { lang } = useLang()
  const t = useT(lang)
  const src = String(original ?? "").trim()
  if (!src) return empty ? <>{empty}</> : null
  const tr = String(translated ?? "").trim() || src
  const showOriginal = shouldShowTranslatedOriginal(src, tr)
  const wrapCn = preserveWhitespace ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : undefined
  return (
    <span className={cn(inline ? "inline max-w-full" : "block max-w-full", className)}>
      <span className={cn(wrapCn, textClassName)}>{tr}</span>
      {showOriginal ? (
        <span
          className={cn(
            "mt-0.5 block text-[10px] font-normal leading-snug text-muted-foreground",
            wrapCn,
            originalClassName
          )}
        >
          {t("text_original")}: {src}
        </span>
      ) : null}
    </span>
  )
}
