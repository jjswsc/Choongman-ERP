-- Union Mall 입고 5건(71줄)의 「Polar Bear Mission Co.,Ltd」(마침표 없음) → 거래처 마스터 표기로 통일
-- pos_orders 는 건드리지 않음. 영업 중 실행 가능.
BEGIN;

UPDATE public.inbound_batches
SET vendor_name = 'Polar Bear Mission Co.,Ltd.',
    vendor_code = coalesce(nullif(trim(vendor_code), ''), '1008')
WHERE trim(vendor_name) = 'Polar Bear Mission Co.,Ltd';

UPDATE public.stock_logs
SET vendor_target = 'Polar Bear Mission Co.,Ltd.'
WHERE trim(vendor_target) = 'Polar Bear Mission Co.,Ltd';

COMMIT;

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('vendor_name_variants_polar_bear_02_apply.sql')
    ON CONFLICT (file_name) DO UPDATE
    SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
