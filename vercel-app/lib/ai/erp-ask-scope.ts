/** 질문 문구에서 전 매장 조회 여부를 판별하고, 대화 이력을 자른다. */

export type ErpAskHistoryTurn = { role: "user" | "assistant"; content: string }

const ALL_STORE_RE =
  /전\s*매장|전체\s*매장|모든\s*매장|매장\s*전체|all\s*stores?|ทุกสาขา|ทั้งบริษัท|ทุก\s*สาขา/i

export function queryAsksAllStores(query: string): boolean {
  return ALL_STORE_RE.test(String(query || ""))
}

function queryMentionsStore(query: string, storeTokens: string[]): boolean {
  const q = String(query || "").toLowerCase()
  return storeTokens.some((token) => {
    const t = token.trim().toLowerCase()
    return t.length >= 2 && q.includes(t)
  })
}

export function resolveAskStoreFromQuery(input: {
  query: string
  resolvedStore: string
  storeScope: "all" | "own_store"
  history?: ErpAskHistoryTurn[]
  storeTokens?: string[]
}): string {
  if (input.storeScope === "own_store") return input.resolvedStore
  if (queryAsksAllStores(input.query)) return "All"
  const tokens = input.storeTokens || []
  if (queryMentionsStore(input.query, tokens)) return input.resolvedStore
  const priorAll = (input.history || []).some((t) => t.role === "user" && queryAsksAllStores(t.content))
  if (priorAll) return "All"
  return input.resolvedStore
}

const MAX_HISTORY_TURNS = 12
const MAX_HISTORY_CHARS = 3500

export function clipAskHistory(turns: ErpAskHistoryTurn[] | null | undefined): ErpAskHistoryTurn[] {
  const cleaned = (turns || [])
    .map((t) => ({
      role: t.role === "assistant" ? ("assistant" as const) : ("user" as const),
      content: String(t.content || "").trim().slice(0, MAX_HISTORY_CHARS),
    }))
    .filter((t) => t.content)
  return cleaned.slice(-MAX_HISTORY_TURNS)
}
