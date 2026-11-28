-- ============================================================
-- Grab Banban × Snow Series 진단 3/3 — Snow 맛 매장별 Grab 배달정책
-- (미리보기 SELECT — 변경 없음)
--
-- 1·2번에서 링크 OK인데도 Grab에 안 보일 때 Run.
-- enabled=false / sold_out=true 인 매장이 많으면 전 매장처럼 보일 수 있음.
--
-- 사용: 전체 복사 → Supabase SQL Editor → Run
-- ============================================================

WITH snow AS (
  SELECT m.id, m.code, m.name
  FROM public.pos_menus m
  WHERE upper(trim(coalesce(m.code, ''))) IN ('C007', 'C008', 'C009')
)
SELECT
  s.code AS flavor_code,
  s.name AS flavor_name,
  p.store_code,
  p.app_code,
  p.enabled,
  p.sold_out,
  p.stock_qty,
  p.auto_stop_on_zero,
  CASE
    WHEN p.enabled IS FALSE THEN 'policy_disabled'
    WHEN p.sold_out IS TRUE THEN 'policy_sold_out'
    WHEN coalesce(p.auto_stop_on_zero, true)
      AND p.stock_qty IS NOT NULL
      AND p.stock_qty <= 0 THEN 'stock_zero_auto_stop'
    ELSE 'ok'
  END AS grab_risk
FROM snow s
JOIN public.pos_delivery_menu_policies p
  ON p.menu_id = s.id
 AND lower(coalesce(p.app_code, '')) = 'grab'
WHERE p.enabled IS FALSE
   OR p.sold_out IS TRUE
   OR (
     coalesce(p.auto_stop_on_zero, true)
     AND p.stock_qty IS NOT NULL
     AND p.stock_qty <= 0
   )
ORDER BY s.code, p.store_code;
