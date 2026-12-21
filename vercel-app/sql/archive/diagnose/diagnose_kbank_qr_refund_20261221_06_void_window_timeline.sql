-- 6/6 Void 직전·직후 5분 동안 매장 QR 결제 흐름 — 다른 테이블 결제 중이었는지 (조회 전용)
WITH win AS (
  SELECT * FROM (VALUES
    ('FUTURE 12-19 15:29 Void', timestamptz '2026-12-19 15:29:15+07'),
    ('STREET 12-19 22:29 Void', timestamptz '2026-12-19 22:29:43+07')
  ) AS v(label, t)
)
SELECT
  w.label,
  a.created_at AT TIME ZONE 'Asia/Bangkok' AS created_bkk,
  round(extract(epoch FROM (a.created_at - w.t))::numeric, 1) AS sec_from_void,
  a.tx_code,
  a.status,
  a.request_amount,
  a.approved_amount,
  o.order_no,
  o.table_name,
  o.status AS order_status,
  a.local_tx_id,
  left(coalesce(a.response_text, ''), 80) AS response_text
FROM win w
JOIN public.pos_payment_attempts a
  ON a.created_at BETWEEN w.t - interval '5 minutes' AND w.t + interval '3 minutes'
LEFT JOIN public.pos_orders o ON o.id = a.order_id
WHERE a.provider = 'kbank_qr_api'
  AND (
    o.id IS NULL
    OR (w.label LIKE 'FUTURE%' AND o.store_code ILIKE '%future%')
    OR (w.label LIKE 'STREET%' AND o.store_code ILIKE '%street%')
  )
ORDER BY w.label, a.created_at
LIMIT 300;
