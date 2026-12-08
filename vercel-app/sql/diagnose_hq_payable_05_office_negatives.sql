-- =============================================================================
-- CM Office 미지급 — 수정 후 규칙(입고만 청구)으로 거래처별 잔액 (조회 전용)
-- 목적: 마이너스 잔액·수상한 거래처가 지급만 남아서인지 확인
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
),
led AS (
  SELECT
    pt.*,
    CASE
      WHEN pt.ref_type = 'Inbound' THEN nullif(trim(ib.location), '')
      WHEN pt.ref_type = 'Payment'
        OR (COALESCE(pt.expense_accrual_id, 0) = 0 AND pt.bank_transaction_id IS NOT NULL AND pt.amount < 0)
        THEN COALESCE(
          nullif(trim(bt.store), ''),
          nullif(trim(ba.store), ''),
          nullif(trim(ea.store_name), ''),
          nullif(trim(pc.store), '')
        )
      WHEN COALESCE(pt.expense_accrual_id, 0) > 0 THEN nullif(trim(ea.store_name), '')
      WHEN pt.petty_cash_transaction_id IS NOT NULL THEN nullif(trim(pc.store), '')
      WHEN pt.bank_transaction_id IS NOT NULL
        THEN COALESCE(nullif(trim(bt.store), ''), nullif(trim(ba.store), ''))
      ELSE NULL
    END AS attributed_store,
    lower(coalesce(bt.category, '')) AS bank_cat,
    (ea.payee_code ~* '::wm::purchase_(payment|advance)') AS ea_is_purchase
  FROM raw pt
  LEFT JOIN public.inbound_batches ib
    ON pt.ref_type = 'Inbound' AND ib.id = pt.ref_id
  LEFT JOIN public.bank_transactions bt ON bt.id = pt.bank_transaction_id
  LEFT JOIN public.bank_accounts ba ON ba.id = bt.account_id
  LEFT JOIN public.expense_accruals ea ON ea.id = pt.expense_accrual_id
  LEFT JOIN public.petty_cash_transactions pc ON pc.id = pt.petty_cash_transaction_id
),
valid AS (
  SELECT *
  FROM led
  WHERE attributed_store IS NOT NULL
    AND lower(trim(attributed_store)) ~ '(^|\\s)(cm office|office|hq|본사|오피스|본점)|입고등록'
    AND (
      CASE
        WHEN ref_type = 'Expense' THEN false -- 본사 Expense 청구 제외 (앱과 동일)
        WHEN ref_type IN ('InteriorExpense', 'PO') THEN false
        WHEN ref_type = 'Payment' THEN COALESCE(expense_accrual_id, 0) = 0 OR COALESCE(ea_is_purchase, false)
        WHEN COALESCE(expense_accrual_id, 0) > 0 THEN false
        WHEN ref_type IN ('Opening', 'Inbound') THEN true
        ELSE (COALESCE(bank_transaction_id, 0) > 0 AND amount < 0)
      END
    )
    AND NOT (
      COALESCE(bank_transaction_id, 0) > 0
      AND bank_cat = 'expense'
      AND NOT (COALESCE(expense_accrual_id, 0) > 0 AND COALESCE(ea_is_purchase, false))
    )
)
SELECT
  vendor_code,
  ROUND(SUM(amount) FILTER (WHERE ref_type = 'Inbound')::numeric, 2) AS inbound_amt,
  ROUND(SUM(amount) FILTER (WHERE ref_type IN ('Payment', 'Withholding') OR amount < 0)::numeric, 2) AS paid_amt,
  ROUND(SUM(amount)::numeric, 2) AS balance,
  COUNT(*) FILTER (WHERE ref_type = 'Inbound') AS inbound_cnt,
  COUNT(*) FILTER (WHERE ref_type IN ('Payment', 'Withholding') OR amount < 0) AS paid_cnt
FROM valid
GROUP BY 1
HAVING ABS(SUM(amount)) > 0.01
ORDER BY SUM(amount) ASC
LIMIT 40;
