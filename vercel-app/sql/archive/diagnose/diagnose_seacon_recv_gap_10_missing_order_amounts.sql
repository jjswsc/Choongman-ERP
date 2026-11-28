-- 출고완료인데 Order 미수 없는 시콘 주문의 추정 금액(카트)
-- cart_json 합계가 있으면 누락 채권 규모 파악

SELECT
  o.id AS order_id,
  left(trim(o.order_date::text), 10) AS order_date,
  o.delivery_status,
  (
    SELECT count(*)::int
    FROM public.stock_logs s
    WHERE s.order_id = o.id
      AND s.log_type = 'Outbound'
      AND coalesce(s.is_deleted, false) = false
  ) AS outbound_logs,
  round((
    SELECT coalesce(sum((elem->>'price')::numeric * (elem->>'qty')::numeric), 0)
    FROM jsonb_array_elements(
      CASE
        WHEN o.cart_json IS NULL OR trim(o.cart_json) = '' THEN '[]'::jsonb
        WHEN left(trim(o.cart_json), 1) = '[' THEN o.cart_json::jsonb
        ELSE '[]'::jsonb
      END
    ) AS elem
    WHERE (elem->>'price') ~ '^-?[0-9]+(\\.[0-9]+)?$'
      AND (elem->>'qty') ~ '^-?[0-9]+(\\.[0-9]+)?$'
  )::numeric, 2) AS cart_est_amount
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
ORDER BY o.order_date DESC;
