-- 진단(읽기 전용) — Snow Onion 계열 최근 가격 이력
-- Supabase SQL Editor에 이것만 복사 → Run

SELECT
  h.changed_at AT TIME ZONE 'Asia/Bangkok' AS changed_at_bkk,
  h.entity_type,
  h.entity_id,
  h.entity_display_name,
  h.field_name,
  h.old_value,
  h.new_value,
  h.category_main,
  h.category,
  h.parent_entity_id,
  h.changed_by
FROM public.price_history h
WHERE (
    h.entity_display_name ILIKE '%Snow Onion%'
    OR h.entity_display_name ILIKE '%Hot Snow%'
    OR h.entity_display_name ILIKE '%Curry Snow%'
  )
  AND h.field_name IN ('price', 'price_delivery', 'price_modifier', 'price_modifier_delivery')
ORDER BY h.changed_at DESC
LIMIT 100;
