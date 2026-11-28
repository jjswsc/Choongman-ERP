-- 1/3 조회만 — Future Park Special Lunch 메뉴 후보
-- 증상: POS·QR·เปิด-ปิดเมนู에 Special Lunch 카테고리/메뉴가 없음
-- 공통 경로: getPosMenus(storeCode) + pos_menu_store_scopes
-- pos_orders UPDATE 없음 — 영업 중 조회 가능

SELECT
  m.id AS menu_id,
  m.code,
  m.name,
  m.price,
  m.is_active,
  m.sell_hall,
  m.sell_packaging,
  m.sell_delivery,
  m.promo_id,
  m.category_main,
  m.category,
  coalesce(
    (
      SELECT string_agg(s.store_code, ', ' ORDER BY s.store_code)
      FROM public.pos_menu_store_scopes s
      WHERE s.menu_id = m.id
        AND s.enabled IS DISTINCT FROM false
    ),
    '(스코프 없음 → 충만 호환모드면 전 매장 노출)'
  ) AS scoped_stores,
  EXISTS (
    SELECT 1
    FROM public.pos_menu_store_scopes s
    WHERE s.menu_id = m.id
      AND s.enabled IS DISTINCT FROM false
      AND (
        s.store_code ILIKE '%Future Park%'
        OR replace(lower(s.store_code), ' ', '') LIKE '%futurepark%'
      )
  ) AS futurepark_in_scope
FROM public.pos_menus m
WHERE
  m.name ILIKE '%special%lunch%'
  OR m.name ILIKE '%สเปเชียล%'
  OR m.name ILIKE '%Special Lunch%'
  OR m.category ILIKE '%special%lunch%'
  OR m.category ILIKE '%สเปเชียล%'
  OR m.category ILIKE '%Lunch%'
  OR m.category_main ILIKE '%special%lunch%'
  OR m.category_main ILIKE '%สเปเชียล%'
  OR (
    m.name ILIKE '%Chicken Rice%'
    AND m.price::numeric IN (111, 149)
  )
  OR (
    m.name ILIKE '%Korean Bowl%'
    AND m.price::numeric IN (111, 149)
  )
  OR (
    m.name ILIKE '%Soy Sauce Chicken%'
    AND m.name ILIKE '%Rice%'
    AND m.price::numeric = 111
  )
ORDER BY m.category_main, m.category, m.id;
