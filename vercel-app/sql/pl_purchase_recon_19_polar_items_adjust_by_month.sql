-- Polar Bear 품목 재고조정(Adjustment) 월별 합계 — 조회 전용
-- 입고 누락을 실사 플러스 조정으로 메웠는지 확인. 조정은 차이 수량(delta)으로 저장된다.
-- 손익 영향 = 조정 수량 × 품목 원가 → 플러스면 기말재고↑·원가↓(이익 과대)
SELECT
  s.location,
  to_char(s.log_date AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM') AS ym,
  COUNT(*) AS lines,
  round(sum(CASE WHEN s.qty > 0 THEN s.qty::numeric ELSE 0 END), 2) AS plus_qty,
  round(sum(CASE WHEN s.qty < 0 THEN s.qty::numeric ELSE 0 END), 2) AS minus_qty,
  round(sum(s.qty::numeric * coalesce(i.cost, 0)::numeric), 2) AS net_value
FROM public.stock_logs s
JOIN public.items i ON i.code = s.item_code
WHERE i.vendor ILIKE '%polar%'
  AND s.log_type = 'Adjustment'
  AND s.location IN ('CM Future Park', 'CM True Digital', 'CM Union Mall', 'CM Bangna')
  AND (s.log_date AT TIME ZONE 'Asia/Bangkok')::date BETWEEN DATE '2026-07-01' AND DATE '2026-11-30'
GROUP BY 1, 2
ORDER BY 1, 2;
