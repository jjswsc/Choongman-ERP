-- 5/6 환불 사고 빌의 변경 이력 — 누가·언제 빌을 취소/결제수정했는지 (조회 전용)
SELECT
  l.changed_at AT TIME ZONE 'Asia/Bangkok' AS changed_bkk,
  l.order_no,
  l.store_code,
  l.action_type,
  l.change_source,
  l.changed_by,
  l.changed_by_role,
  l.changed_by_employee_code,
  l.reason,
  l.changed_fields_json
FROM public.pos_order_audit_logs l
WHERE l.order_no IN (
  'CMFUTUREPARK-20261219-041',
  'CMFUTUREPARK-20261219-052',
  'CMFUTUREPARK-20261212-008',
  'CMTHESTREET-20261219-098'
)
ORDER BY l.order_no, l.changed_at
LIMIT 200;
