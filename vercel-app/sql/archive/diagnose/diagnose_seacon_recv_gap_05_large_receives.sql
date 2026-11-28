-- 시콘 Receive 큰 건 TOP (메모·통장 category로 POS/가맹 수금 구분)

SELECT
  rt.id AS receivable_id,
  left(trim(rt.trans_date::text), 10) AS recv_date,
  round(rt.amount::numeric, 2) AS amount,
  rt.bank_transaction_id,
  bt.category AS bank_category,
  round(bt.amount::numeric, 2) AS bank_amount,
  left(coalesce(rt.memo, ''), 60) AS recv_memo,
  left(coalesce(bt.memo, ''), 80) AS bank_memo
FROM public.receivable_transactions rt
LEFT JOIN public.bank_transactions bt ON bt.id = rt.bank_transaction_id
WHERE rt.store_name = 'CM Seacon Srinakarin'
  AND rt.ref_type = 'Receive'
ORDER BY rt.amount ASC
LIMIT 40;
