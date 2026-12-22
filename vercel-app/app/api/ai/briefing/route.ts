import { NextRequest, NextResponse } from "next/server"
import { requireAiAccess } from "@/lib/ai/auth"
import { aiRateLimit } from "@/lib/ai/rate-limit"
import { buildAiDataPolicy } from "@/lib/ai/policy"
import { getOrBuildDailyBriefing, toBriefingLang } from "@/lib/ai/daily-briefing"
import { getBangkokTodayDateString } from "@/lib/bangkok-time"

export const maxDuration = 60

export async function GET(req: NextRequest) {
  const headers = new Headers()
  headers.set("Access-Control-Allow-Origin", "*")
  const access = await requireAiAccess(req)
  if (!access.ok) return access.response

  if (buildAiDataPolicy({ scoped: access.scoped, intent: "reporting" }).roleTier === "other") {
    return NextResponse.json({ error: "Forbidden", code: "AI_FORBIDDEN" }, { status: 403, headers })
  }
  const sp = req.nextUrl.searchParams
  const refresh = sp.get("refresh") === "1"
  if (refresh) {
    const rl = aiRateLimit(`ai:briefing:${access.scoped.name}:${access.scoped.store}`, 20, 60 * 60 * 1000)
    if (!rl.ok) {
      return NextResponse.json({ error: "Rate limit exceeded", code: "AI_RATE_LIMITED" }, { status: 429, headers })
    }
  }
  const dateRaw = String(sp.get("date") || "").trim().slice(0, 10)
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) && dateRaw <= getBangkokTodayDateString() ? dateRaw : undefined

  try {
    const { briefing, cached } = await getOrBuildDailyBriefing({
      scoped: access.scoped,
      scopeStore: String(sp.get("store") || access.scoped.store || "All").trim(),
      date,
      lang: toBriefingLang(sp.get("lang")),
      refresh,
    })
    return NextResponse.json({ briefing, cached }, { headers })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e), code: "AI_INTERNAL_ERROR" },
      { status: 500, headers }
    )
  }
}
