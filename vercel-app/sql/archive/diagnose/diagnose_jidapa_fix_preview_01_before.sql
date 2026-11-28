-- 미리보기: จิดาภา 보정 대상 현재값 (SELECT only)
-- 적용 전 반드시 이 결과와 대조하세요.
SELECT
  al.id,
  al.employee_id,
  al.employee_code,
  al.name,
  al.log_type,
  (al.log_at AT TIME ZONE 'Asia/Bangkok') AS log_at_bkk,
  al.late_min,
  al.early_min,
  al.ot_min,
  al.break_min,
  al.status,
  al.approved,
  al.lat
FROM public.attendance_logs al
WHERE al.id IN (83582, 85101, 84016, 84436, 84437, 84450, 84471, 84800, 84801, 84813, 84824)
ORDER BY al.log_at ASC, al.id ASC;
