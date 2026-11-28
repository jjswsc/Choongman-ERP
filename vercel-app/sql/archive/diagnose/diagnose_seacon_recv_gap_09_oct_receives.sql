-- 시콘 2026-10 Receive 상세 (음수 전환 달)

SELECT
  rt.id,
  left(trim(rt.trans_date::text), 10) AS recv_date,
  round(rt.amount::numeric, 2) AS amount,
  rt.bank_transaction_id,
  bt.category AS bank_category,
  round(coalesce(bt.amount, 0)::numeric, 2) AS bank_amount,
  left(coalesce(rt.memo, ''), 80) AS recv_memo,
  left(coalesce(bt.memo, ''), 80) AS bank_memo
FROM public.receivable_transactions rt
LEFT JOIN public.bank_transactions bt ON bt.id = rt.bank_transaction_id
WHERE rt.store_name = 'CM Seacon Srinakarin'
  AND rt.ref_type = 'Receive'
  AND left(trim(rt.trans_date::text), 7) = '2026-10'
ORDER BY rt.amount ASC;
