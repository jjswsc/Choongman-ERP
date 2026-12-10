-- 태국어 이름 변형·중복 코드 → 정식 거래처 코드 통합 미리보기 — 조회 전용
-- 1008 Polar Bear(Freshket) · 1021 C.A.P. · 1024 Lucky Feel · 1025 Titan · 1055 CP Axtra(ม-001 포함) · 1076 Thai Agro
-- Lotus 표기는 제외. 결과의 value 가 모두 해당 거래처가 맞는지 눈으로 확인한 뒤 02_apply 실행.
WITH vm(pat, code) AS (
  VALUES
    ('%แบร์%', '1008'),
    ('%เฟรกเกต%', '1008'),
    ('%เฟรชเก็ต%', '1008'),
    ('%ซี%เอ%พี%อินเตอร์เทรด%', '1021'),
    ('%ลัคกี้%ฟิล%', '1024'),
    ('%ไตตั%คอม%', '1025'),
    ('%ซีพี%แอ็ก%ตร้า%', '1055'),
    ('ม-001', '1055'),
    ('%แอ็กโกร%', '1076')
),
src AS (
  SELECT 'stock_logs.vendor_target' AS col, trim(vendor_target) AS value, COUNT(*) AS cnt
  FROM public.stock_logs WHERE log_type = 'Inbound' GROUP BY 2
  UNION ALL
  SELECT 'inbound_batches.vendor_name', trim(vendor_name), COUNT(*) FROM public.inbound_batches GROUP BY 2
  UNION ALL
  SELECT 'inbound_batches.vendor_code', trim(vendor_code), COUNT(*) FROM public.inbound_batches GROUP BY 2
  UNION ALL
  SELECT 'bank_transactions.vendor_code', trim(vendor_code), COUNT(*) FROM public.bank_transactions GROUP BY 2
  UNION ALL
  SELECT 'payable_transactions.vendor_code', trim(vendor_code), COUNT(*) FROM public.payable_transactions GROUP BY 2
  UNION ALL
  SELECT 'petty_cash_transactions.vendor_code', trim(vendor_code), COUNT(*) FROM public.petty_cash_transactions GROUP BY 2
  UNION ALL
  SELECT 'items.vendor', trim(vendor), COUNT(*) FROM public.items GROUP BY 2
  UNION ALL
  SELECT 'vendors.code|name', trim(code) || ' | ' || trim(coalesce(name, '')), 1 FROM public.vendors
)
SELECT vm.code AS merge_to, s.col, s.value, s.cnt
FROM src s
JOIN vm ON s.value ILIKE vm.pat
WHERE s.value NOT ILIKE '%lotus%'
ORDER BY vm.code, s.col, s.cnt DESC;
