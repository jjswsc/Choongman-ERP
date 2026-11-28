-- Fang 스크린샷: เงินเยียวยา น้ำท่วม — EXP vs PP 나란히 (미리보기)
-- 같은 취지·중복 후보만 확인. 변경 없음.
SELECT
  je.id AS journal_id,
  je.entry_no,
  je.accounting_date,
  je.tax_entity_code,
  je.memo,
  ea.id AS expense_accrual_id,
  ea.document_no,
  ea.amount,
  ea.payee_name,
  ea.store_name,
  ea.status
FROM public.journal_entries je
LEFT JOIN public.expense_accruals ea
  ON je.source_type = 'expense_accrual'
 AND ea.id = je.source_id
WHERE je.book = 'tax'
  AND je.accounting_date >= '2026-10-01'
  AND je.accounting_date < '2026-11-01'
  AND (
    je.entry_no IN (
      'EXP2026090464', 'EXP2026090463', 'EXP2026090462',
      'PP2026100009', 'PP2026100010', 'PP2026100011'
    )
    OR coalesce(je.memo, '') ILIKE '%เยียวยา%น้ำท่วม%'
    OR coalesce(ea.document_no, '') IN (
      'EXP2026090464', 'EXP2026090463', 'EXP2026090462',
      'PP2026100009', 'PP2026100010', 'PP2026100011'
    )
  )
ORDER BY je.entry_no, je.id;
