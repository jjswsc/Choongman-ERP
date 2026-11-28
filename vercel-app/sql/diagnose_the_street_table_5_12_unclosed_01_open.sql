-- 진단만 — The Street 오늘(방콕) 테이블 5·12 열린 홀 주문
-- 증상: 손님 결제했다고 하는데 플로어에 회색「เสร็จ」로 남음 + 당시 인터넷 끊김
SELECT
  o.id AS order_id,
  o.order_no,
  o.store_code,
  o.table_name,
  o.status,
  o.order_type,
  o.total::numeric AS total,
  coalesce(o.payment_cash, 0)::numeric AS payment_cash,
  coalesce(o.payment_card, 0)::numeric AS payment_card,
  coalesce(o.payment_qr, 0)::numeric AS payment_qr,
  coalesce(o.payment_other, 0)::numeric AS payment_other,
  coalesce(o.payment_delivery_app, 0)::numeric AS payment_delivery_app,
  (
    coalesce(o.payment_cash, 0) + coalesce(o.payment_card, 0)
    + coalesce(o.payment_qr, 0) + coalesce(o.payment_other, 0)
    + coalesce(o.payment_delivery_app, 0) + coalesce(o.payment_crypto, 0)
  )::numeric AS paid_sum,
  CASE
    WHEN lower(coalesce(o.status, '')) IN ('paid', 'completed') THEN 'closed_ok'
    WHEN (
      coalesce(o.payment_cash, 0) + coalesce(o.payment_card, 0)
      + coalesce(o.payment_qr, 0) + coalesce(o.payment_other, 0)
      + coalesce(o.payment_delivery_app, 0) + coalesce(o.payment_crypto, 0)
    ) + 0.02 >= coalesce(o.total, 0)
      AND coalesce(o.total, 0) > 0
      THEN 'A_paid_stuck_need_close'
    ELSE 'B_open_unpaid_or_partial'
  END AS diagnose,
  o.created_by,
  o.created_at,
  o.paid_at,
  o.memo
FROM public.pos_orders o
WHERE o.store_code ILIKE '%the street%'
  AND lower(replace(coalesce(o.order_type, 'dine_in'), '-', '_')) = 'dine_in'
  AND regexp_replace(coalesce(o.table_name, ''), '[^0-9]', '', 'g') IN ('5', '12')
  AND o.created_at >= ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Bangkok')::date - 1)
      AT TIME ZONE 'Asia/Bangkok'
  AND o.created_at < ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Bangkok')::date + 1)
      AT TIME ZONE 'Asia/Bangkok'
ORDER BY o.table_name, o.id DESC;
