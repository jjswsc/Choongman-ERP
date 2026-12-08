-- =============================================================================
-- 미수금 기초이월(Opening) 요약 — 누가 수동 넣었는지 추적 (조회 전용)
-- 목적: ERP 이전에 있을 수 없는 미수금이 Opening/수동 수령인지 확인
-- created_by 컬럼은 없음 → created_at·memo·금액으로 판별
-- Supabase SQL Editor에 이 블록만 붙여넣기 → Run
-- =============================================================================

SELECT
  COALESCE(nullif(trim(rt.store_name), ''), '(매장없음)') AS store_name,
  COUNT(*) AS cnt,
  ROUND(SUM(rt.amount)::numeric, 2) AS amount_sum,
  MIN(left(trim(rt.trans_date::text), 10)) AS earliest_trans_date,
  MAX(left(trim(rt.trans_date::text), 10)) AS latest_trans_date,
  MIN(rt.created_at AT TIME ZONE 'Asia/Bangkok') AS first_created_bkk,
  MAX(rt.created_at AT TIME ZONE 'Asia/Bangkok') AS last_created_bkk
FROM public.receivable_transactions rt
WHERE rt.ref_type = 'Opening'
GROUP BY 1
ORDER BY amount_sum DESC NULLS LAST;
