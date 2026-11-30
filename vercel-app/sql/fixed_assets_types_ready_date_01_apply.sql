-- 고정자산: 유형·사용개시일·내용연수(년) 표시용 컬럼
-- Supabase SQL Editor에서 실행 (재실행 안전)

ALTER TABLE IF EXISTS public.fixed_assets
  ADD COLUMN IF NOT EXISTS asset_type text NULL DEFAULT 'legacy_other',
  ADD COLUMN IF NOT EXISTS ready_to_use_date date NULL;

COMMENT ON COLUMN public.fixed_assets.asset_type IS
  'office_equipment|computer|office_furniture|legacy_other — 계정 매핑·기본 내용연수';
COMMENT ON COLUMN public.fixed_assets.ready_to_use_date IS
  '상각 시작일. NULL이면 acquisition_date 사용';

-- 기존 1490 자산은 legacy_other, 그 외 코드로 유형 추정
UPDATE public.fixed_assets
SET asset_type = CASE
  WHEN COALESCE(NULLIF(TRIM(asset_account_code), ''), '1490') = '1461' THEN 'office_equipment'
  WHEN COALESCE(NULLIF(TRIM(asset_account_code), ''), '1490') = '1462' THEN 'computer'
  WHEN COALESCE(NULLIF(TRIM(asset_account_code), ''), '1490') = '1463' THEN 'office_furniture'
  ELSE 'legacy_other'
END
WHERE asset_type IS NULL OR TRIM(asset_type) = '';

UPDATE public.fixed_assets
SET ready_to_use_date = acquisition_date
WHERE ready_to_use_date IS NULL AND acquisition_date IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_fixed_assets_asset_type
  ON public.fixed_assets (asset_type);

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('fixed_assets_types_ready_date_01_apply.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
