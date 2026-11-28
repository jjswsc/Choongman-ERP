-- 1/1 조회만 — Future Park 현금 2건(영수증 528·288) created_at vs paid_at
-- 영업 중 POS 켜진 상태에서도 SELECT만이면 안전. 데이터 변경 없음.
-- 목적: 주문번호는 23일인데 영수증 인쇄일이 24일인 원인(오픈 vs 결제 시각) 확인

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
  (o.paid_at AT TIME ZONE 'Asia/Bangkok')::date
    - (o.created_at AT TIME ZONE 'Asia/Bangkok')::date AS calendar_days_created_to_paid,
  (o.created_at AT TIME ZONE 'Asia/Bangkok')::date AS created_ymd,
  (COALESCE(o.paid_at, o.created_at) AT TIME ZONE 'Asia/Bangkok')::date AS paid_ymd
FROM public.pos_orders o
WHERE o.store_code ILIKE '%Future Park%'
  AND (
    o.order_no ILIKE '%20261023%033%'
    OR o.order_no ILIKE '%20261023-033%'
    OR o.order_no ILIKE '%20261023%057%'
    OR o.order_no ILIKE '%20261023-057%'
    OR (
      o.created_at >= TIMESTAMPTZ '2026-10-22 17:00:00+00'
      AND o.created_at < TIMESTAMPTZ '2026-10-24 17:00:00+00'
      AND ROUND(o.payment_cash::numeric, 2) IN (528.00, 288.00)
    )
  )
ORDER BY o.created_at;
