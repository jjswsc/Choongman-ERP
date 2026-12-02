-- 3/5 적용 — Fazia / CM Future Park 2026-12-02 마감 일정표 재오픈
-- ① 미리보기에서 plan_id·이름을 확인한 뒤 실행.
-- 다른 직원 행이 ①에 보이면 아래 employee_name 조건을 그 이름으로 바꾸거나
--   AND p.id IN (plan_id, ...) 로 제한하세요.
-- work_log_id는 유지(다시「ปิดงานวันนี้」하면 덮어씀).

UPDATE public.daily_plans p
SET
  status = 'planned',
  closed_at = NULL,
  updated_at = now()
WHERE p.plan_date = DATE '2026-12-02'
  AND p.status = 'closed'
  AND p.employee_name ILIKE '%Fazia%'
  AND (
    p.employee_store ILIKE '%Future Park%'
    OR p.store_name ILIKE '%Future Park%'
  );

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('reopen_futurepark_daily_plan_20261202_03_reopen.sql')
    ON CONFLICT (file_name) DO UPDATE
    SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
