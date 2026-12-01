-- QR에 보이는 Korean 접두 대분류를 설정명과 맞춤
-- Korean Hot Pot → Hot Pot
-- Korean Meat Dishes → Meat Dishes
-- pos_orders 미변경 → Realtime 영수증 재인쇄 없음
-- 선행: pos_menus_strip_korean_main_prefix_01_preview.sql 결과 확인 후 Run

UPDATE public.pos_menus
SET category_main = CASE btrim(coalesce(category_main, ''))
  WHEN 'Korean Hot Pot' THEN 'Hot Pot'
  WHEN 'Korean Meat Dishes' THEN 'Meat Dishes'
  ELSE category_main
END
WHERE btrim(coalesce(category_main, '')) IN ('Korean Hot Pot', 'Korean Meat Dishes');

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('pos_menus_strip_korean_main_prefix_02_apply.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
