"use client"

import * as React from "react"
import { Loader2, ThumbsDown, ThumbsUp } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { sendAiFeedback, type AiFact, type AiModelTier } from "@/lib/ai-center-client"
import { cn } from "@/lib/utils"

export type AiFeedbackTarget = {
  query: string
  answer: string
  conversationId?: number
  messageId?: number | null
  facts?: AiFact[]
  toolNames?: string[]
  model?: string | null
  modelTier?: AiModelTier | null
}

export function AiAnswerFeedback({ t, target }: { t: (k: string) => string; target: AiFeedbackTarget }) {
  const [sent, setSent] = React.useState<1 | -1 | null>(null)
  const [askComment, setAskComment] = React.useState(false)
  const [comment, setComment] = React.useState("")
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState("")

  const submit = async (rating: 1 | -1, note?: string) => {
    setLoading(true)
    setError("")
    try {
      await sendAiFeedback({ ...target, rating, comment: note })
      setSent(rating)
      setAskComment(false)
    } catch {
      setError(t("aiCenterFeedbackFailed"))
    } finally {
      setLoading(false)
    }
  }

  if (sent) {
    return <p className="text-[11px] text-muted-foreground">{t("aiCenterFeedbackThanks")}</p>
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 gap-1 px-2 text-xs"
          disabled={loading}
          onClick={() => void submit(1)}
        >
          <ThumbsUp className="h-3.5 w-3.5" />
          {t("aiCenterFeedbackHelpful")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className={cn("h-7 gap-1 px-2 text-xs", askComment && "bg-muted")}
          disabled={loading}
          onClick={() => setAskComment((v) => !v)}
        >
          <ThumbsDown className="h-3.5 w-3.5" />
          {t("aiCenterFeedbackWrong")}
        </Button>
        {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" /> : null}
      </div>
      {askComment ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <Input
            className="h-8 min-w-[220px] flex-1 text-xs"
            value={comment}
            placeholder={t("aiCenterFeedbackCommentPlaceholder")}
            onChange={(e) => setComment(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void submit(-1, comment)
            }}
          />
          <Button type="button" size="sm" className="h-8 text-xs" disabled={loading} onClick={() => void submit(-1, comment)}>
            {t("aiCenterFeedbackSend")}
          </Button>
        </div>
      ) : null}
      {error ? <p className="text-[11px] text-red-600">{error}</p> : null}
    </div>
  )
}
