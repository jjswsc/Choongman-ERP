import { NextRequest, NextResponse } from "next/server"
import { requireAiAccess } from "@/lib/ai/auth"
import { aiRateLimit } from "@/lib/ai/rate-limit"
import { executeAiAction, validateAiActionInput } from "@/lib/ai/action-catalog"
import { getBangkokDateTimeString } from "@/lib/bangkok-time"
import { supabaseInsert, supabaseUpdateByFilter } from "@/lib/supabase-server"
import { logAiUsage } from "@/lib/ai/audit"
import { isAiRouteError } from "@/lib/ai/errors"
import { isAccountingRole, isOfficeRole } from "@/lib/permissions"

const ROUTE = "/api/ai/actions/handoff"

/**
 * 답변 → 공지 작성·업무일지 넘기기 기록.
 * 실제 발송·저장은 대상 화면에서 그 화면의 권한으로 하므로 승인 단계를 두지 않는다.
 * 본문 전체는 기록하지 않고, 대상 화면으로 넘길 짧은 주소만 돌려준다.
 */
export async function POST(req: NextRequest) {
  const headers = new Headers()
  headers.set("Access-Control-Allow-Origin", "*")
  const access = await requireAiAccess(req)
  if (!access.ok) return access.response

  const rl = aiRateLimit(`ai:handoff:${access.scoped.name}:${access.scoped.store}`, 120, 60 * 60 * 1000)
  if (!rl.ok) {
    return NextResponse.json(
      { error: "Rate limit exceeded", code: "AI_RATE_LIMITED", retryAfterMs: rl.retryAfterMs },
      { status: 429, headers }
    )
  }

  let body: Record<string, unknown> = {}
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: "Invalid JSON", code: "AI_INVALID_JSON" }, { status: 400, headers })
  }

  const kind = body.kind === "task" ? "task" : body.kind === "notice" ? "notice" : ""
  if (!kind) {
    return NextResponse.json({ error: "kind must be notice or task", code: "AI_VALIDATION_ERROR" }, { status: 400, headers })
  }

  const role = access.scoped.role
  const crossStore = isOfficeRole(role) || isAccountingRole(role)
  const ownStore = String(access.scoped.store || "").trim()
  const requestedStore = String(body.targetStore || "").trim()
  const store = crossStore ? requestedStore || "All" : ownStore
  if (!crossStore && !ownStore) {
    return NextResponse.json({ error: "사용자 매장 정보가 없습니다.", code: "AI_SCOPE_VIOLATION" }, { status: 403, headers })
  }

  const title = String(body.title || "").trim().slice(0, 200)
  const content = String(body.content || "").trim()
  const dueDate = String(body.dueDate || "").trim().slice(0, 10)
  const actionType = kind === "notice" ? "create_notice_draft" : "create_followup_task"
  const payload: Record<string, unknown> =
    kind === "notice"
      ? { title, content: content.slice(0, 20000), targetStore: store }
      : {
          taskTitle: title,
          description: content.slice(0, 4000),
          owner: "",
          storeScope: store,
          dueDate: /^\d{4}-\d{2}-\d{2}$/.test(dueDate) ? dueDate : "",
        }

  const now = getBangkokDateTimeString()
  let requestId = 0
  try {
    const validated = validateAiActionInput({ actionType, reason: "AI 답변에서 바로 넘김", payload })
    const inserted = (await supabaseInsert("ai_action_requests", {
      status: "executed",
      action_type: actionType,
      reason: "AI 답변에서 바로 넘김",
      payload_json: { ...payload, content: undefined, description: String(payload.description || payload.content || "").slice(0, 500) },
      preview: validated.preview,
      requested_by: access.scoped.name,
      requested_role: role,
      requested_store: ownStore || "All",
      approved_by: access.scoped.name,
      approved_at: now,
      created_at: now,
      updated_at: now,
    })) as Record<string, unknown>[] | null
    requestId = Number(inserted?.[0]?.id || 0)

    const exec = await executeAiAction({ requestId, actionType, payload, scoped: access.scoped })
    if (requestId) {
      await supabaseUpdateByFilter("ai_action_requests", `id=eq.${requestId}`, {
        executed_at: now,
        execution_result_type: exec.resultType,
        execution_result_id: exec.resultId,
        updated_at: now,
      })
      await supabaseInsert("ai_action_events", {
        request_id: requestId,
        event_type: "executed",
        actor_name: access.scoped.name,
        actor_role: role,
        detail: `handoff ${exec.resultType}:${exec.resultId}`,
        created_at: now,
      })
    }
    await logAiUsage({ scoped: access.scoped, route: ROUTE, success: true, note: `kind=${kind}` })
    return NextResponse.json(
      { ok: true, url: kind === "notice" ? "/admin/notices?aiHandoff=notice" : "/admin/work-log?aiHandoff=task" },
      { headers }
    )
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (requestId) {
      await supabaseUpdateByFilter("ai_action_requests", `id=eq.${requestId}`, {
        status: "failed",
        error_message: msg.slice(0, 500),
        updated_at: now,
      }).catch(() => null)
    }
    await logAiUsage({ scoped: access.scoped, route: ROUTE, success: false, note: msg })
    const status = isAiRouteError(e) ? e.status : 400
    return NextResponse.json({ error: msg, code: isAiRouteError(e) ? e.code : "AI_VALIDATION_ERROR" }, { status, headers })
  }
}
