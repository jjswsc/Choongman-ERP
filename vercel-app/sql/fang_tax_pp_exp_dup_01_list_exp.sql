-- Fang 요청: บัญชีภาษี สมุดรายวันจ่าย 에 남은 구형 EXP 전표 목록 (미리보기)
-- 기간·법인 확인 후 삭제 대상 id 선정용. 변경 없음.
SELECT
  je.id AS journal_id,
  je.entry_no,
  je.accounting_date,
  je.tax_entity_code,
  je.voucher_kind,
  je.source_type,
  je.source_id,
  je.memo,
  ea.document_no AS expense_document_no,
  ea.status AS expense_status,
  ea.amount AS expense_amount,
  ea.payee_name,
  ea.store_name
FROM public.journal_entries je
LEFT JOIN public.expense_accruals ea
  ON je.source_type = 'expense_accrual'
 AND ea.id = je.source_id
WHERE je.book = 'tax'
  AND je.accounting_date >= '2026-10-01'
  AND je.accounting_date < '2026-11-01'
  AND je.entry_no ILIKE 'EXP%'
ORDER BY je.accounting_date, je.entry_no, je.id;
