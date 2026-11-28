-- Fang 요청: เครดิต เจ้าหนี้การค้า(2110) 인데 통장 지급이 이미 연결된 세무 전표 (미리보기)
-- 이 행들만 เครดิต → เงินฝากธนาคาร(1010·실계좌명) 후보. 미지급(통장 미연결)은 제외.
-- 변경 없음.
SELECT
  je.id AS journal_id,
  je.entry_no,
  je.accounting_date,
  je.tax_entity_code,
  je.source_id AS expense_accrual_id,
  je.memo,
  jl.account_code AS credit_code,
  jl.account_name AS credit_name,
  jl.amount AS credit_amount,
  pay.paid_amount,
  pay.bank_transaction_ids
FROM public.journal_entries je
JOIN public.journal_lines jl
  ON jl.journal_entry_id = je.id
 AND jl.side = 'credit'
 AND jl.account_code = '2110'
JOIN LATERAL (
  SELECT
    round(sum(abs(pt.amount))::numeric, 2) AS paid_amount,
    string_agg(DISTINCT pt.bank_transaction_id::text, ',' ORDER BY pt.bank_transaction_id::text)
      AS bank_transaction_ids
  FROM public.payable_transactions pt
  WHERE pt.expense_accrual_id = je.source_id
    AND pt.ref_type = 'Payment'
    AND pt.amount < 0
    AND coalesce(pt.bank_transaction_id, 0) > 0
) pay ON pay.paid_amount IS NOT NULL AND pay.paid_amount > 0
WHERE je.book = 'tax'
  AND je.source_type = 'expense_accrual'
  AND je.accounting_date >= '2026-10-01'
  AND je.accounting_date < '2026-11-01'
  AND abs(jl.amount - pay.paid_amount) <= 0.02
ORDER BY je.accounting_date, je.entry_no, je.id;
