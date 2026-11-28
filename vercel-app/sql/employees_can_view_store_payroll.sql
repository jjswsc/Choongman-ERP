-- Omni: 점주가 매장 매니저별 「급여 조회」를 허용할 때 쓰는 직원 플래그
-- (기본 false — 점주/본사가 켠 매니저만 급여 메뉴·API 접근)
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS can_view_store_payroll boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.employees.can_view_store_payroll IS
  'Omni 매장 매니저 급여 조회 허용. 점주·본사가 지정. 기본 false.';

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('employees_can_view_store_payroll.sql')
    ON CONFLICT (file_name) DO UPDATE
    SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
