/**
 * AI 답변 → 공지 작성·업무일지 전달.
 * 본문이 길면 주소창(query)에 다 담기지 않으므로 sessionStorage로 넘기고,
 * 대상 화면은 열릴 때 한 번 읽고 지운다. 기존 주소 방식도 그대로 동작한다.
 */

export const AI_HANDOFF_NOTICE_KEY = "ai_center_handoff_notice"
export const AI_HANDOFF_TASK_KEY = "ai_center_handoff_task"

export type AiNoticeHandoff = {
  title: string
  content: string
  targetStore: string
}

export type AiTaskHandoff = {
  title: string
  description: string
  dueDate: string
}

function write(key: string, value: unknown): boolean {
  if (typeof window === "undefined") return false
  try {
    window.sessionStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

/**
 * 읽고 바로 지운다. React 개발 모드처럼 effect가 두 번 돌아도 같은 값을 돌려주도록
 * 방금 읽은 값은 잠깐 기억한다.
 */
const recent = new Map<string, { at: number; value: unknown }>()

function take<T>(key: string): T | null {
  if (typeof window === "undefined") return null
  try {
    const raw = window.sessionStorage.getItem(key)
    if (!raw) {
      const hit = recent.get(key)
      return hit && Date.now() - hit.at < 3000 ? (hit.value as T) : null
    }
    window.sessionStorage.removeItem(key)
    const parsed = JSON.parse(raw) as T
    if (!parsed || typeof parsed !== "object") return null
    recent.set(key, { at: Date.now(), value: parsed })
    return parsed
  } catch {
    return null
  }
}

export function stashAiNoticeHandoff(draft: AiNoticeHandoff): void {
  write(AI_HANDOFF_NOTICE_KEY, draft)
}

export function takeAiNoticeHandoff(): AiNoticeHandoff | null {
  const v = take<Partial<AiNoticeHandoff>>(AI_HANDOFF_NOTICE_KEY)
  if (!v) return null
  const title = String(v.title || "").trim()
  const content = String(v.content || "").trim()
  if (!title && !content) return null
  return { title, content, targetStore: String(v.targetStore || "").trim() }
}

export function stashAiTaskHandoff(draft: AiTaskHandoff): void {
  write(AI_HANDOFF_TASK_KEY, draft)
}

export function takeAiTaskHandoff(): AiTaskHandoff | null {
  const v = take<Partial<AiTaskHandoff>>(AI_HANDOFF_TASK_KEY)
  if (!v) return null
  const title = String(v.title || "").trim()
  if (!title) return null
  return {
    title,
    description: String(v.description || "").trim(),
    dueDate: String(v.dueDate || "").trim().slice(0, 10),
  }
}

/** 답변 첫 줄을 제목 후보로 (마크다운 기호 제거) */
export function suggestHandoffTitle(answer: string, fallback: string): string {
  const line = String(answer || "")
    .split("\n")
    .map((s) => s.replace(/^[\s#>*\-•\d.)]+/, "").replace(/[*_`]/g, "").trim())
    .find((s) => s.length >= 2)
  return (line || fallback).slice(0, 80)
}
