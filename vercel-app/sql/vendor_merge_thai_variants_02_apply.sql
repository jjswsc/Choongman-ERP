-- 태국어 이름 변형·중복 코드 → 정식 거래처 코드 통합 적용
-- 01_preview 결과 확인 후 실행. pos_orders 는 건드리지 않음(POS Realtime·자동인쇄 영향 없음).
-- 중복 거래처 마스터(ม-001 등)는 지우지 않고 메모에 통합 표시만 한다.
-- 2026-12-10 23:11(방콕) 1차 적용됨(C.A.P. 패턴 좁히기 전 버전, Heng Charoen 은 restore SQL 로 복구). 재실행 불필요.
-- SQL Editor 가 CREATE TABLE 뒤에 ALTER TABLE … ENABLE RLS 를 덧붙이므로 적용 기록은 COMMIT 앞에 둔다.
BEGIN;

CREATE TEMP TABLE vm ON COMMIT DROP AS
SELECT x.pat, x.code, trim(v.name) AS name
FROM (VALUES
  ('%แบร์%', '1008'),
  ('%เฟรกเกต%', '1008'),
  ('%เฟรชเก็ต%', '1008'),
  ('%ซี%เอ%พี%อินเตอร์เทรด%', '1021'),
  ('%ลัคกี้%ฟิล%', '1024'),
  ('%ไตตั%คอม%', '1025'),
  ('%ซีพี%แอ็ก%ตร้า%', '1055'),
  ('ม-001', '1055'),
  ('%แอ็กโกร%', '1076')
) AS x(pat, code)
JOIN public.vendors v ON trim(v.code) = x.code;

UPDATE public.stock_logs s
SET vendor_target = vm.name
FROM vm
WHERE s.log_type = 'Inbound'
  AND trim(s.vendor_target) ILIKE vm.pat
  AND trim(s.vendor_target) NOT ILIKE '%lotus%'
  AND trim(s.vendor_target) <> vm.name;

UPDATE public.inbound_batches b
SET vendor_name = vm.name,
    vendor_code = vm.code
FROM vm
WHERE (trim(coalesce(b.vendor_name, '')) ILIKE vm.pat OR trim(coalesce(b.vendor_code, '')) ILIKE vm.pat)
  AND coalesce(b.vendor_name, '') NOT ILIKE '%lotus%';

UPDATE public.bank_transactions t
SET vendor_code = vm.code
FROM vm
WHERE trim(coalesce(t.vendor_code, '')) ILIKE vm.pat
  AND t.vendor_code NOT ILIKE '%lotus%';

UPDATE public.payable_transactions t
SET vendor_code = vm.code
FROM vm
WHERE trim(coalesce(t.vendor_code, '')) ILIKE vm.pat
  AND t.vendor_code NOT ILIKE '%lotus%';

UPDATE public.petty_cash_transactions t
SET vendor_code = vm.code
FROM vm
WHERE trim(coalesce(t.vendor_code, '')) ILIKE vm.pat
  AND t.vendor_code NOT ILIKE '%lotus%';

UPDATE public.items i
SET vendor = vm.name
FROM vm
WHERE trim(coalesce(i.vendor, '')) ILIKE vm.pat
  AND i.vendor NOT ILIKE '%lotus%'
  AND trim(i.vendor) <> vm.name;

DELETE FROM public.item_vendors iv
USING vm
WHERE trim(coalesce(iv.vendor_code, '')) ILIKE vm.pat
  AND EXISTS (
    SELECT 1 FROM public.item_vendors x
    WHERE x.item_code = iv.item_code AND trim(x.vendor_code) = vm.code
  );

UPDATE public.item_vendors iv
SET vendor_code = vm.code
FROM vm
WHERE trim(coalesce(iv.vendor_code, '')) ILIKE vm.pat;

UPDATE public.purchase_orders po
SET vendor_code = vm.code
FROM vm
WHERE trim(coalesce(po.vendor_code, '')) ILIKE vm.pat;

UPDATE public.vendors v
SET memo = '[통합→' || vm.code || ' 2026-12] ' || coalesce(v.memo, '')
FROM vm
WHERE (trim(v.code) ILIKE vm.pat OR trim(coalesce(v.name, '')) ILIKE vm.pat)
  AND trim(v.code) <> vm.code
  AND trim(v.code) NOT IN (SELECT code FROM vm)
  AND coalesce(v.name, '') NOT ILIKE '%lotus%'
  AND coalesce(v.memo, '') NOT LIKE '[통합→%';

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('vendor_merge_thai_variants_02_apply.sql')
    ON CONFLICT (file_name) DO UPDATE
    SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;

COMMIT;
