-- 1/1 조회만 — Future Park: 주문번호 영업일 24일·결제 25일 현금 (부분차 ~668 후보)
-- SELECT만. 데이터 변경 없음.
-- Fang: 25일 현금 마감 차이 668 ≈ เลขออเดอร์วัน 24 แต่ชำระวัน 25

SELECT
  o.id,
  o.store_code,
  o.order_no,
  o.table_name,
  o.status,
  o.total,
  o.payment_cash,
  o.created_at AT TIME ZONE 'Asia/Bangkok' AS created_bangkok,
  o.paid_at AT TIME ZONE 'Asia/Bangkok' AS paid_bangkok,
  (o.created_at AT TIME ZONE 'Asia/Bangkok')::date AS created_ymd,
  (o.paid_at AT TIME ZONE 'Asia/Bangkok')::date AS paid_ymd,
  (o.paid_at AT TIME ZONE 'Asia/Bangkok')::date
    - (o.created_at AT TIME ZONE 'Asia/Bangkok')::date AS calendar_days_created_to_paid
FROM public.pos_orders o
WHERE o.store_code ILIKE '%Future Park%'
  AND o.status IN ('completed', 'paid', 'ready')
  AND COALESCE(o.payment_cash, 0) > 0.005
  AND (o.paid_at AT TIME ZONE 'Asia/Bangkok')::date = DATE '2026-10-25'
  AND (
    o.order_no ILIKE '%20261024%'
    OR (o.created_at AT TIME ZONE 'Asia/Bangkok')::date = DATE '2026-10-24'
  )
ORDER BY o.paid_at;
