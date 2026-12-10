-- 거래처가 어디서 늘어나는지 — 조회 전용
-- A) 입고 화면에서 거래처 목록에 없는 이름을 직접 입력한 입고(vendors 에 없는 vendor_name)
-- B) 최근 생성된 vendors 행(빠른 거래처 추가 코드 형식: 이름앞6자-숫자4자리)
-- 입력자 컬럼명은 환경마다 달라 to_jsonb 로 흔한 키를 모두 시도한다.
SELECT
  'A 입고 직접입력' AS src,
  trim(b.location) AS store,
  trim(b.vendor_name) AS vendor,
  COUNT(*) AS cnt,
  min(left(b.batch_date::text, 10)) AS first_date,
  max(left(b.batch_date::text, 10)) AS last_date,
  string_agg(DISTINCT coalesce(
    to_jsonb(b) ->> 'created_by',
    to_jsonb(b) ->> 'created_by_name',
    to_jsonb(b) ->> 'user_name',
    to_jsonb(b) ->> 'registered_by',
    to_jsonb(b) ->> 'staff_name',
    '?'
  ), ', ') AS entered_by
FROM public.inbound_batches b
WHERE left(b.batch_date::text, 10) >= '2026-10-01'
  AND coalesce(trim(b.vendor_name), '') NOT IN ('', '-', 'From HQ')
  AND NOT EXISTS (
    SELECT 1 FROM public.vendors v
    WHERE trim(b.vendor_name) IN (trim(v.code), trim(coalesce(v.name, '')), trim(coalesce(v.gps_name, '')))
  )
GROUP BY 1, 2, 3
UNION ALL
SELECT
  'B 최근 생성 거래처',
  NULL,
  trim(v.code) || ' | ' || trim(coalesce(v.name, '')),
  1,
  left(coalesce(to_jsonb(v) ->> 'created_at', ''), 10),
  NULL,
  coalesce(to_jsonb(v) ->> 'created_by', to_jsonb(v) ->> 'updated_by', '?')
FROM public.vendors v
WHERE v.id > (SELECT max(id) - 40 FROM public.vendors)
ORDER BY 1, 2, 4 DESC;
