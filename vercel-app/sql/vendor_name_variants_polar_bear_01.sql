-- Polar Bear 거래처명 표기 변형 출처 확인 — 조회 전용
-- 입고 vendor_target 은 품목(items.vendor) 또는 입고 화면에서 고른 거래처명에서 온다.
SELECT 'stock_logs.vendor_target' AS src,
       trim(vendor_target) AS value,
       COUNT(*) AS cnt,
       string_agg(DISTINCT trim(location), ' / ') AS locations,
       max((log_date AT TIME ZONE 'Asia/Bangkok')::date)::text AS last_date
FROM public.stock_logs
WHERE vendor_target ILIKE '%polar%'
GROUP BY trim(vendor_target)
UNION ALL
SELECT 'inbound_batches.vendor_name', trim(vendor_name), COUNT(*),
       string_agg(DISTINCT trim(location), ' / '), max(left(batch_date::text, 10))
FROM public.inbound_batches
WHERE vendor_name ILIKE '%polar%'
GROUP BY trim(vendor_name)
UNION ALL
SELECT 'items.vendor', trim(vendor), COUNT(*), NULL, NULL
FROM public.items
WHERE vendor ILIKE '%polar%'
GROUP BY trim(vendor)
UNION ALL
SELECT 'vendors.name', trim(name) || ' [' || trim(code) || ']', 1, NULL, NULL
FROM public.vendors
WHERE name ILIKE '%polar%' OR coalesce(gps_name, '') ILIKE '%polar%'
ORDER BY 1, 3 DESC;
