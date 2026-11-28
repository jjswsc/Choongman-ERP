-- 2/3 조회만 — Future Park 계열 store_code 철자·스코프 건수
-- POS 로그인 매장코드(보통 CM Future Park)와 스코프 행 표기가 다르면 메뉴가 통째로 숨겨짐
-- lib/pos-menu-store-scope.ts menuScopeIncludesStore

SELECT
  s.store_code,
  count(*) AS scope_rows,
  count(*) FILTER (WHERE s.enabled IS DISTINCT FROM false) AS enabled_rows
FROM public.pos_menu_store_scopes s
WHERE s.store_code ILIKE '%future%'
   OR s.store_code ILIKE '%ฟิวเจอร์%'
   OR replace(lower(s.store_code), ' ', '') LIKE '%futurepark%'
GROUP BY s.store_code
ORDER BY s.store_code;
