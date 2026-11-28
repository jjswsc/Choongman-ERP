-- 05 다음 확인. 변경 없음.
-- je_still_there 가 0 이고 paid_ap_credit_oct 가 0 이면 반영된 것.
SELECT
  (
    SELECT count(*)
    FROM public.journal_entries
    WHERE id IN (122432, 121398)
  ) AS je_still_there,
  (
    SELECT count(*)
    FROM public.journal_entries v
    WHERE v.book = 'tax'
      AND v.source_type = 'expense_accrual'
      AND v.accounting_date >= '2026-10-01'
      AND v.accounting_date < '2026-11-01'
      AND v.entry_no ~* '^(EXP|JE-)'
      AND EXISTS (
        SELECT 1
        FROM public.journal_entries k
        WHERE k.book = 'tax'
          AND k.source_type = 'expense_accrual'
          AND k.source_id = v.source_id
          AND k.id <> v.id
          AND k.entry_no ~* '^(PP|PV)'
      )
  ) AS still_duplicate_exp,
  (
    SELECT count(*)
    FROM public.journal_entries je
    JOIN public.journal_lines jl
      ON jl.journal_entry_id = je.id
     AND lower(jl.side) = 'credit'
     AND jl.account_code = '2110'
    JOIN LATERAL (
      SELECT
        round(sum(abs(pt.amount))::numeric, 2) AS paid_amount,
        count(DISTINCT bt.account_id) AS account_count,
        min(bt.account_id) AS account_id
      FROM public.payable_transactions pt
      JOIN public.bank_transactions bt ON bt.id = pt.bank_transaction_id
      WHERE pt.expense_accrual_id = je.source_id
        AND pt.ref_type = 'Payment'
        AND pt.amount < 0
        AND coalesce(pt.bank_transaction_id, 0) > 0
        AND coalesce(bt.note, '') NOT ILIKE '%source:expense_internal%'
        AND bt.account_id IS NOT NULL
    ) pay ON pay.account_count = 1
           AND abs(jl.amount - pay.paid_amount) <= 0.02
    JOIN public.bank_accounts ba ON ba.id = pay.account_id
    WHERE je.book = 'tax'
      AND je.source_type = 'expense_accrual'
      AND je.accounting_date >= '2026-10-01'
      AND je.accounting_date < '2026-11-01'
      AND NOT EXISTS (
        SELECT 1
        FROM public.tax_accounting_periods p
        WHERE p.tax_entity_code = je.tax_entity_code
          AND p.year_month = to_char(je.accounting_date, 'YYYY-MM')
          AND p.is_closed IS TRUE
      )
  ) AS paid_ap_credit_oct;
