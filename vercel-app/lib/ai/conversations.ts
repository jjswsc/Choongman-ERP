import "server-only"

import { getBangkokDateTimeString } from "@/lib/bangkok-time"
import { supabaseInsert, supabaseSelectFilter, supabaseUpdateByFilter } from "@/lib/supabase-server"
import { clipAskHistory, type ErpAskHistoryTurn } from "@/lib/ai/erp-ask-scope"
import type { AiScopedAuth } from "@/lib/ai/types"

export type AiConversationRow = {
  id: number
  title: string
  lastIntent: string | null
  createdAt: string
  updatedAt: string
}

export type AiConversationMessageRow = {
  id: number
  role: "user" | "assistant"
  content: string
  intent: string | null
  createdAt: string
  /** 답변 근거(facts·citations·toolNames·model) — assistant 행만 */
  meta?: Record<string, unknown>
}

const MAX_META_FACTS = 40
const MAX_META_CITATIONS = 20

/** 저장용 meta 정리 — 수치 카드·참조 출처만, 크기 제한 */
export function sanitizeAiTurnMeta(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object") return {}
  const m = raw as Record<string, unknown>
  const out: Record<string, unknown> = {}
  if (Array.isArray(m.facts)) out.facts = m.facts.slice(0, MAX_META_FACTS)
  if (Array.isArray(m.citations)) {
    out.citations = m.citations.slice(0, MAX_META_CITATIONS).map((c) => {
      const x = (c || {}) as Record<string, unknown>
      return {
        id: String(x.id || ""),
        source: String(x.source || ""),
        title: String(x.title || "").slice(0, 200),
        snippet: String(x.snippet || "").slice(0, 300),
      }
    })
  }
  if (Array.isArray(m.toolNames)) out.toolNames = m.toolNames.map(String).slice(0, 20)
  if (m.model != null) out.model = String(m.model).slice(0, 60)
  if (m.modelTier === "fast" || m.modelTier === "advanced") out.modelTier = m.modelTier
  return out
}

export async function listAiConversations(scoped: AiScopedAuth, limit = 20): Promise<AiConversationRow[]> {
  const filters = [
    `user_name=eq.${encodeURIComponent(scoped.name)}`,
    `user_store=eq.${encodeURIComponent(scoped.store || "All")}`,
    "order=updated_at.desc",
    `limit=${Math.max(1, Math.min(limit, 50))}`,
  ]
  const rows = await supabaseSelectFilter("ai_conversations", filters.join("&"), {
    select: "id,title,last_intent,created_at,updated_at",
  }).catch(() => [])
  return ((rows as Record<string, unknown>[]) || []).map((r) => ({
    id: Number(r.id || 0),
    title: String(r.title || ""),
    lastIntent: r.last_intent == null ? null : String(r.last_intent),
    createdAt: String(r.created_at || ""),
    updatedAt: String(r.updated_at || ""),
  }))
}

export async function getAiConversationMessages(
  scoped: AiScopedAuth,
  conversationId: number
): Promise<{ conversation: AiConversationRow | null; messages: AiConversationMessageRow[] }> {
  const convRows = await supabaseSelectFilter(
    "ai_conversations",
    `id=eq.${conversationId}&user_name=eq.${encodeURIComponent(scoped.name)}&user_store=eq.${encodeURIComponent(scoped.store || "All")}`,
    { limit: 1, select: "id,title,last_intent,created_at,updated_at" }
  ).catch(() => [])
  const conv = (convRows as Record<string, unknown>[])?.[0]
  if (!conv) return { conversation: null, messages: [] }

  const msgRows = await supabaseSelectFilter(
    "ai_conversation_messages",
    `conversation_id=eq.${conversationId}&order=id.asc&limit=100`,
    { select: "id,role,content,intent,meta_json,created_at" }
  ).catch(() => [])

  return {
    conversation: {
      id: Number(conv.id || 0),
      title: String(conv.title || ""),
      lastIntent: conv.last_intent == null ? null : String(conv.last_intent),
      createdAt: String(conv.created_at || ""),
      updatedAt: String(conv.updated_at || ""),
    },
    messages: ((msgRows as Record<string, unknown>[]) || []).map((m) => ({
      id: Number(m.id || 0),
      role: String(m.role || "user") === "assistant" ? "assistant" : "user",
      content: String(m.content || ""),
      intent: m.intent == null ? null : String(m.intent),
      createdAt: String(m.created_at || ""),
      ...(String(m.role || "") === "assistant" && m.meta_json && typeof m.meta_json === "object"
        ? { meta: m.meta_json as Record<string, unknown> }
        : {}),
    })),
  }
}

export async function loadErpAskHistory(
  scoped: AiScopedAuth,
  conversationId: number | undefined
): Promise<ErpAskHistoryTurn[]> {
  const id = Number(conversationId || 0)
  if (!Number.isFinite(id) || id <= 0) return []
  const detail = await getAiConversationMessages(scoped, id)
  return clipAskHistory(detail.messages.map((m) => ({ role: m.role, content: m.content })))
}

export async function saveAiConversationTurn(input: {
  scoped: AiScopedAuth
  conversationId?: number
  query: string
  answer: string
  intent: string
  meta?: Record<string, unknown>
}): Promise<{ conversationId: number; assistantMessageId: number | null }> {
  const now = getBangkokDateTimeString()
  let convId = Number(input.conversationId || 0)

  if (!convId) {
    const title = input.query.trim().slice(0, 80) || "AI 질의"
    const inserted = await supabaseInsert("ai_conversations", {
      user_name: input.scoped.name,
      user_role: input.scoped.role,
      user_store: input.scoped.store || "All",
      title,
      last_intent: input.intent,
      created_at: now,
      updated_at: now,
    })
    convId = Number((inserted as { id?: number }[])?.[0]?.id || 0)
  } else {
    await supabaseUpdateByFilter("ai_conversations", `id=eq.${convId}`, {
      updated_at: now,
      last_intent: input.intent,
    })
  }

  if (!convId) throw new Error("conversation insert failed")

  await supabaseInsert("ai_conversation_messages", {
    conversation_id: convId,
    role: "user",
    content: input.query,
    intent: input.intent,
    meta_json: {},
    created_at: now,
  })
  const assistantRows = await supabaseInsert("ai_conversation_messages", {
    conversation_id: convId,
    role: "assistant",
    content: input.answer,
    intent: input.intent,
    meta_json: sanitizeAiTurnMeta(input.meta),
    created_at: now,
  })
  const assistantMessageId = Number((assistantRows as { id?: number }[])?.[0]?.id || 0) || null

  return { conversationId: convId, assistantMessageId }
}
