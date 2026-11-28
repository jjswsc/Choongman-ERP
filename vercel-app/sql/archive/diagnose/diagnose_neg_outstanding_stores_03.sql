-- 미수 잔액 음수(수금 초과) 매장 — 오연결 의심 1차

SELECT
  store_name,
  round(sum(amount)::numeric, 2) AS outstanding,
  count(*) AS txn_count
FROM public.receivable_transactions
GROUP BY store_name
HAVING sum(amount) < -0.01
ORDER BY outstanding ASC;
