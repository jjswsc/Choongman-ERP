-- 1/2 조회만 — Samgyeopsal Pork Belly Set(K041) 카테고리 + 같은 페이지 후보
-- 이것만 복사 → Run. UPDATE 없음.
-- 목적: The Street 요청 — เมนูสามชั้น을 Korean Meat Dishes 단품·콤보와 같은 탭으로.

SELECT
  m.id,
  m.code,
  m.name,
  m.price,
  m.category_main,
  m.category,
  m.is_active,
  (
    SELECT string_agg(s.store_code, ', ' ORDER BY s.store_code)
    FROM public.pos_menu_store_scopes s
    WHERE s.menu_id = m.id
      AND s.enabled IS NOT FALSE
  ) AS stores
FROM public.pos_menus m
WHERE m.code = 'K041'
   OR m.name ILIKE 'Samgyeopsal Pork Belly%'
ORDER BY m.price, m.name;
