-- 검증: 적용 후 로그 (SELECT only)
SELECT
  al.id,
  al.employee_code,
  al.name,
  al.log_type,
  (al.log_at AT TIME ZONE 'Asia/Bangkok') AS log_at_bkk,
  al.late_min,
  al.early_min,
  al.ot_min,
  al.break_min,
  al.status,
  al.approved
FROM public.attendance_logs al
WHERE al.employee_id = 1405
  AND al.store_name ILIKE '%The Street%'
  AND al.log_at >= TIMESTAMPTZ '2026-11-11 17:00:00+07'
  AND al.log_at <  TIMESTAMPTZ '2026-11-17 12:00:00+07'
ORDER BY al.log_at ASC, al.id ASC;
