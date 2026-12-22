"use client"

import * as React from "react"
import { Database } from "lucide-react"
import { formatAiFactValue, type AiFact } from "@/lib/ai/ai-fact"
import { cn } from "@/lib/utils"

const TONE_CLASS: Record<NonNullable<AiFact["tone"]>, string> = {
  neutral: "",
  good: "border-emerald-500/30 bg-emerald-500/5",
  warn: "border-amber-500/40 bg-amber-500/10",
  bad: "border-red-500/40 bg-red-500/10",
}

/** 같은 도구·수치·범위가 여러 번 조회되면 마지막 값만 */
function dedupeFacts(facts: AiFact[]): AiFact[] {
  const map = new Map<string, AiFact>()
  for (const f of facts) map.set(`${f.tool}|${f.key}|${f.context || ""}`, f)
  return [...map.values()]
}

export function AiFactTiles({
  facts,
  title,
  hint,
  compact,
}: {
  facts: AiFact[] | undefined
  title: string
  hint?: string
  compact?: boolean
}) {
  const list = React.useMemo(() => dedupeFacts(facts || []), [facts])
  if (!list.length) return null
  return (
    <div className="space-y-1.5">
      <p className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground" title={hint}>
        <Database className="h-3 w-3" />
        {title}
      </p>
      <div className={cn("grid gap-1.5", compact ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4")}>
        {list.map((f) => (
          <div
            key={`${f.tool}|${f.key}|${f.context || ""}`}
            className={cn("rounded-lg border bg-background px-2 py-1.5", TONE_CLASS[f.tone || "neutral"])}
          >
            <p className="truncate text-[11px] text-muted-foreground">{f.label}</p>
            <p className="text-sm font-semibold tabular-nums">{formatAiFactValue(f)}</p>
            {f.context ? <p className="truncate text-[10px] text-muted-foreground">{f.context}</p> : null}
          </div>
        ))}
      </div>
    </div>
  )
}
