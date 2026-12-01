-- 적용 후 검증: Korean Hot Pot / Korean Meat Dishes 잔여 건수 (0이어야 함)
-- 조회 전용 → Run 1회

SELECT
  btrim(coalesce(category_main, '')) AS category_main,
  count(*)::int AS menu_count
FROM public.pos_menus
WHERE btrim(coalesce(category_main, '')) IN (
  'Korean Hot Pot',
  'Korean Meat Dishes',
  'Hot Pot',
  'Meat Dishes'
)
GROUP BY 1
ORDER BY 1;
