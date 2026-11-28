-- 시콘 Receive: 통장 연동 여부·통장 category·금액 (POS 오연결·이중 후보)

SELECT
  CASE
    WHEN rt.bank_transaction_id IS NULL THEN 'no_bank'
    ELSE coalesce(nullif(trim(bt.category), ''), '(empty)')
  END AS bank_category,
  count(*) AS recv_rows,
  round(sum(rt.amount)::numeric, 2) AS recv_sum,
  count(DISTINCT rt.bank_transaction_id) FILTER (WHERE rt.bank_transaction_id IS NOT NULL) AS distinct_banks
FROM public.receivable_transactions rt
LEFT JOIN public.bank_transactions bt ON bt.id = rt.bank_transaction_id
WHERE rt.store_name = 'CM Seacon Srinakarin'
  AND rt.ref_type = 'Receive'
GROUP BY 1
ORDER BY recv_sum ASC;
