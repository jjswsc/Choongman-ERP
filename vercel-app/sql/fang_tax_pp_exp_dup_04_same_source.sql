-- 미리보기: 같은 지출(expense_accrual)에 세무 전표가 2장 이상.
-- PP/PV 가 있으면 EXP·JE- 쪽은 05 apply 에서 삭제한다. 변경 없음.
SELECT
  je.source_id AS expense_accrual_id,
  je.id AS journal_id,
  je.entry_no,
  je.accounting_date,
  je.tax_entity_code,
  je.memo,
  CASE
    WHEN je.entry_no ~* '^(PP|PV)' THEN 'keep'
    WHEN je.entry_no ~* '^(EXP|JE-)' THEN 'delete_if_pp_exists'
    ELSE 'review'
  END AS apply_action
FROM public.journal_entries je
WHERE je.book = 'tax'
  AND je.source_type = 'expense_accrual'
  AND je.source_id IS NOT NULL
  AND je.accounting_date >= '2026-10-01'
  AND je.accounting_date < '2026-11-01'
  AND je.source_id IN (
    SELECT source_id
    FROM public.journal_entries
    WHERE book = 'tax'
      AND source_type = 'expense_accrual'
      AND source_id IS NOT NULL
      AND accounting_date >= '2026-10-01'
      AND accounting_date < '2026-11-01'
    GROUP BY source_id
    HAVING count(*) > 1
  )
ORDER BY je.source_id, je.entry_no, je.id;
