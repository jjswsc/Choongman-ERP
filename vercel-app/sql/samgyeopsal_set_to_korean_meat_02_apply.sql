-- 2/2 적용 — K041 Samgyeopsal Pork Belly Set → Korean Meat Dishes
-- 영업 중 POS 켜진 상태에서도 가능(pos_orders UPDATE 없음). 카테고리만 변경.
-- 미리보기: samgyeopsal_set_to_korean_meat_01_preview.sql
-- 이것만 복사 → Run.

UPDATE public.pos_menus
SET
  category_main = 'Korean Meat Dishes',
  category = 'Korean Meat Dishes'
WHERE code = 'K041'
  AND name ILIKE 'Samgyeopsal Pork Belly Set%'
  AND (
    COALESCE(category_main, '') IS DISTINCT FROM 'Korean Meat Dishes'
    OR COALESCE(category, '') IS DISTINCT FROM 'Korean Meat Dishes'
  );

SELECT
  id,
  code,
  name,
  price,
  category_main,
  category,
  is_active
FROM public.pos_menus
WHERE code = 'K041';

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('samgyeopsal_set_to_korean_meat_02_apply.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
