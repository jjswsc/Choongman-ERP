import "server-only"

import { isLegacyChoongmanErpSupabase } from "@/lib/erp-legacy-supabase"
import { appendSaasTenantFilter, resolveSaasTenantScope } from "@/lib/saas-tenant-scope"
import { supabaseSelectFilter } from "@/lib/supabase-server"
import { pushLineTextMessage } from "@/lib/line-messaging-server"
import { sendFcmToRecipients } from "@/lib/firebase-admin"
import { buildDailyBriefing, saveDailyBriefing, toBriefingLang } from "@/lib/ai/daily-briefing"
import { describeAnomaly } from "@/lib/ai/daily-briefing-core"
import type { AiScopedAuth } from "@/lib/ai/types"

function splitList(raw: string | undefined): string[] {
  return String(raw || "")
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

async function loadPushRecipients(
  scoped: AiScopedAuth,
  roleKeywords: string[]
): Promise<{ store: string; name: string }[]> {
  if (!roleKeywords.length) return []
  const or = roleKeywords.map((k) => `role.ilike.*${encodeURIComponent(k)}*`).join(",")
  let filter = `or=(${or})`
  if (!isLegacyChoongmanErpSupabase()) {
    const scope = await resolveSaasTenantScope({ auth: scoped.auth })
    const scopedFilter = appendSaasTenantFilter(filter, scope, "employees")
    if (scopedFilter === filter) return []
    filter = scopedFilter
  }
  const rows = (await supabaseSelectFilter("employees", filter, {
    select: "store,name,role,resign_date",
    limit: 200,
  }).catch(() => [])) as { store?: string; name?: string; resign_date?: string | null }[] | null
  return (rows || [])
    .filter((r) => r.store && r.name && !String(r.resign_date || "").trim())
    .map((r) => ({ store: String(r.store).trim(), name: String(r.name).trim() }))
}

/**
 * 매일 아침(방콕 08:00) 전 매장 브리핑 생성·저장·발송.
 * Omni(멀티 테넌트) DB는 AI_BRIEFING_TENANT_ID가 있을 때만 그 고객사로 실행한다.
 */
export async function runDailyBriefingCron(): Promise<Record<string, unknown>> {
  if (String(process.env.AI_BRIEFING_DISABLED || "").trim() === "1") return { skipped: "disabled" }
  const tenantId = String(process.env.AI_BRIEFING_TENANT_ID || "").trim()
  if (!isLegacyChoongmanErpSupabase() && !tenantId) return { skipped: "no_tenant" }

  const scoped: AiScopedAuth = {
    auth: { store: "Office", name: "AI Briefing", role: "director", ...(tenantId ? { tenantId } : {}) },
    role: "director",
    name: "AI Briefing",
    store: "Office",
  }
  const lang = toBriefingLang(process.env.AI_BRIEFING_LANG)
  const briefing = await buildDailyBriefing({ scoped, scopeStore: "All", lang })

  const lineTargets = splitList(process.env.AI_BRIEFING_LINE_TO)
  const line = await Promise.all(
    lineTargets.map(async (to) => ({ to, ...(await pushLineTextMessage({ userId: to, text: briefing.text })) }))
  )

  const recipients = await loadPushRecipients(scoped, splitList(process.env.AI_BRIEFING_PUSH_ROLES ?? "director"))
  const pushBody = briefing.anomalies.length
    ? briefing.anomalies.slice(0, 3).map((a) => describeAnomaly(a, lang)).join(" / ")
    : briefing.text.split("\n")[1] || ""
  const push = recipients.length
    ? await sendFcmToRecipients({
        title: briefing.text.split("\n")[0] || "AI briefing",
        body: pushBody.slice(0, 180),
        recipients,
      }).catch(() => ({ sent: 0, failed: recipients.length }))
    : { sent: 0, failed: 0 }

  const sent = { at: briefing.generatedAt, line, push }
  await saveDailyBriefing(scoped, briefing, sent)
  return {
    date: briefing.date,
    stores: briefing.stores.length,
    anomalies: briefing.anomalies.length,
    lineSent: line.filter((l) => l.ok).length,
    lineTargets: lineTargets.length,
    pushSent: push.sent,
  }
}
