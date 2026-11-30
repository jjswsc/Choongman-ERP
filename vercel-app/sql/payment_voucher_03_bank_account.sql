-- PMV: 이체 시 대변에 쓸 매장 통장 계좌 저장
-- Supabase SQL Editor에서 이것만 복사 → Run

ALTER TABLE public.payment_vouchers
  ADD COLUMN IF NOT EXISTS bank_account_id bigint NULL,
  ADD COLUMN IF NOT EXISTS bank_account_label text NOT NULL DEFAULT '';

COMMENT ON COLUMN public.payment_vouchers.bank_account_id IS 'bank_accounts.id — โอนเงิน/เช็ค 대변 통장';
COMMENT ON COLUMN public.payment_vouchers.bank_account_label IS '표시용 은행·계좌명 (Cr 이름과 동일하게 유지)';

CREATE INDEX IF NOT EXISTS idx_payment_vouchers_bank_account_id
  ON public.payment_vouchers (bank_account_id)
  WHERE bank_account_id IS NOT NULL;

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('payment_voucher_03_bank_account.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
