-- 생일 쿠폰(CMHBDCOUPON) 정의와 아직 쓰지 않은 발급분의 유효기간을 2027-12-31까지 연장
BEGIN;

UPDATE public.pos_coupons
SET valid_to = '2027-12-31',
    updated_at = now()
WHERE code = 'CMHBDCOUPON'
  AND valid_to < '2027-12-31';

UPDATE public.member_coupon_issues
SET expires_at = '2027-12-31 23:59:59'
WHERE coupon_code = 'CMHBDCOUPON'
  AND status = 'issued'
  AND expires_at < '2027-12-31 23:59:59';

DO $$ BEGIN
 IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
 INSERT INTO public.sql_applied_log (file_name) VALUES ('member_birthday_coupon_extend_02_apply.sql')
 ON CONFLICT (file_name) DO UPDATE
 SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
 END IF;
END $$;

COMMIT;
