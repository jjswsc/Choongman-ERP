-- 2/5 조회만 — 마감 시 내일(2026-12-03)로 넘어간 이월(carry) 항목
-- source=carry 이고 ref_id가 오늘 마감 일정 항목 id인 것만. 변경 없음.

WITH closed_today AS (
  SELECT p.id AS plan_id, p.employee_id, p.employee_name
  FROM public.daily_plans p
  WHERE p.plan_date = DATE '2026-12-02'
    AND p.status = 'closed'
    AND (
      p.employee_store ILIKE '%Future Park%'
      OR p.store_name ILIKE '%Future Park%'
      OR p.employee_name ILIKE '%Fazia%'
    )
),
today_items AS (
  SELECT i.id AS item_id, i.plan_id, i.title, i.source, i.status
  FROM public.daily_plan_items i
  JOIN closed_today c ON c.plan_id = i.plan_id
  WHERE i.source IN ('hq_task', 'carry')
    AND i.status IN ('todo', 'doing')
)
SELECT
  np.id AS tomorrow_plan_id,
  np.plan_date AS tomorrow_date,
  np.employee_id,
  np.employee_name,
  ci.id AS carry_item_id,
  ci.ref_id AS from_item_id,
  ci.title,
  ci.status,
  ci.created_at AT TIME ZONE 'Asia/Bangkok' AS created_at_bkk
FROM public.daily_plans np
JOIN closed_today c ON c.employee_id = np.employee_id
JOIN public.daily_plan_items ci ON ci.plan_id = np.id
JOIN today_items t ON t.item_id::text = ci.ref_id
WHERE np.plan_date = DATE '2026-12-03'
  AND ci.source = 'carry'
ORDER BY np.employee_name, ci.id;
