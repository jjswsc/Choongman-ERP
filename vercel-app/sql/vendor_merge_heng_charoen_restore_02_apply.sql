-- Heng Charoen Intertrade 오통합 되돌리기: 1021 → 'บริษัท เฮงเจริญอินเตอร์เทรด จำกัด' (통합 전 값)
-- 01_preview 에서 통장 1건 + 미지급 2건 확인 후 실행. 대상 건수가 다르면 전체 취소된다.
BEGIN;

DO $$
DECLARE
  n_bank int;
  n_pay int;
BEGIN
  SELECT count(*) INTO n_bank FROM public.bank_transactions
  WHERE id = 18459 AND trim(vendor_code) = '1021';

  SELECT count(*) INTO n_pay FROM public.payable_transactions
  WHERE trim(vendor_code) = '1021' AND abs(amount) = 22363 AND trans_date LIKE '2026-11%';

  IF n_bank <> 1 OR n_pay <> 2 THEN
    RAISE EXCEPTION '대상 건수 불일치: bank=%, payable=% (예상 1, 2)', n_bank, n_pay;
  END IF;

  UPDATE public.bank_transactions
  SET vendor_code = 'บริษัท เฮงเจริญอินเตอร์เทรด จำกัด'
  WHERE id = 18459 AND trim(vendor_code) = '1021';

  UPDATE public.payable_transactions
  SET vendor_code = 'บริษัท เฮงเจริญอินเตอร์เทรด จำกัด'
  WHERE trim(vendor_code) = '1021' AND abs(amount) = 22363 AND trans_date LIKE '2026-11%';

  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('vendor_merge_heng_charoen_restore_02_apply.sql')
    ON CONFLICT (file_name) DO UPDATE
    SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;

COMMIT;
