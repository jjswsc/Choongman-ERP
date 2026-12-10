-- =============================================================================
-- 손익 매입 대조 3/5 — 시재(petty) 지출 중 계정과목 없음 → 손익 「비용」으로 분류된 금액 (조회 전용)
-- POS 시재 입력은 계정 없이 저장 → 식재료를 사도 매입이 아니라 비용으로 잡힘(원가율 왜곡)
-- Supabase SQL Editor에 이 블록만 붙여넣기 → Run
-- =============================================================================

WITH params AS (
  SELECT DATE '2026-10-01' AS d0, DATE '2026-11-30' AS d1
)
SELECT
  trim(pc.store) AS store,
  to_char(left(trim(pc.trans_date::text), 10)::date, 'YYYY-MM') AS ym,
  COUNT(*) AS cnt,
  round(sum(abs(pc.amount::numeric)), 2) AS amount_no_account,
  (array_agg(DISTINCT left(coalesce(nullif(trim(pc.memo), ''), '(메모없음)'), 40)))[1:10] AS sample_memos
FROM public.petty_cash_transactions pc
CROSS JOIN params p
WHERE pc.trans_type = 'expense'
  AND pc.account_subject_id IS NULL
  AND left(trim(pc.trans_date::text), 10)::date BETWEEN p.d0 AND p.d1
GROUP BY 1, 2
ORDER BY amount_no_account DESC;
