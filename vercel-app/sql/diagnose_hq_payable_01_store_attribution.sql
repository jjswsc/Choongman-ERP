-- =============================================================================
-- 본사(CM Office) 미지급 — 매장 귀속별 매입/지급 합계 (조회 전용)
-- 목적: CM Office 필터에서 빠지는 지급(귀속 NULL·타매장) 규모 확인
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
  WHERE (
    CASE
      WHEN ref_type = 'Expense' THEN COALESCE(expense_accrual_id, 0) > 0 AND COALESCE(ea_is_purchase, false)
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
  CASE
    WHEN attributed_store IS NULL OR trim(attributed_store) = '' THEN '(귀속없음 → CM Office 필터 제외)'
    WHEN lower(trim(attributed_store)) ~ '(^|\\s)(cm office|office|hq|본사|오피스|본점)|입고등록'
      THEN 'CM Office'
    ELSE attributed_store
  END AS store_bucket,
  CASE
    WHEN ref_type IN ('Inbound', 'Opening', 'Expense') THEN '매입(+)'
    WHEN ref_type IN ('Payment', 'Withholding') OR amount < 0 THEN '지급(-)'
    ELSE ref_type
  END AS side,
  COUNT(*) AS cnt,
  ROUND(SUM(amount)::numeric, 2) AS amount_sum
FROM valid
GROUP BY 1, 2
ORDER BY 1, 2;
