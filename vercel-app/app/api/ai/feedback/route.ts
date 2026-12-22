import { NextRequest, NextResponse } from "next/server"
import { requireAiAccess } from "@/lib/ai/auth"
import { buildAiDataPolicy } from "@/lib/ai/policy"
import { loadAiFeedbackOverview, saveAiAnswerFeedback } from "@/lib/ai/feedback"

export async function GET(req: NextRequest) {
  const headers = new Headers()
  headers.set("Access-Control-Allow-Origin", "*")
  const access = await requireAiAccess(req)
  if (!access.ok) return access.response
  const sp = req.nextUrl.searchParams
  const policy = buildAiDataPolicy({ scoped: access.scoped, intent: "reporting" })
  const overview = await loadAiFeedbackOverview({
    scoped: access.scoped,
    policy,
    days: Number(sp.get("days") || 7),
    limit: Number(sp.get("limit") || 20),
  })
  return NextResponse.json(overview, { headers })
}

export async function POST(req: NextRequest) {
  const headers = new Headers()
  headers.set("Access-Control-Allow-Origin", "*")
  const access = await requireAiAccess(req)
  if (!access.ok) return access.response

  let body: Record<string, unknown> = {}
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: "Invalid JSON", code: "AI_INVALID_JSON" }, { status: 400, headers })
  }
  const rating = Number(body.rating)
  const query = String(body.query || "").trim()
  const answer = String(body.answer || "").trim()
  if ((rating !== 1 && rating !== -1) || !query || !answer) {
    return NextResponse.json({ error: "rating(1|-1), query, answer required", code: "AI_VALIDATION_ERROR" }, { status: 400, headers })
  }
  try {
    const saved = await saveAiAnswerFeedback({
      scoped: access.scoped,
      rating,
      comment: String(body.comment || ""),
      query,
      answer,
      conversationId: body.conversationId == null ? null : Number(body.conversationId) || null,
      messageId: body.messageId == null ? null : Number(body.messageId) || null,
      facts: body.facts,
      toolNames: Array.isArray(body.toolNames) ? body.toolNames.map(String) : [],
      model: body.model == null ? null : String(body.model),
      modelTier: body.modelTier == null ? null : String(body.modelTier),
    })
    return NextResponse.json({ ok: true, id: saved.id }, { headers })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e), code: "AI_INTERNAL_ERROR" },
      { status: 500, headers }
    )
  }
}
