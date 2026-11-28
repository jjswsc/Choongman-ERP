-- 적용: จิดาภา วงศ์เลิศ (MT029) @ CM The street 근태 보정
-- 영업 중 POS와 무관(attendance_logs). 가능하면 해당 직원 출퇴근 안 찍는 타이밍에 실행.
-- 사전: diagnose_jidapa_fix_preview_01_before.sql 결과 확인 후 Run.
BEGIN;

-- 1) 12일 강제퇴근(Mild): 매장 OT 06:00에 맞춤 · OT180/휴게90 유지 · 이름·코드 정리
UPDATE public.attendance_logs
SET
  log_at = TIMESTAMPTZ '2026-11-12 23:00:00+00', -- 방콕 13일 06:00
  name = 'จิดาภา วงศ์เลิศ',
  employee_code = 'MT029',
  early_min = 0,
  ot_min = 180,
  break_min = 90,
  status = '정상(승인)',
  approved = '승인완료'
WHERE id = 85101
  AND employee_id = 1405
  AND log_type = '퇴근';

-- 2) 13일 21:56 QR 퇴근(OT836) 삭제 — 열린 세션 강제 마감 오탐
DELETE FROM public.attendance_logs
WHERE id = 84016
  AND employee_id = 1405
  AND log_type = '퇴근'
  AND ot_min = 836;

-- 3) 스케줄 14일(22:00→08:00) 출근: 15일 01:32 → 14일 22:00
UPDATE public.attendance_logs
SET
  log_at = TIMESTAMPTZ '2026-11-14 15:00:00+00', -- 방콕 14일 22:00
  late_min = 0,
  status = '정상'
WHERE id = 84436
  AND employee_id = 1405
  AND log_type = '출근';

-- 4) 스케줄 15일(22:00→08:00) 출근: 16일 02:30 → 15일 22:00
UPDATE public.attendance_logs
SET
  log_at = TIMESTAMPTZ '2026-11-15 15:00:00+00', -- 방콕 15일 22:00
  late_min = 0,
  status = '정상'
WHERE id = 84800
  AND employee_id = 1405
  AND log_type = '출근';

COMMIT;

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('fix_jidapa_the_street_attendance_01_apply.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
