-- 매출 보너스 독립 배치 (급여 payroll_records.sales_bonus 와 분리)
-- Supabase SQL Editor에서 이것만 복사 → Run
-- pos_orders 등 Realtime 구독 테이블은 건드리지 않음 → 영업 중 실행 가능

CREATE TABLE IF NOT EXISTS public.sales_bonus_batches (
  id bigserial PRIMARY KEY,
  company_key text NOT NULL DEFAULT '',
  store_code text NOT NULL,
  sales_month text NOT NULL,
  pay_date date NOT NULL,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'approved', 'paid', 'void')),
  sales_total numeric(14, 2) NOT NULL DEFAULT 0,
  total_bonus numeric(14, 2) NOT NULL DEFAULT 0,
  accrual_posted_at timestamptz NULL,
  paid_at timestamptz NULL,
  bank_account_id bigint NULL,
  notes text NULL,
  created_by text NULL,
  updated_by text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_bonus_batches_month_chk CHECK (sales_month ~ '^\d{4}-\d{2}$')
);

CREATE UNIQUE INDEX IF NOT EXISTS sales_bonus_batches_store_month_active_uidx
  ON public.sales_bonus_batches (store_code, sales_month)
  WHERE status <> 'void';

CREATE INDEX IF NOT EXISTS sales_bonus_batches_pay_date_idx
  ON public.sales_bonus_batches (pay_date);

CREATE INDEX IF NOT EXISTS sales_bonus_batches_status_idx
  ON public.sales_bonus_batches (status);

COMMENT ON TABLE public.sales_bonus_batches IS
  '매출 보너스 배치. 달력월 매출 기준 계산·승인·월말 발생·익월 지급. 급여 확정분과 분리.';

COMMENT ON COLUMN public.sales_bonus_batches.sales_month IS '매출 집계 월 YYYY-MM (1일~말일)';
COMMENT ON COLUMN public.sales_bonus_batches.pay_date IS '실지급일 (보통 익월 5일)';

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('sales_bonus_batches_01_table.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
