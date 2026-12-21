-- 4/4 최근 14일 Void(환불) 금액 — 매장 사고 금액과 대조 (조회 전용)
SELECT
  a.created_at AT TIME ZONE 'Asia/Bangkok' AS created_bkk,
  a.status,
  a.request_amount,
  a.approved_amount,
  a.order_id,
  o.order_no,
  o.store_code,
  a.local_tx_id
FROM public.pos_payment_attempts a
LEFT JOIN public.pos_orders o ON o.id = a.order_id
WHERE a.provider = 'kbank_qr_api'
  AND a.tx_code = 'VOID'
  AND a.created_at >= now() - interval '14 days'
ORDER BY a.created_at DESC
LIMIT 100;
