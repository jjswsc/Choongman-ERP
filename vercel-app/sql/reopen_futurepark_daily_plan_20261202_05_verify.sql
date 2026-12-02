-- 5/5 조회만 — 재오픈 후 일정표 상태(status=planned, closed_at NULL이어야 함)

SELECT
  p.id AS plan_id,
  p.plan_date,
  p.employee_name,
  p.employee_store,
  p.status,
  p.closed_at,
  (
    SELECT count(*)::int FROM public.daily_plan_items i WHERE i.plan_id = p.id
  ) AS item_total,
  (
    SELECT count(*)::int
    FROM public.daily_plan_items i
    WHERE i.plan_id = p.id AND i.status IN ('todo', 'doing')
  ) AS still_open
FROM public.daily_plans p
WHERE p.plan_date = DATE '2026-12-02'
  AND p.employee_name ILIKE '%Fazia%'
  AND (
    p.employee_store ILIKE '%Future Park%'
    OR p.store_name ILIKE '%Future Park%'
  )
ORDER BY p.employee_name;
