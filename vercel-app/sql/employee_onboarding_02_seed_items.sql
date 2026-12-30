-- 신규 직원 교육·확인 기본 항목 (본사가 항목 설정에서 이후 수정)
-- 선행: employee_onboarding_01_tables.sql
-- 재실행 안전: item_code 충돌 시 이름·설명·정렬만 갱신하지 않고 건너뜀 (운영 수정 보호)
--
-- 실행: Supabase SQL Editor에서 이 파일만 전체 복사 → Run

BEGIN;

INSERT INTO public.employee_onboarding_items
  (item_code, track, phase, main_cat, name, description, required, use_flag, sort_order)
VALUES
  ('kitchen_train_hygiene', 'kitchen', 'train', '기본', '위생·복장', '손씻기·앞치마·모자·장신구 규정을 안내하고 착용을 확인합니다.', true, true, 10),
  ('kitchen_train_safety', 'kitchen', 'train', '기본', '칼·화기 안전', '칼 사용, 튀김·화구, 화상·베임 시 대응을 교육합니다.', true, true, 20),
  ('kitchen_train_station', 'kitchen', 'train', '기본', '담당 스테이션 위치', '식재료·도구·소스 위치와 본인 담당 구역을 안내합니다.', true, true, 30),
  ('kitchen_train_recipe', 'kitchen', 'train', '조리', '핵심 메뉴 레시피', '대표 메뉴의 분량·순서·화력을 시연하고 따라 하게 합니다.', true, true, 40),
  ('kitchen_train_plating', 'kitchen', 'train', '조리', '플레이팅', '그릇·양·고명을 기준 사진과 맞춰 담는 법을 교육합니다.', true, true, 50),
  ('kitchen_train_peak', 'kitchen', 'train', '운영', '피크 보조', '피크 때 보조 역할과 호출·전달 순서를 연습합니다.', true, true, 60),
  ('kitchen_train_close', 'kitchen', 'train', '운영', '마감 청소', '담당 구역 세척·보관·마감 체크를 교육합니다.', true, true, 70),
  ('kitchen_verify_solo', 'kitchen', 'verify', '확인', '핵심 메뉴 혼자 조리', '핵심 메뉴를 레시피대로 도움 없이 조리할 수 있는지 확인합니다.', true, true, 110),
  ('kitchen_verify_quality', 'kitchen', 'verify', '확인', '품질 합격', '맛·양·온도가 매장 기준에 맞는지 시식·확인합니다.', true, true, 120),
  ('kitchen_verify_hygiene', 'kitchen', 'verify', '확인', '위생 지적 없음', '근무 중 위생·안전을 지적 없이 지키는지 확인합니다.', true, true, 130),
  ('service_train_greet', 'service', 'train', '기본', '인사·착석', '입장 인사, 자리 안내, 메뉴판 전달을 교육합니다.', true, true, 10),
  ('service_train_menu', 'service', 'train', '기본', '메뉴 설명', '대표 메뉴·맵기·알레르기 안내를 교육합니다.', true, true, 20),
  ('service_train_pos', 'service', 'train', 'POS', 'POS 주문', '테이블·포장 주문 입력과 수정 방법을 교육합니다.', true, true, 30),
  ('service_train_serve', 'service', 'train', '홀', '서빙·리필', '음식 전달, 물·반찬 리필, 빈 그릇 정리를 교육합니다.', true, true, 40),
  ('service_train_pay', 'service', 'train', 'POS', '계산', '계산 요청 응대와 결제 확인을 교육합니다.', true, true, 50),
  ('service_train_pack', 'service', 'train', '홀', '포장·배달', '포장 누락 확인과 배달 전달을 교육합니다.', true, true, 60),
  ('service_train_hall', 'service', 'train', '홀', '홀 정리', '테이블 세팅·바닥·입구 정리를 교육합니다.', true, true, 70),
  ('service_train_complaint', 'service', 'train', '응대', '불만 1차 응대', '사과·경청 후 매니저 호출 기준을 교육합니다.', true, true, 80),
  ('service_verify_solo', 'service', 'verify', '확인', '입장부터 계산까지 혼자 응대', '손님 응대를 도움 없이 처음부터 계산까지 할 수 있는지 확인합니다.', true, true, 110),
  ('service_verify_pos', 'service', 'verify', '확인', 'POS 주문 실수 없음', 'POS 주문을 실수 없이 입력하는지 확인합니다.', true, true, 120),
  ('service_verify_peak', 'service', 'verify', '확인', '피크 기본 홀 운영', '피크 때 기본 홀 업무를 혼자 유지하는지 확인합니다.', true, true, 130)
ON CONFLICT (item_code) DO NOTHING;

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('employee_onboarding_02_seed_items.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;

COMMIT;
