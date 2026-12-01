-- QR 손님 홈에 "Korean Hot Pot" / "Korean Meat Dishes"가 남는 원인 미리보기
-- 대분류·카테고리 설정(system_settings)만 Hot Pot / Meat Dishes로 바뀌고
-- pos_menus.category_main 은 옛 이름이 남은 경우. 조회 전용 → Run 1회

SELECT
  btrim(coalesce(category_main, '')) AS category_main,
  btrim(coalesce(category, '')) AS category,
  coalesce(is_active, false) AS is_active,
  coalesce(sell_hall, false) AS sell_hall,
  count(*)::int AS menu_count
FROM public.pos_menus
WHERE btrim(coalesce(category_main, '')) IN ('Korean Hot Pot', 'Korean Meat Dishes')
GROUP BY 1, 2, 3, 4
ORDER BY 1, 2, 3 DESC, 4 DESC;
