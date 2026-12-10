-- Future Park 2026-10 Polar Bear 계열 입고: 거래처명 표기별 손익 매입 금액 + 1008 마스터에 등록된 별칭 — 조회 전용
-- 손익은 vendors 의 code·name·gps_name 과 (공백·구두점 무시) 같은 이름만 1008 한 줄로 합친다.
-- mapped_to_1008 = true 인 줄의 pl_purchase 합계가 손익 화면 Polar Bear 금액과 같아야 한다.
WITH v AS (
  SELECT
    lower(regexp_replace(coalesce(code, ''), '[\s.,()''"\-_/]+', '', 'g')) AS a1,
    lower(regexp_replace(coalesce(name, ''), '[\s.,()''"\-_/]+', '', 'g')) AS a2,
    lower(regexp_replace(coalesce(gps_name, ''), '[\s.,()''"\-_/]+', '', 'g')) AS a3,
    name, gps_name
  FROM public.vendors
  WHERE trim(code) = '1008'
)
SELECT
  trim(s.vendor_target) AS vendor_target,
  lower(regexp_replace(trim(s.vendor_target), '[\s.,()''"\-_/]+', '', 'g')) IN (v.a1, v.a2, v.a3) AS mapped_to_1008,
  COUNT(*) AS lines,
  round(sum(abs(s.qty::numeric) * coalesce(s.invoice_unit_price, s.unit_cost, i.cost, 0)::numeric), 2) AS inbound_net,
  round(sum(
    CASE
      WHEN lower(coalesce(a.type, '')) = 'expense' AND lower(coalesce(a.p_and_l_section, '')) <> 'cost' THEN 0
      ELSE abs(s.qty::numeric) * coalesce(s.invoice_unit_price, s.unit_cost, i.cost, 0)::numeric
    END
  ), 2) AS pl_purchase,
  max(v.name) AS master_name,
  max(v.gps_name) AS master_gps_name
FROM public.stock_logs s
CROSS JOIN v
LEFT JOIN public.items i ON i.code = s.item_code
LEFT JOIN public.account_subjects a ON a.id = i.account_subject_id
WHERE s.log_type = 'Inbound'
  AND lower(trim(s.location)) = 'cm future park'
  AND (s.log_date AT TIME ZONE 'Asia/Bangkok')::date BETWEEN DATE '2026-10-01' AND DATE '2026-10-31'
  AND (s.vendor_target ILIKE '%polar%' OR s.vendor_target ILIKE '%แบร์%' OR s.vendor_target ILIKE '%เฟรกเกต%')
GROUP BY 1, 2
ORDER BY pl_purchase DESC;
