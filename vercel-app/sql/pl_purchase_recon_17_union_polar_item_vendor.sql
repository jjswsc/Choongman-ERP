-- Union Mall 2026-11 Polar Bear 입고 품목의 「품목 마스터 거래처」 — 조회 전용
-- 손익 규칙: items.vendor 가 직접정산(vendors.direct_settlement) 거래처면
--   입고 거래처가 Polar Bear 여도 손익에서는 그 직접정산 거래처 줄로 옮겨진다.
SELECT
  i.vendor AS item_master_vendor,
  bool_or(coalesce(v.direct_settlement, false)) AS is_direct_settlement,
  COUNT(DISTINCT s.item_code) AS items,
  string_agg(DISTINCT s.item_code, ', ') AS item_codes,
  round(sum(abs(s.qty::numeric) * coalesce(s.invoice_unit_price, s.unit_cost, i.cost, 0)::numeric), 2) AS amount
FROM public.stock_logs s
LEFT JOIN public.items i ON i.code = s.item_code
LEFT JOIN public.vendors v
  ON trim(i.vendor) IN (trim(v.code), trim(v.name), trim(coalesce(v.gps_name, '')))
WHERE s.log_type = 'Inbound'
  AND lower(trim(s.location)) = 'cm union mall'
  AND (s.log_date AT TIME ZONE 'Asia/Bangkok')::date BETWEEN DATE '2026-11-01' AND DATE '2026-11-30'
  AND s.vendor_target ILIKE '%polar%'
GROUP BY i.vendor
ORDER BY amount DESC;
