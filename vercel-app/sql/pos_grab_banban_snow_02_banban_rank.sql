-- ============================================================
-- Grab Banban × Snow Series 진단 2/2 — Banban 허용 맛 순위(Grab 상한 30개)
-- (미리보기 SELECT — 변경 없음)
--
-- Grab은 반반 맛을 앞에서 30개만 보냄 (.slice(0, 30)).
-- in_grab_30_window = false 이면 체크돼도 Grab에 안 나감.
--
-- 사용: 전체 복사 → Supabase SQL Editor → Run
-- ============================================================

WITH banban AS (
  SELECT m.id, m.code, m.name
  FROM public.pos_menus m
  WHERE m.is_banban IS TRUE
     OR lower(coalesce(m.name, '')) LIKE '%banban%'
     OR lower(coalesce(m.name, '')) LIKE '%반반%'
     OR lower(coalesce(m.code, '')) IN ('c024', 'c24')
),
ranked AS (
  SELECT
    b.id AS banban_menu_id,
    b.code AS banban_code,
    b.name AS banban_name,
    l.sort_order,
    l.enabled,
    f.id AS flavor_menu_id,
    f.code AS flavor_code,
    f.name AS flavor_name,
    f.category AS flavor_category,
    f.is_active AS flavor_is_active,
    f.sell_delivery AS flavor_sell_delivery,
    f.sold_out_date AS flavor_sold_out_date,
    row_number() OVER (
      PARTITION BY b.id
      ORDER BY l.sort_order ASC, f.id ASC
    ) AS grab_rank,
    (
      lower(trim(coalesce(f.category, ''))) LIKE '%snow%'
      OR lower(trim(coalesce(f.name, ''))) LIKE '%snow%'
      OR upper(trim(coalesce(f.code, ''))) = 'C008'
    ) AS is_snow_series
  FROM banban b
  JOIN public.pos_banban_flavor_links l
    ON l.banban_menu_id = b.id
   AND l.enabled IS DISTINCT FROM false
  JOIN public.pos_menus f
    ON f.id = l.flavor_menu_id
)
SELECT
  banban_code,
  banban_name,
  grab_rank,
  (grab_rank <= 30) AS in_grab_30_window,
  flavor_code,
  flavor_name,
  flavor_category,
  flavor_is_active,
  flavor_sell_delivery,
  flavor_sold_out_date,
  is_snow_series,
  CASE
    WHEN flavor_is_active IS FALSE THEN 'inactive'
    WHEN flavor_sell_delivery IS FALSE THEN 'sell_delivery_off'
    WHEN flavor_sold_out_date IS NOT NULL AND btrim(flavor_sold_out_date::text) <> '' THEN 'sold_out'
    WHEN grab_rank > 30 THEN 'cut_by_grab_30_limit'
    WHEN is_snow_series THEN 'ok_candidate_snow'
    ELSE 'ok_other'
  END AS grab_risk
FROM ranked
WHERE is_snow_series
   OR grab_rank <= 35
ORDER BY banban_code, grab_rank;
