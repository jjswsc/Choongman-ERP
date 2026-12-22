import { NextRequest, NextResponse } from "next/server"
import { runDailyBriefingCron } from "@/lib/ai/daily-briefing-cron"
import { cronAuthErrorResponse, isCronAuthorized } from "@/lib/verify-cron-auth"

export const maxDuration = 120

/** AI 아침 브리핑 — 매일 01:00 UTC(방콕 08:00). 어제 영업 기준. */
export async function GET(req: NextRequest) {
  const headers = new Headers()
  headers.set("Access-Control-Allow-Origin", "*")

  const cronDenied = cronAuthErrorResponse(req, headers)
  if (cronDenied) return cronDenied
  if (!isCronAuthorized(req)) {
    return NextResponse.json({ success: false, message: "unauthorized" }, { status: 401, headers })
  }

  try {
    const result = await runDailyBriefingCron()
    return NextResponse.json({ success: true, ...result }, { headers })
  } catch (e) {
    console.error("ai-daily-briefing cron:", e)
    return NextResponse.json({ success: false, message: (e as Error).message }, { status: 500, headers })
  }
}
