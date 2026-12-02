-- 1/5 조회만 — CM Future Park 2026-12-02 마감(ปิดแล้ว) 일정표 확인
-- Fazia가 14:00경 「ปิดงานวันนี้」를 잘못 눌러 미완료인데 마감·이월된 건 복구 전 미리보기.
-- 영업 중 SELECT만. 변경 없음.

SELECT
  p.id AS plan_id,
  p.plan_date,
  p.employee_id,
  p.employee_name,
  p.employee_store,
  p.role_scope,
  p.position,
  p.store_name,
  p.status,
  p.published_at,
  p.closed_at AT TIME ZONE 'Asia/Bangkok' AS closed_at_bkk,
  p.est_total,
  p.actual_total,
  p.work_log_id,
  (
    SELECT count(*)::int
    FROM public.daily_plan_items i
    WHERE i.plan_id = p.id
  ) AS item_total,
  (
    SELECT count(*)::int
    FROM public.daily_plan_items i
    WHERE i.plan_id = p.id
      AND i.status IN ('done', 'awaiting_verify', 'verified')
  ) AS item_done,
  (
    SELECT count(*)::int
    FROM public.daily_plan_items i
    WHERE i.plan_id = p.id
      AND i.status IN ('todo', 'doing')
      AND i.source IN ('hq_task', 'carry')
  ) AS carry_candidates
FROM public.daily_plans p
WHERE p.plan_date = DATE '2026-12-02'
  AND p.status = 'closed'
  AND (
    p.employee_store ILIKE '%Future Park%'
    OR p.store_name ILIKE '%Future Park%'
    OR p.employee_name ILIKE '%Fazia%'
  )
ORDER BY p.closed_at DESC NULLS LAST, p.employee_name;
