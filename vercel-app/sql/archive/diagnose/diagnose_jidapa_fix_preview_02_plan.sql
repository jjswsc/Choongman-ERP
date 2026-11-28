-- 미리보기: 보정 후 기대값 (실행 안 함 · 참고용 SELECT)
-- 실제 UPDATE/DELETE는 apply 파일에서만 합니다.
SELECT *
FROM (
  VALUES
    (83582::bigint, '출근'::text, '유지'::text, TIMESTAMPTZ '2026-11-12 16:58:10.803+07', NULL::numeric, NULL::numeric),
    (85101, '퇴근', '시각→06:00·이름정리 (OT180 유지)', TIMESTAMPTZ '2026-11-13 06:00:00+07', 180, 90),
    (84016, '퇴근', '삭제 (21:56 오탐 OT836)', NULL, NULL, NULL),
    (84436, '출근', '14일 22:00으로 보정', TIMESTAMPTZ '2026-11-14 22:00:00+07', 0, 0),
    (84800, '출근', '15일 22:00으로 보정', TIMESTAMPTZ '2026-11-15 22:00:00+07', 0, 0)
) AS p(id, log_type, action, new_log_at_bkk, ot_min, break_min);
