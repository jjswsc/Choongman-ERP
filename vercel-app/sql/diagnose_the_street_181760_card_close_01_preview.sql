-- 미리보기만 — The Street 테이블12 미결제 잔존 #181760 (140฿ ready)
-- EDC 슬립에 140฿ 승인 확인된 뒤에만 02 apply 검토
SELECT
  o.id AS order_id,
  o.order_no,
  o.table_name,
  o.status,
  o.total::numeric AS total,
  coalesce(o.payment_card, 0)::numeric AS payment_card,
  (
    coalesce(o.payment_cash, 0) + coalesce(o.payment_card, 0)
    + coalesce(o.payment_qr, 0) + coalesce(o.payment_other, 0)
    + coalesce(o.payment_delivery_app, 0) + coalesce(o.payment_crypto, 0)
  )::numeric AS paid_sum,
  o.paid_at,
  o.created_at
FROM public.pos_orders o
WHERE o.id = 181760
  AND o.store_code ILIKE '%the street%'
  AND lower(coalesce(o.status, '')) = 'ready'
  AND o.total::numeric = 140
  AND (
    coalesce(o.payment_cash, 0) + coalesce(o.payment_card, 0)
    + coalesce(o.payment_qr, 0) + coalesce(o.payment_other, 0)
    + coalesce(o.payment_delivery_app, 0) + coalesce(o.payment_crypto, 0)
  )::numeric = 0;
