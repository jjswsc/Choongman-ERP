-- 진단: จิดาภา วงศ์เลิศ @ CM The Street — 2026-11-12~16 출퇴근 로그
-- 미리보기 only (SELECT). 영업 중에도 안전.
SELECT
  al.id,
  al.employee_id,
  al.employee_code,
  al.name,
  al.store_name,
  al.log_type,
  al.log_at,
  (al.log_at AT TIME ZONE 'Asia/Bangkok') AS log_at_bangkok,
  ((al.log_at AT TIME ZONE 'Asia/Bangkok')::date) AS calendar_date_bkk,
  al.late_min,
  al.early_min,
  al.ot_min,
  al.break_min,
  al.status,
  al.approved,
  al.lat,
  al.lng
FROM public.attendance_logs al
WHERE al.name ILIKE '%จิดาภา%'
  AND al.store_name ILIKE '%The Street%'
  AND al.log_at >= TIMESTAMPTZ '2026-11-11 17:00:00+07'
  AND al.log_at <  TIMESTAMPTZ '2026-11-17 12:00:00+07'
ORDER BY al.log_at ASC;
