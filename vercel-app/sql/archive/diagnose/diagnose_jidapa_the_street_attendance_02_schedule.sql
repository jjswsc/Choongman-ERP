-- 진단: จิดาภา วงศ์เลิศ @ CM The Street — 같은 기간 스케줄
SELECT
  s.id,
  s.employee_id,
  s.name,
  s.store_name,
  s.schedule_date,
  s.plan_in,
  s.plan_out,
  s.break_start,
  s.break_end,
  s.plan_in_prev_day
FROM public.schedules s
WHERE s.name ILIKE '%จิดาภา%'
  AND s.store_name ILIKE '%The Street%'
  AND s.schedule_date >= DATE '2026-11-11'
  AND s.schedule_date <= DATE '2026-11-17'
ORDER BY s.schedule_date ASC;
