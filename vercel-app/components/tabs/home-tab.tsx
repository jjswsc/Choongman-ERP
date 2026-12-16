"use client"

import { useEffect, useState, useCallback, useMemo } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useAuth } from "@/lib/auth-context"
import { useLang } from "@/lib/lang-context"
import { useT } from "@/lib/i18n"
import dynamic from "next/dynamic"
import {
  getMyNotices,
  getMyHrPolicies,
  confirmNoticeRead,
  confirmHrPolicyRead,
  translateTexts,
  type NoticeItem,
  type HrPolicyListItem,
} from "@/lib/api-client"
import { useTranslatedTextMap } from "@/lib/use-ui-translate"
import { TranslatedWithOriginal } from "@/components/erp/translated-with-original"
import { parseHrPolicyContent } from "@/lib/hr-policy-doc-format"
import { bangkokInclusivePeriod, bangkokTodayYmd } from "@/lib/bangkok-date"
import { MY_NOTICES_DB_FETCH_LIMIT } from "@/lib/my-notices-query"
import { isNoticeReadStatus } from "@/lib/notice-read-status"
import { isPurchaseOrderDecisionNotice } from "@/lib/notice-read-aggregation"
import {
  addLocalConfirmedNoticeId,
  applyLocalNoticeReads,
  readLocalConfirmedNoticeIds,
  removeLocalConfirmedNoticeId,
} from "@/lib/notice-read-local"
import {
  addLocalConfirmedHrPolicyId,
  applyLocalHrPolicyReads,
  readLocalConfirmedHrPolicyIds,
  removeLocalConfirmedHrPolicyId,
} from "@/lib/hr-policy-read-local"
import { ListPaginationBar } from "@/components/list-pagination-bar"
import { Megaphone, Bell, Search, FileText, RefreshCw, BookOpen } from "lucide-react"
import { PwaInstallBanner } from "@/components/pwa-install-banner"
import { appAlert } from "@/lib/app-message"

/** app/api/getMyNotices/route.ts 의 DB_FETCH_LIMIT 과 맞출 것 */
const NOTICE_SERVER_FETCH_CAP = MY_NOTICES_DB_FETCH_LIMIT

const PushNotificationSetup = dynamic(
  () => import("@/components/push-notification-setup").then((m) => ({ default: m.PushNotificationSetup })),
  { ssr: false }
)

export function HomeTab() {
  const { auth } = useAuth()
  const { lang } = useLang()
  const t = useT(lang)
  const [notices, setNotices] = useState<NoticeItem[]>([])
  const [noticePage, setNoticePage] = useState(1)
  const [noticeTotal, setNoticeTotal] = useState(0)
  const [noticePageSize] = useState(15)
  const [noticeTruncated, setNoticeTruncated] = useState(false)
  const [loading, setLoading] = useState(true)
  const [expandedId, setExpandedId] = useState<number | null>(null)
  const [statusFilter, setStatusFilter] = useState<'All' | 'Unread' | 'Read'>('Unread') // 첫화면: 미확인 기본
  const [dateFrom, setDateFrom] = useState(() => bangkokInclusivePeriod(bangkokTodayYmd(), 30).startYmd)
  const [dateTo, setDateTo] = useState(() => bangkokTodayYmd())
  const [unreadTotal, setUnreadTotal] = useState<number | null>(null)
  const [confirmingId, setConfirmingId] = useState<number | null>(null)

  const [hrPolicies, setHrPolicies] = useState<HrPolicyListItem[]>([])
  const [hrPage, setHrPage] = useState(1)
  const [hrTotal, setHrTotal] = useState(0)
  const [hrPageSize] = useState(10)
  const [hrTruncated, setHrTruncated] = useState(false)
  const [hrLoading, setHrLoading] = useState(false)
  const [hrExpandedId, setHrExpandedId] = useState<number | null>(null)
  const [hrStatusFilter, setHrStatusFilter] = useState<'All' | 'Unread' | 'Read'>('Unread') // 공지와 동일: 미확인 기본
  const [hrConfirmingId, setHrConfirmingId] = useState<number | null>(null)

  const noticeTexts = useMemo(
    () => notices.flatMap((n) => [n.title, n.content]),
    [notices]
  )
  /** 목록은 제목만 선번역 — 긴 규정 본문까지 일괄 요청하면 잘림·타임아웃으로 원문이 남음 */
  const hrTitleTexts = useMemo(() => hrPolicies.map((h) => h.title), [hrPolicies])
  /** 공지·규정은 선택 언어로 항상 번역 (모바일엔 자동번역 토글이 없음) */
  const getTrans = useTranslatedTextMap(noticeTexts, lang, { force: true })
  const getHrTitleTrans = useTranslatedTextMap(hrTitleTexts, lang, { force: true })
  const [hrBodyTransMap, setHrBodyTransMap] = useState<Record<number, string>>({})

  useEffect(() => {
    if (hrExpandedId == null) return
    const expandedId = hrExpandedId
    const row = hrPolicies.find((h) => h.id === expandedId)
    if (!row) return
    const body = parseHrPolicyContent(String(row.content || "")).body.trim()
    if (!body) {
      setHrBodyTransMap((m) => ({ ...m, [expandedId]: "" }))
      return
    }
    // 이전 언어 잔상 제거 후 로딩(빈 문자열 ≠ 미요청: undefined만 로딩)
    setHrBodyTransMap((m) => {
      const next = { ...m }
      delete next[expandedId]
      return next
    })
    let cancelled = false
    void translateTexts([body], lang, { force: true }).then((outs) => {
      if (cancelled) return
      const out = (outs[0] || body).trim() || body
      setHrBodyTransMap((m) => ({ ...m, [expandedId]: out }))
    })
    return () => {
      cancelled = true
    }
  }, [hrExpandedId, hrPolicies, lang])

  const statusParam = statusFilter === 'Unread' ? 'unread' : statusFilter === 'Read' ? 'read' : 'all'
  const hrStatusParam = hrStatusFilter === 'Unread' ? 'unread' : hrStatusFilter === 'Read' ? 'read' : 'all'

  const refreshUnreadCount = useCallback(() => {
    if (!auth?.store || !auth?.user) return
    const store = auth.store
    const name = auth.user
    void getMyNotices({
      store,
      name,
      page: 1,
      pageSize: 50,
      status: "unread",
      // 선택 기간 밖 미확인도 포함 — 미확인자 목록과 앱 뱃지가 어긋나지 않게
      listMode: "unread_or_in_range",
      rangeStart: dateFrom,
      rangeEnd: dateTo,
    })
      .then((res) => {
        const localIds = new Set(readLocalConfirmedNoticeIds(store, name))
        const serverUnread = Array.isArray(res.items) ? res.items : []
        // 서버 total이 페이지보다 크면 로컬 보정만 하고, 작으면 목록 기준으로 맞춤
        let total = Math.max(0, Number(res.total) || 0)
        if (total <= serverUnread.length) {
          total = serverUnread.filter((n) => !localIds.has(Number(n.id))).length
        } else {
          const localHit = serverUnread.filter((n) => localIds.has(Number(n.id))).length
          total = Math.max(0, total - localHit)
        }
        setUnreadTotal(total)
      })
      .catch(() => setUnreadTotal(null))
  }, [auth?.store, auth?.user, dateFrom, dateTo])

  const fetchNotices = useCallback(
    (page: number) => {
      if (!auth?.store || !auth?.user) return
      setLoading(true)
      getMyNotices({
        store: auth.store,
        name: auth.user,
        page,
        pageSize: noticePageSize,
        status: statusParam,
        listMode: "unread_or_in_range",
        rangeStart: dateFrom,
        rangeEnd: dateTo,
        lang,
      })
        .then((res) => {
          const localIds = readLocalConfirmedNoticeIds(auth.store, auth.user)
          let items = applyLocalNoticeReads(res.items, localIds)
          if (statusParam === "unread") {
            items = items.filter((n) => !isNoticeReadStatus(n.status))
          }
          setNotices(items)
          // 미확인: 서버 total에서 로컬 확인분을 빼 페이지네이션이 비지 않게
          let total = res.total
          if (statusParam === "unread" && localIds.length > 0) {
            const localOnPage = res.items.filter((n) => localIds.includes(Number(n.id))).length
            total = Math.max(items.length, Math.max(0, res.total - localOnPage))
          }
          setNoticeTotal(total)
          setNoticeTruncated(Boolean(res.truncated))
          setNoticePage(res.page)
        })
        .catch(() => {
          setNotices([])
          setNoticeTotal(0)
          setNoticeTruncated(false)
        })
        .finally(() => setLoading(false))
    },
    [auth?.store, auth?.user, noticePageSize, statusParam, dateFrom, dateTo, lang]
  )

  const fetchHrPolicies = useCallback(
    (page: number) => {
      if (!auth?.store || !auth?.user) return
      setHrLoading(true)
      getMyHrPolicies({
        store: auth.store,
        name: auth.user,
        page,
        pageSize: hrPageSize,
        status: hrStatusParam,
      })
        .then((res) => {
          const localIds = readLocalConfirmedHrPolicyIds(auth.store, auth.user)
          let items = applyLocalHrPolicyReads(res.items, localIds)
          if (hrStatusParam === "unread") {
            items = items.filter((h) => !isNoticeReadStatus(h.status) || h.needsReconfirm)
          }
          setHrPolicies(items)
          let total = res.total
          if (hrStatusParam === "unread" && localIds.length > 0) {
            const localOnPage = res.items.filter((h) => localIds.includes(Number(h.id))).length
            total = Math.max(items.length, Math.max(0, res.total - localOnPage))
          }
          setHrTotal(total)
          setHrTruncated(Boolean(res.truncated))
          setHrPage(res.page)
        })
        .catch(() => {
          setHrPolicies([])
          setHrTotal(0)
          setHrTruncated(false)
        })
        .finally(() => setHrLoading(false))
    },
    [auth?.store, auth?.user, hrPageSize, hrStatusParam]
  )

  useEffect(() => {
    if (!auth?.store || !auth?.user) return
    fetchNotices(noticePage)
  }, [auth?.store, auth?.user, noticePage, fetchNotices])

  useEffect(() => {
    if (!auth?.store || !auth?.user) return
    fetchHrPolicies(hrPage)
  }, [auth?.store, auth?.user, hrPage, fetchHrPolicies])

  useEffect(() => {
    refreshUnreadCount()
  }, [refreshUnreadCount])

  const handleHrPolicyAction = useCallback(
    async (policyId: number, action: '확인' | '다음에') => {
      if (!auth?.store || !auth?.user) return
      if (action === '다음에') {
        setHrExpandedId(null)
        return
      }
      const store = auth.store
      const name = auth.user
      const snapshot = hrPolicies.find((h) => h.id === policyId)
      setHrConfirmingId(policyId)
      addLocalConfirmedHrPolicyId(store, name, policyId)
      setHrPolicies((prev) => {
        if (hrStatusFilter === "Unread") return prev.filter((h) => h.id !== policyId)
        return prev.map((h) =>
          h.id === policyId ? { ...h, status: "확인", needsReconfirm: false } : h
        )
      })
      if (hrStatusFilter === "Unread") {
        setHrTotal((n) => Math.max(0, n - 1))
      }
      setHrExpandedId(null)
      try {
        const res = await confirmHrPolicyRead({ policyId, store, name, action })
        if (!res?.success) {
          removeLocalConfirmedHrPolicyId(store, name, policyId)
          if (snapshot) {
            setHrPolicies((prev) => {
              if (prev.some((h) => h.id === policyId)) {
                return prev.map((h) => (h.id === policyId ? snapshot : h))
              }
              return hrStatusFilter === "Unread" ? [snapshot, ...prev] : prev
            })
            if (hrStatusFilter === "Unread") setHrTotal((n) => n + 1)
          }
          await appAlert(res?.message || t("processFail") || "처리 실패")
        }
      } catch {
        removeLocalConfirmedHrPolicyId(store, name, policyId)
        if (snapshot) {
          setHrPolicies((prev) => {
            if (prev.some((h) => h.id === policyId)) {
              return prev.map((h) => (h.id === policyId ? snapshot : h))
            }
            return hrStatusFilter === "Unread" ? [snapshot, ...prev] : prev
          })
          if (hrStatusFilter === "Unread") setHrTotal((n) => n + 1)
        }
        await appAlert(t("processFail") || "처리 실패")
      } finally {
        setHrConfirmingId(null)
      }
    },
    [auth?.store, auth?.user, hrPolicies, hrStatusFilter, t]
  )

  const handleNoticeAction = useCallback(
    async (noticeId: number, action: '확인' | '다음에') => {
      if (!auth?.store || !auth?.user) return
      if (action === '다음에') {
        setExpandedId(null)
        return
      }
      const store = auth.store
      const name = auth.user
      const snapshot = notices.find((n) => n.id === noticeId)
      setConfirmingId(noticeId)
      addLocalConfirmedNoticeId(store, name, noticeId)
      setNotices((prev) => {
        if (statusFilter === "Unread") return prev.filter((n) => n.id !== noticeId)
        return prev.map((n) => (n.id === noticeId ? { ...n, status: "확인" } : n))
      })
      if (statusFilter === "Unread") {
        setNoticeTotal((n) => Math.max(0, n - 1))
      }
      setUnreadTotal((n) => (n == null ? n : Math.max(0, n - 1)))
      setExpandedId(null)
      const rollbackConfirm = async (msg?: string) => {
        removeLocalConfirmedNoticeId(store, name, noticeId)
        if (snapshot) {
          setNotices((prev) => {
            if (prev.some((n) => n.id === noticeId)) {
              return prev.map((n) => (n.id === noticeId ? snapshot : n))
            }
            return statusFilter === "Unread" ? [snapshot, ...prev] : prev
          })
          if (statusFilter === "Unread") setNoticeTotal((n) => n + 1)
          setUnreadTotal((n) => (n == null ? n : n + 1))
        }
        await appAlert(msg || t("processFail") || "처리 실패")
      }
      try {
        const res = await confirmNoticeRead({ noticeId, store, name, action })
        // 오프라인 큐(queued)는 로컬 확인 유지. 서버가 success여도 verified===false면 롤백.
        if (!res?.success) {
          await rollbackConfirm(res?.message)
        } else if (res.queued) {
          /* keep optimistic — syncPending가 재전송 */
        } else if (res.verified === false) {
          await rollbackConfirm(res.message || t("processFail") || "처리 실패")
        }
      } catch {
        await rollbackConfirm()
      } finally {
        setConfirmingId(null)
        refreshUnreadCount()
      }
    },
    [auth?.store, auth?.user, notices, refreshUnreadCount, statusFilter, t]
  )

  return (
    <div className="flex flex-col gap-4 p-4">
      {/* 앱 설치 안내 - 휴대폰 알림 설정에 CM ERP 별도 표시됨 */}
      <PwaInstallBanner />

      {/* 푸시 알림 설정 */}
      {auth?.store && auth?.user && (
        <PushNotificationSetup store={auth.store} name={auth.user} />
      )}

      {/* 공지사항 */}
      <Card className="shadow-sm">
        <CardHeader className="flex flex-row items-center gap-2 pb-3">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10">
            <Megaphone className="h-3.5 w-3.5 text-primary" />
          </div>
          <CardTitle className="text-base font-semibold">
            {t("noticeBoard")}
            {unreadTotal != null && unreadTotal > 0 ? (
              <span className="ml-1.5 rounded-full bg-destructive/15 px-2 py-0.5 text-xs font-semibold text-destructive">
                {unreadTotal}
              </span>
            ) : null}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-col gap-2">
            {/* 1행: 미확인 필터 + 검색 버튼 */}
            <div className="flex items-center gap-2">
              <Select
                value={statusFilter}
                onValueChange={(v) => {
                  setNoticePage(1)
                  setStatusFilter(v as 'All' | 'Unread' | 'Read')
                }}
              >
                <SelectTrigger className="h-9 min-w-[100px] flex-1 text-xs sm:flex-initial sm:w-28">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="All">{t('noticeFilterAll')}</SelectItem>
                  <SelectItem value="Unread">{t('noticeFilterUnread')}</SelectItem>
                  <SelectItem value="Read">{t('noticeFilterRead')}</SelectItem>
                </SelectContent>
              </Select>
              <Button
                size="icon"
                className="h-9 w-9 shrink-0"
                type="button"
                onClick={() => {
                  setNoticePage(1)
                  fetchNotices(1)
                  refreshUnreadCount()
                }}
                title={t('search')}
              >
                <Search className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="icon"
                variant="outline"
                className="h-9 w-9 shrink-0"
                type="button"
                onClick={() => {
                  setNoticePage(1)
                  fetchNotices(1)
                  refreshUnreadCount()
                }}
                title={t("homeNoticesRefresh")}
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            </div>
            {/* 2행: 날짜 검색창 */}
            <div className="flex items-center gap-2">
              <Input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setNoticePage(1)
                  setDateFrom(e.target.value)
                }}
                className="h-9 flex-1 min-w-0 text-xs"
                aria-label={t('dateFrom')}
              />
              <span className="text-xs text-muted-foreground shrink-0">~</span>
              <Input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setNoticePage(1)
                  setDateTo(e.target.value)
                }}
                className="h-9 flex-1 min-w-0 text-xs"
                aria-label={t('dateTo')}
              />
            </div>
          </div>

          {loading ? (
            <div className="py-6 text-center text-sm text-muted-foreground">{t('loadingNotices')}</div>
          ) : notices.length === 0 ? (
            <div className="py-6 text-center text-sm text-muted-foreground">{t('noNotices')}</div>
          ) : (
            <div className="flex flex-col gap-2">
              {noticeTruncated && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  {t("adminNoticeTruncatedLimitHint").replace("{max}", String(NOTICE_SERVER_FETCH_CAP))}
                </p>
              )}
              {notices.map((n) => {
                const isExpanded = expandedId === n.id
                return (
                  <div
                    key={n.id}
                    className="rounded-lg border border-border/60 overflow-hidden transition-colors hover:bg-muted/50"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : n.id)}
                      className="flex w-full items-start gap-3 p-3 text-left active:bg-muted/30"
                    >
                      <div
                        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                          n.status === "New" || !isNoticeReadStatus(n.status) ? "bg-destructive/10" : "bg-primary/10"
                        }`}
                      >
                        <Bell className={`h-3 w-3 ${n.status === "New" || !isNoticeReadStatus(n.status) ? "text-destructive" : "text-primary"}`} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {n.isUrgent && (
                            <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] font-bold text-destructive">
                              {t("noticeUrgentBadge")}
                            </span>
                          )}
                          <div className="text-sm font-medium text-foreground">
                            <TranslatedWithOriginal original={n.title} translated={getTrans(n.title)} />
                          </div>
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">{n.date}</p>
                      </div>
                      <span className="text-xs text-muted-foreground shrink-0">{isExpanded ? "▲" : "▼"}</span>
                    </button>
                    {isExpanded && (
                      <div className="border-t border-border/60 bg-muted/20 px-3 py-3">
                        <div className="text-xs text-foreground leading-relaxed">
                          {n.content ? (
                            <TranslatedWithOriginal
                              original={n.content}
                              translated={getTrans(n.content)}
                              preserveWhitespace
                            />
                          ) : (
                            t("noticeEmptyContent")
                          )}
                        </div>
                        {Array.isArray(n.attachments) && n.attachments.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            {n.attachments.map((att: { name?: string; mime?: string; url?: string }, idx: number) => {
                              const url = att?.url || ""
                              const mime = String(att?.mime || "").toLowerCase()
                              const isImg = mime.startsWith("image/") || (url.startsWith("data:image/"))
                              if (!url) return null
                              return isImg ? (
                                <a
                                  key={idx}
                                  href={url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="block rounded-md overflow-hidden border border-border bg-background max-w-[200px]"
                                >
                                  <img
                                    src={url}
                                    alt={att?.name || t("noticeAttachment")}
                                    className="max-h-40 w-auto object-contain"
                                    onError={(e) => { e.currentTarget.style.display = "none" }}
                                  />
                                </a>
                              ) : (
                                <a
                                  key={idx}
                                  href={url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-2 text-xs font-medium hover:bg-muted"
                                >
                                  <FileText className="h-3.5 w-3.5" />
                                  {att?.name || t("noticeAttachmentFile")}
                                </a>
                              )
                            })}
                          </div>
                        )}
                        {!isNoticeReadStatus(n.status) &&
                          !isPurchaseOrderDecisionNotice(n.title, n.content) && (
                          <div className="mt-4 flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              className="h-9 px-4 text-xs font-medium"
                              onClick={() => handleNoticeAction(n.id, '확인')}
                              disabled={confirmingId === n.id}
                            >
                              {confirmingId === n.id ? t('loading') : t('noticeConfirmBtn')}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-9 px-4 text-xs font-medium"
                              onClick={() => handleNoticeAction(n.id, '다음에')}
                              disabled={confirmingId !== null}
                            >
                              {t('noticeLaterBtn')}
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
              <ListPaginationBar
                page={noticePage}
                pageSize={noticePageSize}
                total={noticeTotal}
                onPageChange={setNoticePage}
                disabled={loading}
              />
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="shadow-sm">
        <CardHeader className="flex flex-row items-center gap-2 pb-3">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10">
            <BookOpen className="h-3.5 w-3.5 text-primary" />
          </div>
          <CardTitle className="text-base font-semibold">
            {t("homeSectionHrPolicies")}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Select
              value={hrStatusFilter}
              onValueChange={(v) => {
                setHrPage(1)
                setHrStatusFilter(v as 'All' | 'Unread' | 'Read')
              }}
            >
              <SelectTrigger className="h-9 min-w-[100px] flex-1 text-xs sm:flex-initial sm:w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="All">{t("noticeFilterAll")}</SelectItem>
                <SelectItem value="Unread">{t("noticeFilterUnread")}</SelectItem>
                <SelectItem value="Read">{t("noticeFilterRead")}</SelectItem>
              </SelectContent>
            </Select>
            <Button
              size="icon"
              className="h-9 w-9 shrink-0"
              type="button"
              onClick={() => {
                setHrPage(1)
                fetchHrPolicies(1)
              }}
              title={t("search")}
            >
              <Search className="h-3.5 w-3.5" />
            </Button>
          </div>

          {hrLoading ? (
            <div className="py-6 text-center text-sm text-muted-foreground">{t("loading")}</div>
          ) : hrPolicies.length === 0 ? (
            <div className="py-6 text-center text-sm text-muted-foreground">
              {t("noNotices")}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {hrTruncated && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  {t("adminNoticeTruncatedLimitHint").replace("{max}", "200")}
                </p>
              )}
              {hrPolicies.map((h) => {
                const isExpanded = hrExpandedId === h.id
                const isUnread = !isNoticeReadStatus(h.status) || h.needsReconfirm
                const hrParts = parseHrPolicyContent(String(h.content || ""))
                const bodyTranslated = hrBodyTransMap[h.id]
                return (
                  <div
                    key={h.id}
                    className="rounded-lg border border-border/60 overflow-hidden transition-colors hover:bg-muted/50"
                  >
                    <button
                      type="button"
                      onClick={() => setHrExpandedId(isExpanded ? null : h.id)}
                      className="flex w-full items-start gap-3 p-3 text-left active:bg-muted/30"
                    >
                      <div
                        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                          isUnread ? "bg-destructive/10" : "bg-primary/10"
                        }`}
                      >
                        <BookOpen className={`h-3 w-3 ${isUnread ? "text-destructive" : "text-primary"}`} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-foreground">
                          <TranslatedWithOriginal original={h.title} translated={getHrTitleTrans(h.title)} />
                          {h.effectiveAt ? (
                            <span className="ml-1 text-xs text-muted-foreground">· {h.effectiveAt}</span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {h.date}
                          {h.needsReconfirm ? ` · ${t("hrPolicyNeedsReconfirm")}` : ""}
                        </p>
                      </div>
                      <span className="text-xs text-muted-foreground shrink-0">
                        {isExpanded ? "▲" : "▼"}
                      </span>
                    </button>
                    {isExpanded && (
                      <div className="border-t border-border/60 bg-muted/20 px-3 py-3">
                        {hrParts.docRef ? (
                          <p className="mb-1 text-[11px] text-muted-foreground font-mono">
                            {t("hrPolicyDocRef")}: {hrParts.docRef}
                          </p>
                        ) : null}
                        {hrParts.recipientTo ? (
                          <p className="mb-2 text-[11px] text-muted-foreground">
                            {t("hrPolicyDocRecipientLine")}: {hrParts.recipientTo}
                          </p>
                        ) : null}
                        <div className="text-xs text-foreground leading-relaxed">
                          {hrParts.body.trim()
                            ? bodyTranslated != null
                              ? (
                                <TranslatedWithOriginal
                                  original={hrParts.body}
                                  translated={bodyTranslated || hrParts.body}
                                  preserveWhitespace
                                />
                              )
                              : t("loading")
                            : "—"}
                        </div>
                        {Array.isArray(h.attachments) && h.attachments.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            {(h.attachments as { name?: string; mime?: string; url?: string }[]).map(
                              (att, idx) => {
                                const url = att?.url || ""
                                if (!url) return null
                                return (
                                  <a
                                    key={idx}
                                    href={url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-2 text-xs font-medium hover:bg-muted"
                                  >
                                    <FileText className="h-3.5 w-3.5" />
                                    {att?.name || t("noticeAttachmentFile")}
                                  </a>
                                )
                              }
                            )}
                          </div>
                        )}
                        {isUnread && (
                          <div className="mt-4 flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              className="h-9 px-4 text-xs font-medium"
                              type="button"
                              onClick={() => void handleHrPolicyAction(h.id, "확인")}
                              disabled={hrConfirmingId === h.id}
                            >
                              {hrConfirmingId === h.id ? t("loading") : t("noticeConfirmBtn")}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-9 px-4 text-xs font-medium"
                              type="button"
                              onClick={() => void handleHrPolicyAction(h.id, "다음에")}
                              disabled={hrConfirmingId !== null}
                            >
                              {t("noticeLaterBtn")}
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
              <ListPaginationBar
                page={hrPage}
                pageSize={hrPageSize}
                total={hrTotal}
                onPageChange={setHrPage}
                disabled={hrLoading}
              />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
