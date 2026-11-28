-- ============================================================
-- Grab Banban × Snow Series 진단 1/2 — Snow 메뉴 전역 상태 + Banban 링크 여부
-- (미리보기 SELECT — 변경 없음)
--
-- 사용: 전체 복사 → Supabase SQL Editor → Run
-- ============================================================

SELECT
  m.id,
  m.code,
  m.name,
  m.category_main,
  m.category,
  m.is_active,
  m.sell_delivery,
  m.sold_out_date,
  m.price,
  m.price_delivery,
  EXISTS (
    SELECT 1
    FROM public.pos_banban_flavor_links l
    JOIN public.pos_menus b ON b.id = l.banban_menu_id
    WHERE l.flavor_menu_id = m.id
      AND l.enabled IS DISTINCT FROM false
      AND (
        b.is_banban IS TRUE
        OR lower(coalesce(b.name, '')) LIKE '%banban%'
        OR lower(coalesce(b.name, '')) LIKE '%반반%'
        OR lower(coalesce(b.code, '')) IN ('c024', 'c24')
      )
  ) AS linked_to_banban,
  (
    SELECT string_agg(x.parent_label, ', ' ORDER BY x.parent_label)
    FROM (
      SELECT DISTINCT coalesce(nullif(b.code, ''), b.name) AS parent_label
      FROM public.pos_banban_flavor_links l
      JOIN public.pos_menus b ON b.id = l.banban_menu_id
      WHERE l.flavor_menu_id = m.id
        AND l.enabled IS DISTINCT FROM false
        AND (
          b.is_banban IS TRUE
          OR lower(coalesce(b.name, '')) LIKE '%banban%'
          OR lower(coalesce(b.name, '')) LIKE '%반반%'
          OR lower(coalesce(b.code, '')) IN ('c024', 'c24')
        )
    ) x
  ) AS banban_parents
FROM public.pos_menus m
WHERE m.is_banban IS DISTINCT FROM true
  AND (
    lower(trim(coalesce(m.category, ''))) LIKE '%snow%'
    OR lower(trim(coalesce(m.name, ''))) LIKE '%snow%'
    OR upper(trim(coalesce(m.code, ''))) IN ('C008')
  )
ORDER BY
  CASE WHEN lower(trim(coalesce(m.category, ''))) LIKE '%snow%' THEN 0 ELSE 1 END,
  m.code,
  m.name;
