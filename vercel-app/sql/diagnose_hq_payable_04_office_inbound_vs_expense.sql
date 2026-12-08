-- =============================================================================
-- CM Office 귀속 매입만 — Inbound vs Expense(매입대금 청구) 분해 (조회 전용)
-- 목적: 본사 35.7M 매입 중 입고와 지급예정이 얼마나 겹치는지 확인
-- Supabase SQL Editor에 이 블록만 붙여넣기 → Run
-- =============================================================================

WITH params AS (
  SELECT DATE '2026-01-01' AS start_date, DATE '2026-12-08' AS end_date
),
raw AS (
  SELECT pt.*
  FROM public.payable_transactions pt
  CROSS JOIN params p
  WHERE left(trim(pt.trans_date::text), 10)::date >= p.start_date
    AND left(trim(pt.trans_date::text), 10)::date <= p.end_date
    AND pt.ref_type IN ('Inbound', 'Expense', 'Opening')
),
led AS (
  SELECT
    pt.*,
    CASE
      WHEN pt.ref_type = 'Inbound' THEN nullif(trim(ib.location), '')
      WHEN COALESCE(pt.expense_accrual_id, 0) > 0 THEN nullif(trim(ea.store_name), '')
      ELSE NULL
    END AS attributed_store,
    (ea.payee_code ~* '::wm::purchase_(payment|advance)') AS ea_is_purchase
  FROM raw pt
  LEFT JOIN public.inbound_batches ib
    ON pt.ref_type = 'Inbound' AND ib.id = pt.ref_id
  LEFT JOIN public.expense_accruals ea ON ea.id = pt.expense_accrual_id
),
office AS (
  SELECT *
  FROM led
  WHERE attributed_store IS NOT NULL
    AND lower(trim(attributed_store)) ~ '(^|\\s)(cm office|office|hq|본사|오피스|본점)|입고등록'
    AND (
      ref_type IN ('Inbound', 'Opening')
      OR (ref_type = 'Expense' AND COALESCE(ea_is_purchase, false))
    )
)
SELECT
  ref_type,
  COUNT(*) AS cnt,
  ROUND(SUM(amount)::numeric, 2) AS amount_sum,
  COUNT(DISTINCT vendor_code) AS vendor_cnt
FROM office
GROUP BY 1
ORDER BY 1;
