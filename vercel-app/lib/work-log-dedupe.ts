/** 업무일지 content 정규화·중복 제거 */

export function normalizeWorkLogContent(content: string): string {
  return String(content || "")
    .trim()
    .replace(/\s+/g, " ")
}

export function workLogContentKey(content: string): string {
  return normalizeWorkLogContent(content).toLowerCase()
}

/** 너무 짧은 제목(「AB」 등)이 다른 업무를 삼키지 않게 하는 최소 길이 */
const WORK_LOG_CONTINUATION_MIN_CHARS = 8

/**
 * 완료 본문이 이전 본문 뒤에 이어서 쓴 것인지.
 * 공백 정규화 후 앞부분이 같고, 뒤가 공백이거나 문자 체계가 바뀔 때만 인정한다.
 * (「check stock」+「room」처럼 단어를 붙여 쓴 다른 업무는 제외)
 */
export function finishedWorkLogContinuesPrevious(
  previousContent: string,
  finishedContent: string
): boolean {
  const prev = workLogContentKey(previousContent)
  const done = workLogContentKey(finishedContent)
  if (!prev || !done || prev === done) return false
  if (prev.length < WORK_LOG_CONTINUATION_MIN_CHARS) return false
  if (!done.startsWith(prev)) return false
  const boundary = done.charAt(prev.length)
  if (boundary === " ") return true
  const prevLast = prev.charAt(prev.length - 1)
  const prevIsLatin = /[a-z0-9]/i.test(prevLast)
  const nextIsLatin = /[a-z0-9]/i.test(boundary)
  return prevIsLatin !== nextIsLatin
}

/** 본문 길이가 이 정도일 때만 중간 수정(같은 업무)으로 본다 */
const WORK_LOG_REVISION_MIN_CHARS = 24
/** 1에 가까울수록 같은 문장. 매장명 한두 곳 추가 정도는 넘기고, 다른 업무는 남긴다 */
const WORK_LOG_REVISION_SIMILARITY = 0.85

function workLogEditDistance(a: string, b: string, maxDist: number): number {
  const n = a.length
  const m = b.length
  if (Math.abs(n - m) > maxDist) return maxDist + 1
  if (n === 0) return m
  if (m === 0) return n
  let prev = new Array<number>(m + 1)
  let cur = new Array<number>(m + 1)
  for (let j = 0; j <= m; j++) prev[j] = j
  for (let i = 1; i <= n; i++) {
    cur[0] = i
    let rowMin = cur[0]
    const ca = a.charCodeAt(i - 1)
    for (let j = 1; j <= m; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
      if (cur[j] < rowMin) rowMin = cur[j]
    }
    if (rowMin > maxDist) return maxDist + 1
    const swap = prev
    prev = cur
    cur = swap
  }
  return prev[m]
}

/**
 * 같은 업무를 조금 고친 것인지.
 * 완전히 같거나, 뒤에 이어 썼거나, 긴 문장의 중간만 바꾼 경우(매장명 추가 등).
 */
export function workLogContentsAreSameTask(a: string, b: string): boolean {
  const x = workLogContentKey(a)
  const y = workLogContentKey(b)
  if (!x || !y) return false
  if (x === y) return true
  if (finishedWorkLogContinuesPrevious(a, b) || finishedWorkLogContinuesPrevious(b, a)) return true
  const maxLen = Math.max(x.length, y.length)
  const minLen = Math.min(x.length, y.length)
  if (minLen < WORK_LOG_REVISION_MIN_CHARS) return false
  if (minLen / maxLen < 0.75) return false
  const maxDist = Math.floor(maxLen * (1 - WORK_LOG_REVISION_SIMILARITY))
  const dist = workLogEditDistance(x, y, maxDist)
  return 1 - dist / maxLen >= WORK_LOG_REVISION_SIMILARITY
}

export type WorkLogItemLike = {
  id: string
  content: string
  progress: number
  status: string
  priority?: string
  managerCheck?: string
  managerComment?: string
}

function statusRank(status: string, progress: number): number {
  const p = Number(progress) || 0
  if (p >= 100 || status === "Finish") return 3
  if (status === "Today") return 2
  if (status === "Continue" || status === "Carry Over") return 1
  return 0
}

/** 같은 업무 내용이 여러 행이면 진행률·상태 기준으로 하나만 남김 */
export function dedupeWorkLogItemsByContent<T extends WorkLogItemLike>(items: T[]): T[] {
  const byKey = new Map<string, T>()
  for (const item of items) {
    const key = workLogContentKey(item.content)
    if (!key) {
      byKey.set(`__id__${item.id}`, item)
      continue
    }
    const prev = byKey.get(key)
    if (!prev) {
      byKey.set(key, item)
      continue
    }
    const prevRank = statusRank(prev.status, Number(prev.progress) || 0)
    const curRank = statusRank(item.status, Number(item.progress) || 0)
    const prevP = Number(prev.progress) || 0
    const curP = Number(item.progress) || 0
    if (curRank > prevRank || (curRank === prevRank && curP >= prevP)) {
      byKey.set(key, item)
    }
  }
  return Array.from(byKey.values())
}

export function isEphemeralWorkLogId(id: string | undefined | null): boolean {
  const s = String(id || "").trim()
  return !s || s.startsWith("_temp_")
}

export type WorkLogDayBucketItem = {
  id: string
  content: string
  progress: number
  status: string
  priority: string
  managerCheck: string
  managerComment: string
}

export type WorkLogDayPartitionRow = {
  id: string
  log_date?: string | Date | null
  content?: string | null
  progress?: number | null
  status?: string | null
  priority?: string | null
  manager_check?: string | null
  manager_comment?: string | null
}

function toWorkLogDateStr(v: string | Date | null | undefined): string {
  if (!v) return ""
  return typeof v === "string" ? v.slice(0, 10) : String(v).slice(0, 10)
}

function isCarriedWorkClosedByFinish(content: string, finishedContents: string[]): boolean {
  if (!workLogContentKey(content)) return false
  for (const done of finishedContents) {
    if (workLogContentsAreSameTask(content, done)) return true
  }
  return false
}

type ContinueDraft = WorkLogDayBucketItem & { logDate: string }

/** 수정 전·후가 같이 있으면 더 최근 날짜, 그다음 진행률이 높은 쪽만 남긴다 */
function collapseContinueRevisions(items: ContinueDraft[]): WorkLogDayBucketItem[] {
  const kept: ContinueDraft[] = []
  for (const it of items) {
    if (!workLogContentKey(it.content)) {
      kept.push(it)
      continue
    }
    const idx = kept.findIndex((k) => workLogContentsAreSameTask(k.content, it.content))
    if (idx < 0) {
      kept.push(it)
      continue
    }
    const current = kept[idx]
    const later = it.logDate !== current.logDate ? it.logDate > current.logDate : false
    const earlier = it.logDate !== current.logDate ? it.logDate < current.logDate : false
    const higher = (Number(it.progress) || 0) > (Number(current.progress) || 0)
    const longer =
      workLogContentKey(it.content).length > workLogContentKey(current.content).length
    if (later || (!earlier && (higher || longer))) kept[idx] = it
  }
  return kept.map(({ logDate: _logDate, ...rest }) => rest)
}

/** 같은 날 완료 칸에서, 이어 쓴 긴 문장이 있으면 짧은 옛 문장은 뺀다 */
function dropContinuedShorterItems<T extends { content: string }>(items: T[]): T[] {
  return items.filter(
    (it) => !items.some((other) => finishedWorkLogContinuesPrevious(it.content, other.content))
  )
}

/**
 * 선택일 기준 완료/이월/오늘 칸 분류.
 * 과거 Continue 끌어올 때 — 같은 문장·이어 쓴 문장·중간만 고친 문장이
 * 선택일(또는 그 전)에 있으면 옛 건은 뺀다.
 */
export function partitionWorkLogRowsForDate(
  rows: WorkLogDayPartitionRow[],
  dateStr: string,
  opts?: { maxPastContinue?: number }
): {
  finish: WorkLogDayBucketItem[]
  continueItems: WorkLogDayBucketItem[]
  todayItems: WorkLogDayBucketItem[]
} {
  const finish: WorkLogDayBucketItem[] = []
  const continueItems: ContinueDraft[] = []
  const todayItems: WorkLogDayBucketItem[] = []
  const maxPast = opts?.maxPastContinue ?? 20
  const finishedOnOrBefore: string[] = []
  for (const r of rows) {
    const rowDateStr = toWorkLogDateStr(r.log_date)
    if (!rowDateStr || rowDateStr > dateStr) continue
    const progress = Number(r.progress) || 0
    const status = String(r.status || "")
    if (status !== "Finish" && progress < 100) continue
    const content = String(r.content || "")
    if (workLogContentKey(content)) finishedOnOrBefore.push(content)
  }

  for (const r of rows) {
    const rowDateStr = toWorkLogDateStr(r.log_date)
    if (!rowDateStr) continue
    const item: WorkLogDayBucketItem = {
      id: String(r.id || ""),
      content: String(r.content || ""),
      progress: Number(r.progress) || 0,
      status: String(r.status || ""),
      priority: String(r.priority || ""),
      managerCheck: String(r.manager_check || ""),
      managerComment: String(r.manager_comment || ""),
    }
    if (rowDateStr !== dateStr) continue
    if (item.status === "Superseded") continue
    if (item.status === "Finish" || item.progress >= 100) finish.push(item)
    else if (item.status === "Continue") continueItems.push({ ...item, logDate: rowDateStr })
    else todayItems.push(item)
  }

  const takenKeys = new Set<string>()
  for (const it of [...finish, ...continueItems, ...todayItems]) {
    const key = workLogContentKey(it.content)
    if (key) takenKeys.add(key)
  }

  for (const r of rows) {
    if (continueItems.length >= maxPast) break
    const rowDateStr = toWorkLogDateStr(r.log_date)
    if (!rowDateStr || rowDateStr >= dateStr) continue
    if (String(r.status || "") !== "Continue") continue
    const progress = Number(r.progress) || 0
    if (progress >= 100) continue
    const content = String(r.content || "")
    const key = workLogContentKey(content)
    if (key && takenKeys.has(key)) continue
    if (isCarriedWorkClosedByFinish(content, finishedOnOrBefore)) continue
    continueItems.push({
      id: String(r.id || ""),
      content,
      progress,
      priority: String(r.priority || ""),
      status: "Continue",
      logDate: rowDateStr,
      managerCheck: "",
      managerComment: "⚡ 이월됨 (" + rowDateStr + ")",
    })
    if (key) takenKeys.add(key)
  }

  const finishOut = dropContinuedShorterItems(dedupeWorkLogItemsByContent(finish))
  const finishKeys = new Set(
    finishOut.map((it) => workLogContentKey(it.content)).filter(Boolean)
  )
  const continueOut = collapseContinueRevisions(
    dedupeWorkLogItemsByContent(continueItems).filter(
      (it) => !isCarriedWorkClosedByFinish(it.content, finishedOnOrBefore)
    )
  )
  const continueKeys = new Set(
    continueOut.map((it) => workLogContentKey(it.content)).filter(Boolean)
  )
  const todayOut = dedupeWorkLogItemsByContent(todayItems).filter((it) => {
    const key = workLogContentKey(it.content)
    if (!key) return true
    if (finishKeys.has(key) || continueKeys.has(key)) return false
    return true
  })

  return {
    finish: finishOut,
    continueItems: continueOut,
    todayItems: todayOut,
  }
}

/** 업무 검토·리포트 행(관리자 리포트 API 등) */
export type WorkLogReportRowLike = {
  id: string
  date: string
  name: string
  content: string
  progress: number
  status: string
  dept?: string
  priority?: string
  managerCheck?: string
  managerComment?: string
}

/** 업무 검토·리포트: 같은 날·같은 직원·같은 내용은 한 행만 */
export function dedupeWorkLogReportByDateNameContent<T extends WorkLogReportRowLike>(
  rows: T[]
): T[] {
  const groups = new Map<string, T[]>()
  for (const r of rows) {
    const key = `${r.date}\0${r.name}\0${workLogContentKey(r.content)}`
    const arr = groups.get(key) ?? []
    arr.push(r)
    groups.set(key, arr)
  }
  const out: T[] = []
  for (const arr of groups.values()) {
    if (arr.length === 1) {
      out.push(arr[0])
      continue
    }
    const pick = dedupeWorkLogItemsByContent(
      arr.map((r) => ({
        id: r.id,
        content: r.content,
        progress: r.progress,
        status: r.status,
      }))
    )[0]
    out.push(arr.find((r) => r.id === pick.id) ?? arr[0])
  }
  return out.sort(
    (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
  )
}
