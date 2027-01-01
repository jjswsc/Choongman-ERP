export type AnalyticsView =
  | "period"
  | "delivery"
  | "channel"
  | "menu"
  | "promo-bundle"
  | "payment-discount"
  | "discount-all"
  | "payment"
  | "store"
  | "store-category"
  | "store-month-channel"
  | "store-period"
  | "yoy-compare"
  | "mom-compare"
  | "mom-store-compare"
  | "yoy-store-compare"
  | "mom-store-channel"
  | "mom-store-decomp"
  | "forecast"
  | "overview"
  | "channel-reconcile"
  | "app-reconcile"
  | null

export type PeriodGroupValue = "year" | "month" | "week" | "day" | "hour" | "dow"

/** 집계 기간 UI·상단 추이 차트를 공유하는 리포트 주제 (실시간 운영 제외) */
/**
 * 집계 단위(연·월·주·일·시간·요일)가 표·차트를 바꾸는 주제.
 * 매장별 채널·배달앱(store-category)은 선택 기간 합계라 여기 넣지 않는다.
 * 월별 비교는 매장별 기간 추이(store-period)이다.
 */
export const PERIOD_GROUP_TOPIC_VIEWS: Exclude<AnalyticsView, null>[] = [
  "period",
  "store-period",
  "channel",
  "menu",
  "delivery",
  "payment",
]

export type SalesTopicConfig = {
  id: string
  labelKey: string
  hintKey?: string
  view: AnalyticsView
}

export type SalesSubMenuConfig = {
  id: string
  labelKey: string
  fallbackLabel: string
  topics: SalesTopicConfig[]
}

export const SALES_IA: SalesSubMenuConfig[] = [
  {
    id: "sales-analysis",
    labelKey: "salesManagementSubmenuQuickSales",
    fallbackLabel: "실적 분석",
    topics: [
      {
        id: "analysis-period",
        labelKey: "salesTopicExplorePeriod",
        hintKey: "salesTopicExplorePeriodHint",
        view: "period",
      },
      {
        id: "analysis-channel",
        labelKey: "salesTopicExploreChannel",
        hintKey: "salesTopicExploreChannelHint",
        view: "channel",
      },
      {
        id: "analysis-payment",
        labelKey: "salesTopicExplorePayment",
        hintKey: "salesTopicExplorePaymentHint",
        view: "payment",
      },
      {
        id: "analysis-menu",
        labelKey: "salesTopicExploreMenu",
        hintKey: "salesTopicExploreMenuHint",
        view: "menu",
      },
      {
        id: "analysis-delivery",
        labelKey: "salesTopicExploreDelivery",
        hintKey: "salesTopicExploreDeliveryHint",
        view: "delivery",
      },
    ],
  },
  {
    id: "sales-compare",
    labelKey: "salesManagementSubmenuAggregateInfo",
    fallbackLabel: "매장 비교",
    topics: [
      {
        id: "compare-store-summary",
        labelKey: "salesTopicPivotStoreSummary",
        hintKey: "salesTopicPivotStoreSummaryHint",
        view: "store",
      },
      {
        id: "compare-store-by-period",
        labelKey: "salesTopicPivotStoreByPeriod",
        hintKey: "salesTopicPivotStoreByPeriodHint",
        view: "store-period",
      },
      {
        id: "compare-store-category",
        labelKey: "salesTopicPivotStoreCategory",
        hintKey: "salesTopicPivotStoreCategoryHint",
        view: "store-category",
      },
      {
        id: "compare-store-month-channel",
        labelKey: "salesTopicPivotStoreMonthChannel",
        hintKey: "salesTopicPivotStoreMonthChannelHint",
        view: "store-month-channel",
      },
    ],
  },
  {
    id: "sales-discount",
    labelKey: "salesManagementTabDiscount",
    fallbackLabel: "할인현황",
    topics: [
      {
        id: "report-promo-bundle",
        labelKey: "salesTopicPromoBundleReport",
        hintKey: "salesTopicPromoBundleReportHint",
        view: "promo-bundle",
      },
      {
        id: "report-payment-discount",
        labelKey: "salesTopicPaymentDiscountReport",
        hintKey: "salesTopicPaymentDiscountReportHint",
        view: "payment-discount",
      },
      {
        id: "report-discount-all",
        labelKey: "salesTopicCombinedDiscountReport",
        hintKey: "salesTopicCombinedDiscountReportHint",
        view: "discount-all",
      },
    ],
  },
  {
    id: "sales-forecast-report",
    labelKey: "salesManagementTabForecast",
    fallbackLabel: "비교·예측",
    topics: [
      {
        id: "report-month-year",
        labelKey: "salesTopicCompareMonthYear",
        hintKey: "salesTopicCompareMonthYearHint",
        view: "yoy-compare",
      },
      {
        id: "report-month-mom",
        labelKey: "salesTopicCompareMonthMom",
        hintKey: "salesTopicCompareMonthMomHint",
        view: "mom-compare",
      },
      {
        id: "report-store-mom",
        labelKey: "salesTopicCompareStoreMom",
        hintKey: "salesTopicCompareStoreMomHint",
        view: "mom-store-compare",
      },
      {
        id: "report-store-yoy",
        labelKey: "salesTopicCompareStoreYoy",
        hintKey: "salesTopicCompareStoreYoyHint",
        view: "yoy-store-compare",
      },
      {
        id: "report-store-channel-mom",
        labelKey: "salesTopicCompareStoreChannelMom",
        hintKey: "salesTopicCompareStoreChannelMomHint",
        view: "mom-store-channel",
      },
      {
        id: "report-store-mom-decomp",
        labelKey: "salesTopicCompareStoreMomDecomp",
        hintKey: "salesTopicCompareStoreMomDecompHint",
        view: "mom-store-decomp",
      },
      {
        id: "report-forecast-monthly",
        labelKey: "salesTopicForecastMonthly",
        hintKey: "salesTopicForecastMonthlyHint",
        view: "forecast",
      },
      {
        id: "report-overview",
        labelKey: "salesTopicOverviewReport",
        hintKey: "salesTopicOverviewReportHint",
        view: "overview",
      },
    ],
  },
  {
    id: "sales-channel-reconcile",
    labelKey: "salesManagementSubmenuChannelReconcile",
    fallbackLabel: "채널 확인",
    topics: [
      {
        id: "channel-reconcile",
        labelKey: "salesTopicChannelReconcile",
        hintKey: "salesTopicChannelReconcileHint",
        view: "channel-reconcile",
      },
    ],
  },
]
