-- Polar Bear 품목(FK*)의 매장별 장부 재고 — 조회 전용
-- 입고 없이 사용(Usage·레시피 차감)만 쌓였으면 장부 재고가 마이너스로 나온다.
-- 손익 기말재고 = 장부 수량 × 품목 원가 (마이너스 포함) → 소급 입고는 재고·매입 양쪽에 같이 반영된다.
SELECT
  s.location,
  COUNT(DISTINCT s.item_code) AS items,
  round(sum(s.qty::numeric), 2) AS book_qty,
  round(sum(s.qty::numeric * coalesce(i.cost, 0)::numeric), 2) AS book_value,
  round(sum(CASE WHEN s.log_type = 'Inbound' THEN abs(s.qty::numeric) ELSE 0 END), 2) AS inbound_qty,
  round(sum(CASE WHEN s.log_type <> 'Inbound' AND s.qty < 0 THEN s.qty::numeric ELSE 0 END), 2) AS out_qty
FROM public.stock_logs s
JOIN public.items i ON i.code = s.item_code
WHERE i.vendor ILIKE '%polar%'
  AND s.location IN ('CM Future Park', 'CM True Digital', 'CM Union Mall', 'CM Bangna')
  AND (s.log_date AT TIME ZONE 'Asia/Bangkok')::date <= DATE '2026-11-30'
GROUP BY s.location
ORDER BY s.location;
