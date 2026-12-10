-- Future Park 2026-10~11 Polar Bear 계열 입고 전표 — 조회 전용
-- 오늘 밤 거래처명 수정·재입력이 있었는지, 같은 날짜·금액 전표가 두 번 있는지(이중 입고) 확인
SELECT
  b.id,
  left(b.batch_date::text, 10) AS batch_date,
  trim(b.vendor_name) AS vendor_name,
  b.vendor_code,
  to_jsonb(b) ->> 'total_amount' AS total_amount,
  left(coalesce(to_jsonb(b) ->> 'created_at', ''), 16) AS created_at,
  left(coalesce(to_jsonb(b) ->> 'updated_at', ''), 16) AS updated_at,
  COUNT(*) OVER (
    PARTITION BY left(b.batch_date::text, 10), to_jsonb(b) ->> 'total_amount'
  ) AS same_day_same_amount
FROM public.inbound_batches b
WHERE lower(trim(b.location)) = 'cm future park'
  AND left(b.batch_date::text, 10) BETWEEN '2026-10-01' AND '2026-11-30'
  AND (b.vendor_name ILIKE '%polar%' OR b.vendor_name ILIKE '%แบร์%' OR b.vendor_name ILIKE '%เฟรกเกต%'
       OR trim(coalesce(b.vendor_code, '')) = '1008')
ORDER BY batch_date, b.id;
