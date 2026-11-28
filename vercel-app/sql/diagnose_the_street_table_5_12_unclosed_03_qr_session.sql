-- 진단만 — The Street 테이블 5·12 활성 QR 세션 (테이블 5에 QR 뱃지 보임)
SELECT
  s.id AS session_id,
  s.status AS session_status,
  s.table_name,
  s.pos_order_id,
  o.order_no,
  o.status AS order_status,
  o.total::numeric AS total,
  (
    coalesce(o.payment_cash, 0) + coalesce(o.payment_card, 0)
    + coalesce(o.payment_qr, 0) + coalesce(o.payment_other, 0)
    + coalesce(o.payment_delivery_app, 0) + coalesce(o.payment_crypto, 0)
  )::numeric AS paid_sum,
  s.created_at AS session_created_at,
  s.updated_at AS session_updated_at
FROM public.pos_qr_table_sessions s
LEFT JOIN public.pos_orders o ON o.id = s.pos_order_id
WHERE s.store_code ILIKE '%the street%'
  AND regexp_replace(coalesce(s.table_name, ''), '[^0-9]', '', 'g') IN ('5', '12')
  AND s.status IN ('awaiting_entry', 'active')
ORDER BY s.table_name, s.id DESC;
