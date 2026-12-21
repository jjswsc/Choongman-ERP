-- 1/3 최근 14일 KBank QR Cancel·Void 호출 기록 (조회 전용)
-- 직원이 POS에서 Cancel/Void 버튼을 눌렀을 때만 생기는 행.
-- CANCEL 행은 order_id가 비어 있을 수 있음 → 시간(created_bkk)으로 매장 컴플레인 시각과 대조.
SELECT
  a.created_at AT TIME ZONE 'Asia/Bangkok' AS created_bkk,
  a.tx_code,
  a.status,
  a.response_code,
  a.response_text,
  a.order_id,
  o.order_no,
  o.store_code,
  o.status AS order_status,
  a.terminal_id,
  a.local_tx_id
FROM public.pos_payment_attempts a
LEFT JOIN public.pos_orders o ON o.id = a.order_id
WHERE a.provider = 'kbank_qr_api'
  AND a.tx_code IN ('CANCEL', 'VOID')
  AND a.created_at >= now() - interval '14 days'
ORDER BY a.created_at DESC
LIMIT 300;
