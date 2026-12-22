import "server-only"

import { addBangkokCalendarDays, getBangkokDateTimeString, getBangkokTodayDateString } from "@/lib/bangkok-time"
import { supabaseInsert, supabaseSelectFilter } from "@/lib/supabase-server"
import type { AiDataPolicy } from "@/lib/ai/policy"
import type { AiScopedAuth } from "@/lib/ai/types"

export type AiFeedbackRating = 1 | -1

export type AiFeedbackItem = {
  id: number
  createdAt: string
  userName: string
  userStore: string
  rating: AiFeedbackRating
  comment: string
  query: string
  answer: string
  toolNames: string
  model: string
  modelTier: string
  conversationId: number | null
}

export async function saveAiAnswerFeedback(input: {
  scoped: AiScopedAuth
  rating: AiFeedbackRating
  comment?: string
  query: string
  answer: string
  conversationId?: number | null
  messageId?: number | null
  facts?: unknown
  toolNames?: string[]
  model?: string | null
  modelTier?: string | null
}): Promise<{ id: number | null }> {
  const rows = await supabaseInsert("ai_answer_feedback", {
    created_at: getBangkokDateTimeString(),
    user_name: input.scoped.name,
    user_role: input.scoped.role,
    user_store: input.scoped.store || "All",
    conversation_id: input.conversationId || null,
    message_id: input.messageId || null,
    rating: input.rating,
    comment: String(input.comment || "").slice(0, 2000),
    query: String(input.query || "").slice(0, 4000),
    answer: String(input.answer || "").slice(0, 12000),
    facts_json: Array.isArray(input.facts) ? input.facts.slice(0, 40) : [],
    tool_names: (input.toolNames || []).join("|").slice(0, 500),
    model: String(input.model || "").slice(0, 60),
    model_tier: String(input.modelTier || "").slice(0, 20),
  })
  return { id: Number((rows as { id?: number }[])?.[0]?.id || 0) || null }
}

export async function loadAiFeedbackOverview(input: {
  scoped: AiScopedAuth
  policy: AiDataPolicy
  days?: number
  limit?: number
}): Promise<{ up: number; down: number; positiveRatePct: number | null; recentNegative: AiFeedbackItem[] }> {
  const days = Math.max(1, Math.min(input.days ?? 7, 90))
  const since = addBangkokCalendarDays(getBangkokTodayDateString(), -(days - 1))
  const parts = [`created_at=gte.${encodeURIComponent(`${since} 00:00:00`)}`]
  if (input.policy.storeScope !== "all") parts.push(`user_store=eq.${encodeURIComponent(input.scoped.store || "")}`)
  const rows = ((await supabaseSelectFilter("ai_answer_feedback", parts.join("&"), {
    select: "id,created_at,user_name,user_store,rating,comment,query,answer,tool_names,model,model_tier,conversation_id",
    order: "id.desc",
    limit: 2000,
  }).catch(() => [])) || []) as Record<string, unknown>[]
  const up = rows.filter((r) => Number(r.rating) > 0).length
  const down = rows.filter((r) => Number(r.rating) < 0).length
  const total = up + down
  return {
    up,
    down,
    positiveRatePct: total ? Math.round((up / total) * 1000) / 10 : null,
    recentNegative: rows
      .filter((r) => Number(r.rating) < 0)
      .slice(0, Math.max(1, Math.min(input.limit ?? 20, 50)))
      .map((r) => ({
        id: Number(r.id || 0),
        createdAt: String(r.created_at || ""),
        userName: String(r.user_name || ""),
        userStore: String(r.user_store || ""),
        rating: -1 as const,
        comment: String(r.comment || ""),
        query: String(r.query || ""),
        answer: String(r.answer || "").slice(0, 600),
        toolNames: String(r.tool_names || ""),
        model: String(r.model || ""),
        modelTier: String(r.model_tier || ""),
        conversationId: r.conversation_id == null ? null : Number(r.conversation_id),
      })),
  }
}
