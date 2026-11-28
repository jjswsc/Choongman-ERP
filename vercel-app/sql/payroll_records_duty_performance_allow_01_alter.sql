-- 급여 기록: 일정표 성과수당(duty_performance_allow) 컬럼
-- 적용: Supabase SQL Editor → 이 파일만 복사 → Run (재실행 안전)
-- payroll_records 만 변경. pos_orders 아님. POS Realtime 인쇄와 무관.
-- 연동 스위치(payroll_duty_score_enabled)는 system_settings — 기본 OFF.

ALTER TABLE public.payroll_records
  ADD COLUMN IF NOT EXISTS duty_performance_allow numeric(12, 2) DEFAULT 0;

UPDATE public.payroll_records
SET duty_performance_allow = 0
WHERE duty_performance_allow IS NULL;

COMMENT ON COLUMN public.payroll_records.duty_performance_allow IS
  '직급별 일정표 월 점수·등급 기반 성과수당. 급여 규칙에서 연동 ON일 때만 계산·지급.';

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('payroll_records_duty_performance_allow_01_alter.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
