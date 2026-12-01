-- 매출 보너스 배치 직원 라인
-- Supabase SQL Editor에서 이것만 복사 → Run

CREATE TABLE IF NOT EXISTS public.sales_bonus_lines (
  id bigserial PRIMARY KEY,
  batch_id bigint NOT NULL REFERENCES public.sales_bonus_batches(id) ON DELETE CASCADE,
  employee_id bigint NULL,
  employee_code text NULL,
  employee_name text NOT NULL,
  store_code text NOT NULL,
  role text NULL,
  base_amount numeric(12, 2) NOT NULL DEFAULT 0,
  multiplier numeric(8, 4) NOT NULL DEFAULT 1,
  role_amount numeric(12, 2) NOT NULL DEFAULT 0,
  absence_days numeric(8, 2) NOT NULL DEFAULT 0,
  penalty_pct numeric(8, 4) NOT NULL DEFAULT 0,
  penalty_amount numeric(12, 2) NOT NULL DEFAULT 0,
  final_amount numeric(12, 2) NOT NULL DEFAULT 0,
  edited_amount numeric(12, 2) NULL,
  explain_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  expense_accrual_id bigint NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sales_bonus_lines_batch_idx
  ON public.sales_bonus_lines (batch_id);

CREATE UNIQUE INDEX IF NOT EXISTS sales_bonus_lines_batch_emp_uidx
  ON public.sales_bonus_lines (batch_id, employee_id)
  WHERE employee_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS sales_bonus_lines_accrual_idx
  ON public.sales_bonus_lines (expense_accrual_id)
  WHERE expense_accrual_id IS NOT NULL;

COMMENT ON TABLE public.sales_bonus_lines IS
  '매출 보너스 직원별 금액. edited_amount가 있으면 지급·발생에 그 값을 사용.';

COMMENT ON COLUMN public.sales_bonus_lines.edited_amount IS '수동 조정액. NULL이면 final_amount 사용.';

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('sales_bonus_batches_02_lines.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
