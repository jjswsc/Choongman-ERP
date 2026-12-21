-- 2/3 은행 응답(웹훅·Inquiry)에 CANCEL / EXPIRE / VOID / REFUND 가 찍힌 QR (조회 전용)
-- tx_code='QR' 행은 웹훅이 결과를 덮어쓰므로, 여기서 은행 쪽 최종 상태가 보인다.
SELECT
  a.created_at AT TIME ZONE 'Asia/Bangkok' AS created_bkk,
  a.tx_code,
  a.status,
  a.approved_amount,
  a.response_code,
  a.response_text,
  a.order_id,
  o.order_no,
  o.store_code,
  o.status AS order_status,
  o.total,
  o.payment_qr,
  a.local_tx_id,
  left(a.response_raw, 500) AS response_raw_head
FROM public.pos_payment_attempts a
LEFT JOIN public.pos_orders o ON o.id = a.order_id
WHERE a.provider = 'kbank_qr_api'
  AND a.tx_code NOT IN ('CANCEL', 'VOID')
  AND a.created_at >= now() - interval '14 days'
  AND (
    a.response_raw ILIKE '%CANCEL%'
    OR a.response_raw ILIKE '%EXPIRE%'
    OR a.response_raw ILIKE '%VOID%'
    OR a.response_raw ILIKE '%REFUND%'
  )
  AND (
    a.order_id IS NULL
    OR o.store_code ILIKE '%street%'
    OR o.store_code ILIKE '%future%'
  )
ORDER BY a.created_at DESC
LIMIT 300;
