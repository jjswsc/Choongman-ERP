import { NextRequest } from "next/server"
import { aiForwardAuthHeaders, requireAiAccess } from "@/lib/ai/auth"
import { aiRateLimit } from "@/lib/ai/rate-limit"
import { logAiUsage } from "@/lib/ai/audit"
import { runErpAsk } from "@/lib/ai/erp-ask"
import { loadErpAskHistory } from "@/lib/ai/conversations"
import type { AiIntent } from "@/lib/ai/types"

export const maxDuration = 60

function parseIntent(raw: unknown): AiIntent {
  const v = String(raw || "").trim()
  if (v === "reporting" || v === "ops_recommend") return v
  return "qa"
}

export async function POST(req: NextRequest) {
  const access = await requireAiAccess(req)
  if (!access.ok) return access.response

  const rl = aiRateLimit(`ai:ask:${access.scoped.name}:${access.scoped.store}`, 50, 60 * 60 * 1000)
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", code: "AI_RATE_LIMITED" }), { status: 429 })
  }

  let body: Record<string, unknown> = {}
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), { status: 400 })
  }

  const query = String(body.query || "").trim()
  if (!query) {
    return new Response(JSON.stringify({ error: "query is required" }), { status: 400 })
  }
  const intent = parseIntent(body.intent)
  const dateRange = body.dateRange as { start?: string; end?: string } | undefined
  const conversationId = body.conversationId == null ? undefined : Number(body.conversationId)

  const startedAt = Date.now()
  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`))
      }
      let note = `intent=${intent},stream=1`
      try {
        const history = await loadErpAskHistory(access.scoped, conversationId)
        for await (const ev of runErpAsk({
          scoped: access.scoped,
          query,
          intent,
          lang: String(body.lang || "ko"),
          requestedStore: String(body.store || access.scoped.store || "All").trim(),
          requestedStart: String(dateRange?.start || "").trim().slice(0, 10),
          requestedEnd: String(dateRange?.end || "").trim().slice(0, 10),
          history,
          authHeaders: aiForwardAuthHeaders(req),
        })) {
          if (ev.type === "meta") send({ type: "meta", meta: ev.meta, citations: [] })
          else if (ev.type === "tool") send({ type: "tool", name: ev.name, label: ev.label, status: ev.status })
          else if (ev.type === "citations") send({ type: "citations", citations: ev.citations })
          else if (ev.type === "facts") send({ type: "facts", facts: ev.facts })
          else if (ev.type === "store_ops") {
            send({
              type: "meta",
              storeOpsMetrics: ev.insight.metrics ?? null,
              storeBreakdown: ev.insight.storeBreakdown ?? null,
            })
          } else if (ev.type === "delta") send({ type: "delta", text: ev.text })
          else {
            send({
              type: "done",
              model: ev.model,
              usage: ev.usage,
              toolNames: ev.toolNames,
              modelTier: ev.modelTier,
            })
            note += `,tier=${ev.modelTier},route=${ev.routingReason},tools=${ev.toolNames.join("|") || "-"}`
            await logAiUsage({
              scoped: access.scoped,
              route: "/api/ai/ask/stream",
              model: ev.model,
              promptTokens: ev.usage?.promptTokens,
              completionTokens: ev.usage?.completionTokens,
              totalTokens: ev.usage?.totalTokens,
              success: true,
              latencyMs: Date.now() - startedAt,
              note,
            })
          }
        }
      } catch (e) {
        send({ type: "error", message: e instanceof Error ? e.message : String(e) })
        await logAiUsage({
          scoped: access.scoped,
          route: "/api/ai/ask/stream",
          success: false,
          latencyMs: Date.now() - startedAt,
          note: e instanceof Error ? e.message : String(e),
        })
      } finally {
        controller.enqueue(encoder.encode("data: [DONE]\n\n"))
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": "*",
    },
  })
}
