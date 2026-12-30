-- 신규 직원 교육·확인 테이블 (주방/서비스)
-- pos_orders 등 Realtime 구독 테이블은 건드리지 않음 → 영업 중 실행 가능
-- 실행 후 employee_onboarding_02_seed_items.sql 을 따로 Run
--
-- 실행: Supabase SQL Editor에서 이 파일만 전체 복사 → Run

BEGIN;

CREATE TABLE IF NOT EXISTS public.employee_onboarding_items (
  id BIGSERIAL PRIMARY KEY,
  item_code TEXT NOT NULL,
  track TEXT NOT NULL CHECK (track IN ('kitchen', 'service')),
  phase TEXT NOT NULL CHECK (phase IN ('train', 'verify')),
  main_cat TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  required BOOLEAN NOT NULL DEFAULT true,
  use_flag BOOLEAN NOT NULL DEFAULT true,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT employee_onboarding_items_code_key UNIQUE (item_code)
);

CREATE INDEX IF NOT EXISTS idx_employee_onboarding_items_track_phase
  ON public.employee_onboarding_items (track, phase, sort_order);

CREATE TABLE IF NOT EXISTS public.employee_onboarding_cases (
  id BIGSERIAL PRIMARY KEY,
  employee_id BIGINT NOT NULL,
  store TEXT NOT NULL DEFAULT '',
  employee_name TEXT NOT NULL DEFAULT '',
  track TEXT NOT NULL CHECK (track IN ('kitchen', 'service')),
  status TEXT NOT NULL DEFAULT 'in_training'
    CHECK (status IN ('in_training', 'pending_verify', 'retraining', 'passed')),
  coach_name TEXT NOT NULL DEFAULT '',
  memo TEXT NOT NULL DEFAULT '',
  started_at TIMESTAMPTZ,
  train_completed_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  verified_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT employee_onboarding_cases_employee_key UNIQUE (employee_id)
);

CREATE INDEX IF NOT EXISTS idx_employee_onboarding_cases_store
  ON public.employee_onboarding_cases (store);
CREATE INDEX IF NOT EXISTS idx_employee_onboarding_cases_status
  ON public.employee_onboarding_cases (status);

CREATE TABLE IF NOT EXISTS public.employee_onboarding_checks (
  id BIGSERIAL PRIMARY KEY,
  case_id BIGINT NOT NULL REFERENCES public.employee_onboarding_cases (id) ON DELETE CASCADE,
  item_id BIGINT NOT NULL REFERENCES public.employee_onboarding_items (id),
  result TEXT NOT NULL DEFAULT 'todo'
    CHECK (result IN ('todo', 'done', 'na', 'fail')),
  checked_by TEXT NOT NULL DEFAULT '',
  checked_at TIMESTAMPTZ,
  memo TEXT NOT NULL DEFAULT '',
  CONSTRAINT employee_onboarding_checks_case_item_key UNIQUE (case_id, item_id)
);

CREATE INDEX IF NOT EXISTS idx_employee_onboarding_checks_case
  ON public.employee_onboarding_checks (case_id);

COMMENT ON TABLE public.employee_onboarding_items IS '신규 직원 교육·확인 항목 (본사 설정)';
COMMENT ON TABLE public.employee_onboarding_cases IS '직원별 온보딩 진행 1건';
COMMENT ON TABLE public.employee_onboarding_checks IS '온보딩 항목별 체크 결과';

ALTER TABLE public.employee_onboarding_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_onboarding_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_onboarding_checks ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('employee_onboarding_01_tables.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;

COMMIT;
