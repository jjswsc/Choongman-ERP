-- =============================================================================
-- 본사 미지급 — 입고(Inbound) vs 매입 지출발생(Expense) 월별 비교 (조회 전용)
-- 목적: 같은 매입을 입고+지급예정으로 이중 계상했는지 확인
-- vendor_code를 NULL로 두면 전체, '1006'이면 Klever만
-- Supabase SQL Editor에 이 블록만 붙여넣기 → Run
-- =============================================================================

WITH params AS (
  SELECT
    NULL::text AS vendor_code, -- ← 예: '1006'
    DATE '2026-01-01' AS start_date,
    DATE '2026-12-08' AS end_date
)
SELECT
  left(trim(pt.trans_date::text), 7) AS ym,
  ROUND(SUM(pt.amount) FILTER (WHERE pt.ref_type = 'Inbound')::numeric, 2) AS inbound_amt,
  ROUND(
    SUM(pt.amount) FILTER (
      WHERE pt.ref_type = 'Expense'
        AND ea.payee_code ~* '::wm::purchase_(payment|advance)'
    )::numeric,
    2
  ) AS expense_purchase_claim,
  ROUND(
    SUM(pt.amount) FILTER (WHERE pt.ref_type IN ('Payment', 'Withholding'))::numeric,
    2
  ) AS paid_amt
FROM public.payable_transactions pt
CROSS JOIN params p
LEFT JOIN public.expense_accruals ea ON ea.id = pt.expense_accrual_id
WHERE left(trim(pt.trans_date::text), 10)::date >= p.start_date
  AND left(trim(pt.trans_date::text), 10)::date <= p.end_date
  AND (p.vendor_code IS NULL OR lower(trim(pt.vendor_code)) = lower(p.vendor_code))
GROUP BY 1
ORDER BY 1;
