-- =============================================================================
-- 미수금 — ERP 이전(2026-01-01 미만) 거래일 행 유형별 합계 (조회 전용)
-- 목적: 작년/이전 날짜로 남은 미수가 Opening인지 Order/강제출고 동기화인지 구분
-- Supabase SQL Editor에 이 블록만 붙여넣기 → Run
-- =============================================================================

SELECT
  rt.ref_type,
  COUNT(*) AS cnt,
  ROUND(SUM(rt.amount)::numeric, 2) AS amount_sum,
  COUNT(*) FILTER (
    WHERE rt.bank_transaction_id IS NULL
      AND (rt.ref_id IS NULL OR rt.ref_id = 0)
  ) AS manual_like_cnt,
  MIN(left(trim(rt.trans_date::text), 10)) AS earliest_trans_date,
  MAX(left(trim(rt.trans_date::text), 10)) AS latest_trans_date
FROM public.receivable_transactions rt
WHERE left(trim(rt.trans_date::text), 10) < '2026-01-01'
GROUP BY 1
ORDER BY amount_sum DESC NULLS LAST;
