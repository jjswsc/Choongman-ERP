-- มอร์แดนบรีท 회계 수수료 2건(Huamak·Seacon 각 6,760): purchase_payment → expense + 5471 Accounting fees
-- bank_transactions 만 수정, pos_orders 무관. 대상이 2건이 아니면 전체 취소.
BEGIN;

DO $$
DECLARE
  n int;
BEGIN
  SELECT count(*) INTO n FROM public.bank_transactions
  WHERE category = 'purchase_payment' AND id IN (16296, 16245);
  IF n <> 2 THEN
    RAISE EXCEPTION '대상 건수 불일치: %건 (예상 2건)', n;
  END IF;

  UPDATE public.bank_transactions SET category = 'expense', account_subject_id = 15984
  WHERE id IN (16296, 16245);

  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('pl_reclass_no_inbound_04_fee_apply.sql')
    ON CONFLICT (file_name) DO UPDATE
    SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;

COMMIT;
