-- 같은 통장 입금에 Receive가 2건 이상 (이중 수금)

SELECT
  rt.bank_transaction_id,
  left(trim(bt.trans_date::text), 10) AS bank_date,
  bt.amount AS bank_amount,
  bt.category,
  left(coalesce(bt.memo, ''), 80) AS bank_memo,
  count(*) AS recv_rows,
  round(sum(rt.amount)::numeric, 2) AS recv_sum,
  array_agg(rt.id ORDER BY rt.id) AS receivable_ids
FROM public.receivable_transactions rt
JOIN public.bank_transactions bt ON bt.id = rt.bank_transaction_id
WHERE rt.store_name = 'CM Seacon Srinakarin'
  AND rt.ref_type = 'Receive'
  AND rt.bank_transaction_id IS NOT NULL
GROUP BY rt.bank_transaction_id, bt.trans_date, bt.amount, bt.category, bt.memo
HAVING count(*) > 1
ORDER BY recv_sum ASC
LIMIT 100;
