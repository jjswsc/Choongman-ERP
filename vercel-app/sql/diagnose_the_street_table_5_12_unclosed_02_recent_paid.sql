-- 진단만 — The Street 테이블 5·12 최근 결제/마감 주문 (중복 결제·이미 닫힘 여부)
SELECT
  o.id AS order_id,
  o.order_no,
  o.table_name,
  o.status,
  o.total::numeric AS total,
  (
    coalesce(o.payment_cash, 0) + coalesce(o.payment_card, 0)
    + coalesce(o.payment_qr, 0) + coalesce(o.payment_other, 0)
    + coalesce(o.payment_delivery_app, 0) + coalesce(o.payment_crypto, 0)
  )::numeric AS paid_sum,
  o.paid_at,
  o.created_at,
  left(coalesce(o.memo, ''), 120) AS memo_preview
FROM public.pos_orders o
WHERE o.store_code ILIKE '%the street%'
  AND lower(replace(coalesce(o.order_type, 'dine_in'), '-', '_')) = 'dine_in'
  AND regexp_replace(coalesce(o.table_name, ''), '[^0-9]', '', 'g') IN ('5', '12')
  AND lower(coalesce(o.status, '')) IN ('paid', 'completed', 'ready', 'cooking', 'preparing', 'pending')
  AND o.created_at >= ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Bangkok')::date - 1)
      AT TIME ZONE 'Asia/Bangkok'
ORDER BY o.table_name, o.created_at DESC
LIMIT 40;
