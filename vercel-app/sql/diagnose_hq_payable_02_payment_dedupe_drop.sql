-- =============================================================================
-- 본사 미지급 — 통장 1건에 Payment 여러 행일 때 조회 dedupe로 빠지는 금액 (조회 전용)
-- 목적: 화면이 통장 id당 지급 1행만 남겨 잔액이 부풀려지는지 확인
-- Supabase SQL Editor에 이 블록만 붙여넣기 → Run
-- =============================================================================

WITH r AS (
  SELECT
    pt.*,
    row_number() OVER (
      PARTITION BY pt.bank_transaction_id
      ORDER BY (COALESCE(pt.expense_accrual_id, 0) > 0) DESC, pt.id DESC
    ) AS rn
  FROM public.payable_transactions pt
  WHERE pt.ref_type = 'Payment'
    AND pt.bank_transaction_id IS NOT NULL
    AND left(trim(pt.trans_date::text), 10)::date >= DATE '2026-01-01'
    AND left(trim(pt.trans_date::text), 10)::date <= DATE '2026-12-08'
)
SELECT
  COALESCE(nullif(trim(vendor_code), ''), '(코드없음)') AS vendor_code,
  COUNT(*) AS dropped_rows,
  COUNT(DISTINCT bank_transaction_id) AS bank_tx_count,
  ROUND(SUM(amount)::numeric, 2) AS dropped_amount_sum
FROM r
WHERE rn > 1
GROUP BY 1
ORDER BY dropped_amount_sum ASC
LIMIT 50;
