-- ไอ แอม กรีนที (ไอ-001) → Ichitan (1062) 통합 전 확인 — 조회 전용
-- 회계(Fang) 2026-12-11 확인: 같은 회사.
WITH src AS (
  SELECT trim(code) AS code, trim(name) AS name FROM public.vendors WHERE trim(code) = 'ไอ-001'
)
SELECT 'vendors' AS src, trim(v.code) || ' / ' || trim(v.name) AS value, 1 AS cnt
FROM public.vendors v WHERE trim(v.code) IN ('ไอ-001', '1062')
UNION ALL
SELECT 'stock_logs.vendor_target', trim(s.vendor_target), COUNT(*)
FROM public.stock_logs s, src WHERE trim(s.vendor_target) = src.name GROUP BY 2
UNION ALL
SELECT 'inbound_batches', trim(coalesce(b.vendor_code, '')) || ' / ' || trim(coalesce(b.vendor_name, '')), COUNT(*)
FROM public.inbound_batches b, src
WHERE trim(coalesce(b.vendor_code, '')) = src.code OR trim(coalesce(b.vendor_name, '')) = src.name GROUP BY 2
UNION ALL
SELECT 'bank_transactions', 'ไอ-001', COUNT(*) FROM public.bank_transactions WHERE trim(coalesce(vendor_code, '')) = 'ไอ-001'
UNION ALL
SELECT 'payable_transactions', 'ไอ-001', COUNT(*) FROM public.payable_transactions WHERE trim(coalesce(vendor_code, '')) = 'ไอ-001'
UNION ALL
SELECT 'petty_cash_transactions', 'ไอ-001', COUNT(*) FROM public.petty_cash_transactions WHERE trim(coalesce(vendor_code, '')) = 'ไอ-001'
UNION ALL
SELECT 'items.vendor', trim(i.vendor), COUNT(*) FROM public.items i, src WHERE trim(coalesce(i.vendor, '')) = src.name GROUP BY 2
UNION ALL
SELECT 'item_vendors', 'ไอ-001', COUNT(*) FROM public.item_vendors WHERE trim(coalesce(vendor_code, '')) = 'ไอ-001'
UNION ALL
SELECT 'purchase_orders', 'ไอ-001', COUNT(*) FROM public.purchase_orders WHERE trim(coalesce(vendor_code, '')) = 'ไอ-001'
ORDER BY 1;
