-- 진단(읽기 전용) — Snow Onion / Hot Snow / Curry Snow 홀·배달 옵션가
-- 증상: True 매장 제보 — 메뉴북 Regular 259 vs POS M 249
-- Supabase SQL Editor에 이것만 복사 → Run

SELECT
  m.id AS menu_id,
  m.code AS menu_code,
  m.name AS menu_name,
  m.price AS menu_base_price,
  m.price_delivery AS menu_base_price_delivery,
  m.category_main,
  m.category,
  m.sell_hall,
  o.id AS option_id,
  o.name AS option_name,
  o.option_code,
  o.price_modifier AS hall_option_price,
  o.price_modifier_delivery AS delivery_option_price,
  o.sort_order
FROM public.pos_menus m
LEFT JOIN public.pos_menu_options o ON o.menu_id = m.id
WHERE (
    m.name ILIKE '%Snow Onion%'
    OR m.name ILIKE '%Hot Snow%'
    OR m.name ILIKE '%Curry Snow%'
  )
  AND m.name NOT ILIKE '%Dosirak%'
  AND m.name NOT ILIKE '%Rice%'
  AND m.name NOT ILIKE '%Banban%'
  AND m.name NOT ILIKE '%Set%'
ORDER BY m.name, o.sort_order NULLS LAST, o.id;
