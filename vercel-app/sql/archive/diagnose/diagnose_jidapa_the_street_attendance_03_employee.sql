-- 진단: 직원 마스터 (로그인/조회 실패 원인 확인용)
SELECT
  e.id,
  e.employee_code,
  e.name,
  e.store,
  e.role,
  e.pin IS NOT NULL AS has_pin
FROM public.employees e
WHERE e.name ILIKE '%จิดาภา%'
  AND e.store ILIKE '%Street%'
ORDER BY e.id;
