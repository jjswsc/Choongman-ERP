-- 마라시 거래처 코드 통합 적용: 1067(Miss Marasri Saeyang)·ม-002(มารศรี แซ่ย่าง) → 1030(Sweet potato noodles)
-- 01_preview 건수 확인 후 실행. pos_orders 는 건드리지 않음(POS Realtime·자동인쇄 영향 없음).
-- 거래처 마스터(1067·ม-002)는 지우지 않고 메모에 통합 표시만 한다. 정리 후 관리 화면에서 삭제 가능.
BEGIN;

UPDATE public.bank_transactions
SET vendor_code = '1030'
WHERE trim(coalesce(vendor_code, '')) IN ('1067', 'ม-002');

UPDATE public.payable_transactions
SET vendor_code = '1030'
WHERE trim(coalesce(vendor_code, '')) IN ('1067', 'ม-002');

UPDATE public.petty_cash_transactions
SET vendor_code = '1030'
WHERE trim(coalesce(vendor_code, '')) IN ('1067', 'ม-002');

UPDATE public.inbound_batches
SET vendor_code = '1030',
    vendor_name = 'Sweet potato noodles'
WHERE trim(coalesce(vendor_code, '')) IN ('1067', 'ม-002')
   OR trim(coalesce(vendor_name, '')) IN ('Miss Marasri Saeyang', 'มารศรี แซ่ย่าง');

UPDATE public.stock_logs
SET vendor_target = 'Sweet potato noodles'
WHERE log_type = 'Inbound'
  AND trim(coalesce(vendor_target, '')) IN ('1067', 'ม-002', 'Miss Marasri Saeyang', 'มารศรี แซ่ย่าง');

UPDATE public.items
SET vendor = coalesce(
  (SELECT i2.vendor FROM public.items i2
   WHERE trim(coalesce(i2.vendor, '')) IN ('1030', 'Sweet potato noodles')
   LIMIT 1),
  '1030'
)
WHERE trim(coalesce(vendor, '')) IN ('1067', 'ม-002', 'Miss Marasri Saeyang', 'มารศรี แซ่ย่าง');

DELETE FROM public.item_vendors iv
WHERE trim(coalesce(iv.vendor_code, '')) IN ('1067', 'ม-002')
  AND EXISTS (
    SELECT 1 FROM public.item_vendors x
    WHERE x.item_code = iv.item_code AND trim(x.vendor_code) = '1030'
  );

UPDATE public.item_vendors
SET vendor_code = '1030'
WHERE trim(coalesce(vendor_code, '')) IN ('1067', 'ม-002');

UPDATE public.purchase_orders
SET vendor_code = '1030'
WHERE trim(coalesce(vendor_code, '')) IN ('1067', 'ม-002');

UPDATE public.vendors
SET memo = '[통합→1030 Sweet potato noodles 2026-12] ' || coalesce(memo, '')
WHERE trim(code) IN ('1067', 'ม-002')
  AND coalesce(memo, '') NOT LIKE '[통합→1030%';

COMMIT;

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('vendor_merge_marasri_02_apply.sql')
    ON CONFLICT (file_name) DO UPDATE
    SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
