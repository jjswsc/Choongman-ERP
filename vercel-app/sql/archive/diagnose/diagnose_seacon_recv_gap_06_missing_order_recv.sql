-- 출고(수령)됐는데 Order 미수가 없는 주문 — 발생 누락이면 수금만 남아 음수 가능

SELECT
  o.id AS order_id,
  left(trim(o.order_date::text), 10) AS order_date,
  o.status,
  o.delivery_status,
  (
    SELECT count(*)::int
    FROM public.stock_logs s
    WHERE s.order_id = o.id
      AND s.log_type = 'Outbound'
      AND coalesce(s.is_deleted, false) = false
  ) AS active_outbound_logs,
  rt.id AS receivable_id,
  round(coalesce(rt.amount, 0)::numeric, 2) AS order_receivable
FROM public.orders o
LEFT JOIN public.receivable_transactions rt
  ON rt.ref_type = 'Order'
 AND rt.ref_id = o.id
WHERE o.store_name = 'CM Seacon Srinakarin'
  AND o.status = 'Approved'
  AND exists (
    SELECT 1
    FROM public.stock_logs s
    WHERE s.order_id = o.id
      AND s.log_type = 'Outbound'
      AND coalesce(s.is_deleted, false) = false
  )
  AND (rt.id IS NULL OR coalesce(rt.amount, 0) = 0)
ORDER BY o.order_date DESC
LIMIT 100;
