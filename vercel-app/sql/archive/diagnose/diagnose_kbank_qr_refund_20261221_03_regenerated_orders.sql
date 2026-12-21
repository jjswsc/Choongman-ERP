-- 3/3 The Street·Future Park: 한 주문에 QR을 2번 이상 새로 만든 건 (조회 전용)
-- QR 재생성(금액 변경·결제 버튼 재터치) 직후 고객이 이전 QR로 결제했는지 확인용.
SELECT
  o.store_code,
  o.order_no,
  o.id AS order_id,
  o.status AS order_status,
  o.total,
  o.payment_qr,
  count(*) FILTER (WHERE a.tx_code = 'QR') AS qr_generates,
  count(*) FILTER (WHERE a.tx_code = 'CANCEL') AS cancels,
  count(*) FILTER (WHERE a.tx_code = 'VOID') AS voids,
  min(a.created_at) AT TIME ZONE 'Asia/Bangkok' AS first_bkk,
  max(a.created_at) AT TIME ZONE 'Asia/Bangkok' AS last_bkk,
  string_agg(
    a.tx_code || ':' || a.status || '@' || to_char(a.created_at AT TIME ZONE 'Asia/Bangkok', 'HH24:MI:SS'),
    ' | ' ORDER BY a.created_at
  ) AS timeline
FROM public.pos_orders o
JOIN public.pos_payment_attempts a ON a.order_id = o.id AND a.provider = 'kbank_qr_api'
WHERE o.created_at >= now() - interval '14 days'
  AND (o.store_code ILIKE '%street%' OR o.store_code ILIKE '%future%')
GROUP BY o.store_code, o.order_no, o.id, o.status, o.total, o.payment_qr
HAVING count(*) FILTER (WHERE a.tx_code = 'QR') >= 2
    OR count(*) FILTER (WHERE a.tx_code IN ('CANCEL', 'VOID')) >= 1
ORDER BY max(a.created_at) DESC
LIMIT 200;
