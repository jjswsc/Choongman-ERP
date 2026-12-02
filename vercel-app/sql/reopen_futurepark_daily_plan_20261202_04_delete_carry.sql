-- 4/5 적용 — 오늘 마감으로 내일(2026-12-03)에 생긴 carry 항목 삭제
-- ③ 재오픈 후 실행. ② 미리보기에 행이 없으면 건너뛰어도 됨(루틴만이면 carry=0).

WITH today_plans AS (
  SELECT p.id AS plan_id, p.employee_id
  FROM public.daily_plans p
  WHERE p.plan_date = DATE '2026-12-02'
    AND p.employee_name ILIKE '%Fazia%'
    AND (
      p.employee_store ILIKE '%Future Park%'
      OR p.store_name ILIKE '%Future Park%'
    )
),
today_items AS (
  SELECT i.id AS item_id
  FROM public.daily_plan_items i
  JOIN today_plans c ON c.plan_id = i.plan_id
  WHERE i.source IN ('hq_task', 'carry')
    AND i.status IN ('todo', 'doing')
),
to_delete AS (
  SELECT ci.id
  FROM public.daily_plans np
  JOIN today_plans c ON c.employee_id = np.employee_id
  JOIN public.daily_plan_items ci ON ci.plan_id = np.id
  JOIN today_items t ON t.item_id::text = ci.ref_id
  WHERE np.plan_date = DATE '2026-12-03'
    AND ci.source = 'carry'
)
DELETE FROM public.daily_plan_items i
WHERE i.id IN (SELECT id FROM to_delete);

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('reopen_futurepark_daily_plan_20261202_04_delete_carry.sql')
    ON CONFLICT (file_name) DO UPDATE
    SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
