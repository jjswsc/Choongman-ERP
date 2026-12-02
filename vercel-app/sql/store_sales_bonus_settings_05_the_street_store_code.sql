-- CM The Street 표기를 ERP 매장명(CM The street)에 맞춤
-- 적용: Supabase SQL Editor → 이 파일만 복사 → Run
-- 선행: store_sales_bonus_settings_01_table.sql
--
-- 시드·수동 저장이 'CM The Street'로 들어가고 직원/매출은 'CM The street'인 경우
-- 조회 시 구간이 비어 보너스 0으로 나오던 문제를 정리합니다.
-- 코드 쪽에서도 대소문자 무시 매칭을 하지만, DB 키를 통일해 두는 것이 안전합니다.

-- 1) street 행이 없을 때만 Street → street 로 이름 변경
UPDATE public.store_sales_bonus_settings
SET store_code = 'CM The street',
    updated_at = now()
WHERE store_code = 'CM The Street'
  AND NOT EXISTS (
    SELECT 1
    FROM public.store_sales_bonus_settings s2
    WHERE s2.store_code = 'CM The street'
  );

-- 2) 둘 다 있으면 Street 행 삭제(street 설정을 유지)
DELETE FROM public.store_sales_bonus_settings
WHERE store_code = 'CM The Street'
  AND EXISTS (
    SELECT 1
    FROM public.store_sales_bonus_settings s2
    WHERE s2.store_code = 'CM The street'
  );

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('store_sales_bonus_settings_05_the_street_store_code.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
