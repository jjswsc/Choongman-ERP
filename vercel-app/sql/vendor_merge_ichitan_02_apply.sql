-- ไอ แอม กรีนที (ไอ-001) → Ichitan (1062) 통합 적용
-- 01_preview 확인 후 실행. pos_orders 는 건드리지 않음(POS Realtime·자동인쇄 영향 없음).
-- 마스터 ไอ-001 은 메모 표시만 하고, 삭제는 vendor_cleanup_merged_02_delete.sql 에서 한다.
BEGIN;

CREATE TEMP TABLE vm ON COMMIT DROP AS
SELECT trim(o.code) AS old_code, trim(o.name) AS old_name, trim(n.code) AS code, trim(n.name) AS name
FROM public.vendors o
JOIN public.vendors n ON trim(n.code) = '1062'
WHERE trim(o.code) = 'ไอ-001';

DO $$ BEGIN
  IF (SELECT COUNT(*) FROM vm) <> 1 THEN
    RAISE EXCEPTION 'ไอ-001 또는 1062 거래처를 찾지 못했습니다';
  END IF;
END $$;

UPDATE public.stock_logs s SET vendor_target = vm.name
FROM vm WHERE s.log_type = 'Inbound' AND trim(s.vendor_target) = vm.old_name;

UPDATE public.inbound_batches b SET vendor_name = vm.name, vendor_code = vm.code
FROM vm
WHERE trim(coalesce(b.vendor_code, '')) = vm.old_code OR trim(coalesce(b.vendor_name, '')) = vm.old_name;

UPDATE public.bank_transactions t SET vendor_code = vm.code FROM vm WHERE trim(coalesce(t.vendor_code, '')) = vm.old_code;
UPDATE public.payable_transactions t SET vendor_code = vm.code FROM vm WHERE trim(coalesce(t.vendor_code, '')) = vm.old_code;
UPDATE public.petty_cash_transactions t SET vendor_code = vm.code FROM vm WHERE trim(coalesce(t.vendor_code, '')) = vm.old_code;

UPDATE public.items i SET vendor = vm.name FROM vm WHERE trim(coalesce(i.vendor, '')) = vm.old_name;

DELETE FROM public.item_vendors iv
USING vm
WHERE trim(coalesce(iv.vendor_code, '')) = vm.old_code
  AND EXISTS (SELECT 1 FROM public.item_vendors x WHERE x.item_code = iv.item_code AND trim(x.vendor_code) = vm.code);
UPDATE public.item_vendors iv SET vendor_code = vm.code FROM vm WHERE trim(coalesce(iv.vendor_code, '')) = vm.old_code;

UPDATE public.purchase_orders po SET vendor_code = vm.code FROM vm WHERE trim(coalesce(po.vendor_code, '')) = vm.old_code;

UPDATE public.vendors v SET memo = '[통합→' || vm.code || ' 2026-12] ' || coalesce(v.memo, '')
FROM vm WHERE trim(v.code) = vm.old_code AND coalesce(v.memo, '') NOT LIKE '[통합→%';

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('vendor_merge_ichitan_02_apply.sql')
    ON CONFLICT (file_name) DO UPDATE
    SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;

COMMIT;
