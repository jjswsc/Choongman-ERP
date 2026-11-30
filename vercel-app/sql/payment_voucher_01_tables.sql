-- Payment Voucher (ใบสำคัญจ่าย) — PMV 테이블·라인·분개표시·지출 발생 연결
-- Supabase SQL Editor에서 실행 (재실행 안전)

CREATE TABLE IF NOT EXISTS public.payment_vouchers (
  id bigserial PRIMARY KEY,
  voucher_no text NOT NULL,
  payment_date date NOT NULL,
  payee_name text NOT NULL DEFAULT '',
  payee_code text NOT NULL DEFAULT '',
  store_name text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  payment_method text NOT NULL DEFAULT 'transfer'
    CHECK (payment_method IN ('cash', 'transfer', 'cheque')),
  net_amount numeric(18, 2) NOT NULL DEFAULT 0,
  company_name text NOT NULL DEFAULT '',
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payment_vouchers_voucher_no_uq UNIQUE (voucher_no)
);

CREATE INDEX IF NOT EXISTS idx_payment_vouchers_payment_date
  ON public.payment_vouchers (payment_date DESC);
CREATE INDEX IF NOT EXISTS idx_payment_vouchers_payee_name
  ON public.payment_vouchers (payee_name);
CREATE INDEX IF NOT EXISTS idx_payment_vouchers_store_name
  ON public.payment_vouchers (store_name);

COMMENT ON TABLE public.payment_vouchers IS 'ใบสำคัญจ่าย (PMV) — 지출 선택 건으로 생성한 지급 전표';
COMMENT ON COLUMN public.payment_vouchers.voucher_no IS 'PMVyyyymmNNNN';
COMMENT ON COLUMN public.payment_vouchers.net_amount IS '실지급 합계 (금액 − 원천징수)';

CREATE TABLE IF NOT EXISTS public.payment_voucher_lines (
  id bigserial PRIMARY KEY,
  voucher_id bigint NOT NULL REFERENCES public.payment_vouchers(id) ON DELETE CASCADE,
  expense_accrual_id bigint NOT NULL,
  source_document_no text NOT NULL DEFAULT '',
  account_code text NOT NULL DEFAULT '',
  account_name text NOT NULL DEFAULT '',
  amount numeric(18, 2) NOT NULL DEFAULT 0,
  vat_amount numeric(18, 2) NOT NULL DEFAULT 0,
  wht_amount numeric(18, 2) NOT NULL DEFAULT 0,
  net_pay_amount numeric(18, 2) NOT NULL DEFAULT 0,
  line_memo text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  CONSTRAINT payment_voucher_lines_accrual_uq UNIQUE (expense_accrual_id)
);

CREATE INDEX IF NOT EXISTS idx_payment_voucher_lines_voucher
  ON public.payment_voucher_lines (voucher_id, sort_order);

COMMENT ON TABLE public.payment_voucher_lines IS 'PMV 원천 지출 항목(줄별 금액·VAT·WHT)';
COMMENT ON COLUMN public.payment_voucher_lines.expense_accrual_id IS 'expense_accruals.id — unique로 중복 PMV 방지';

CREATE TABLE IF NOT EXISTS public.payment_voucher_gl_lines (
  id bigserial PRIMARY KEY,
  voucher_id bigint NOT NULL REFERENCES public.payment_vouchers(id) ON DELETE CASCADE,
  account_code text NOT NULL DEFAULT '',
  account_name text NOT NULL DEFAULT '',
  dr numeric(18, 2) NOT NULL DEFAULT 0,
  cr numeric(18, 2) NOT NULL DEFAULT 0,
  sort_order integer NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_payment_voucher_gl_lines_voucher
  ON public.payment_voucher_gl_lines (voucher_id, sort_order);

COMMENT ON TABLE public.payment_voucher_gl_lines IS 'PMV 표시용 Dr/Cr (승인 journal과 별도 문서 레이어)';

ALTER TABLE public.expense_accruals
  ADD COLUMN IF NOT EXISTS payment_voucher_id bigint;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'expense_accruals_payment_voucher_id_fkey'
  ) THEN
    ALTER TABLE public.expense_accruals
      ADD CONSTRAINT expense_accruals_payment_voucher_id_fkey
      FOREIGN KEY (payment_voucher_id) REFERENCES public.payment_vouchers(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_expense_accruals_payment_voucher_id
  ON public.expense_accruals (payment_voucher_id)
  WHERE payment_voucher_id IS NOT NULL;

COMMENT ON COLUMN public.expense_accruals.payment_voucher_id IS '연결된 ใบสำคัญจ่าย (PMV). 있으면면 재생성 불가';

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('payment_voucher_01_tables.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
