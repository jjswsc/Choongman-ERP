"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { AiCenterStoreSelect, AI_CENTER_ALL_STORE } from "@/components/ai/ai-center-shared"
import { handoffAiAnswer } from "@/lib/ai-center-client"
import { stashAiNoticeHandoff, stashAiTaskHandoff } from "@/lib/ai/handoff-storage"

export type AiHandoffDraft = {
  kind: "notice" | "task"
  title: string
  content: string
  targetStore: string
}

export function AiHandoffDialog({
  t,
  draft,
  stores,
  canSelectAllStore,
  onClose,
}: {
  t: (k: string) => string
  draft: AiHandoffDraft | null
  stores: string[]
  canSelectAllStore: boolean
  onClose: () => void
}) {
  const router = useRouter()
  const [title, setTitle] = React.useState("")
  const [content, setContent] = React.useState("")
  const [targetStore, setTargetStore] = React.useState(AI_CENTER_ALL_STORE)
  const [dueDate, setDueDate] = React.useState("")
  const [loading, setLoading] = React.useState(false)

  React.useEffect(() => {
    if (!draft) return
    setTitle(draft.title)
    setContent(draft.content)
    setTargetStore(draft.targetStore || AI_CENTER_ALL_STORE)
    setDueDate("")
  }, [draft])

  const go = async () => {
    if (!draft || !title.trim()) return
    setLoading(true)
    const isNotice = draft.kind === "notice"
    if (isNotice) stashAiNoticeHandoff({ title: title.trim(), content: content.trim(), targetStore })
    else stashAiTaskHandoff({ title: title.trim(), description: content.trim(), dueDate })
    let url = isNotice ? "/admin/notices?aiHandoff=notice" : "/admin/work-log?aiHandoff=task"
    try {
      const res = await handoffAiAnswer({
        kind: draft.kind,
        title: title.trim(),
        content: content.trim(),
        targetStore,
        dueDate,
      })
      if (res.url) url = res.url
    } catch {
      // 기록 실패해도 전달은 sessionStorage로 이미 되어 있으므로 화면 이동은 계속한다
    }
    setLoading(false)
    onClose()
    router.push(url)
  }

  const isNotice = draft?.kind === "notice"
  return (
    <Dialog open={!!draft} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isNotice ? t("aiCenterHandoffNoticeTitle") : t("aiCenterHandoffTaskTitle")}</DialogTitle>
          <DialogDescription>
            {isNotice ? t("aiCenterHandoffNoticeDesc") : t("aiCenterHandoffTaskDesc")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <p className="mb-1 text-xs text-muted-foreground">{t("aiCenterHandoffTitleLabel")}</p>
            <Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">{t("aiCenterHandoffContentLabel")}</p>
            <Textarea className="min-h-[220px]" value={content} onChange={(e) => setContent(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <p className="mb-1 text-xs text-muted-foreground">{t("stockFilterStore")}</p>
              <AiCenterStoreSelect
                value={targetStore}
                onChange={setTargetStore}
                stores={stores}
                canSelectAll={canSelectAllStore}
                allLabel={t("aiCenterPlaceholderAll")}
                className="h-9"
                disabled={!canSelectAllStore}
              />
            </div>
            {!isNotice ? (
              <div>
                <p className="mb-1 text-xs text-muted-foreground">{t("aiCenterHandoffDueLabel")}</p>
                <Input type="date" className="h-9" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </div>
            ) : null}
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
            {t("close")}
          </Button>
          <Button type="button" onClick={() => void go()} disabled={loading || !title.trim()}>
            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {isNotice ? t("aiCenterHandoffGoNotice") : t("aiCenterHandoffGoTask")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
