-- 3/3 조회만 — Future Park QR 숨김·매장 품절 (보조 확인)
-- POS·เปิด-ปิดเมนู·QR 세 곳 모두 안 보이면 보통 스코프/비활성 쪽.
-- QR만 안 보이면 hidden_menu_ids, 품절이면 목록에는 보임.

SELECT
  'qr_settings' AS src,
  q.store_code,
  q.enabled AS qr_enabled,
  coalesce(cardinality(q.hidden_menu_ids), 0) AS hidden_count,
  q.hidden_menu_ids::text AS detail
FROM public.pos_qr_order_store_settings q
WHERE q.store_code ILIKE '%Future Park%'
   OR replace(lower(q.store_code), ' ', '') LIKE '%futurepark%'

UNION ALL

SELECT
  'store_sold_out' AS src,
  so.store_code,
  NULL::boolean AS qr_enabled,
  NULL::int AS hidden_count,
  (so.menu_id::text || ' | ' || coalesce(m.name, '') || ' | ' || coalesce(so.sold_out_date::text, '')) AS detail
FROM public.pos_menu_store_sold_out so
LEFT JOIN public.pos_menus m ON m.id = so.menu_id
WHERE so.store_code ILIKE '%Future Park%'
   OR replace(lower(so.store_code), ' ', '') LIKE '%futurepark%'
ORDER BY 1, 2;
