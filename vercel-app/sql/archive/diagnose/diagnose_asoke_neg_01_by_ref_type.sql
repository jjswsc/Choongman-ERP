-- CM Asoke: 미수 음수인데 POS 패턴 미검출 — ref_type별 구성

SELECT
  coalesce(nullif(trim(ref_type), ''), '(empty)') AS ref_type,
  count(*) AS txn_count,
  round(sum(amount)::numeric, 2) AS sum_amount
FROM public.receivable_transactions
WHERE store_name IN ('CM Asoke', 'Asoke')
GROUP BY 1
ORDER BY sum_amount DESC;
