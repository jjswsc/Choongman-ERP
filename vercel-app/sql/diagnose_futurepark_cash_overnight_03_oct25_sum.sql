-- 1/1 조회만 — 위 후보 건 payment_cash 합계 (= 668 여부)
-- SELECT만. 데이터 변경 없음.

SELECT
  COUNT(*) AS order_count,
  ROUND(SUM(o.payment_cash)::numeric, 2) AS cash_sum
FROM public.pos_orders o
WHERE o.store_code ILIKE '%Future Park%'
  AND o.status IN ('completed', 'paid', 'ready')
  AND COALESCE(o.payment_cash, 0) > 0.005
  AND (o.paid_at AT TIME ZONE 'Asia/Bangkok')::date = DATE '2026-10-25'
  AND (
    o.order_no ILIKE '%20261024%'
    OR (o.created_at AT TIME ZONE 'Asia/Bangkok')::date = DATE '2026-10-24'
  );
