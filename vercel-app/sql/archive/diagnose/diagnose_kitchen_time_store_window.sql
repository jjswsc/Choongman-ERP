-- 매장·시간대별 조리(서빙/포장 체크) 소요시간 — 주문 단위 (조회 전용)
-- params: 날짜(기본 방콕 오늘), 시작·종료 시각, 매장 키워드(store_code ILIKE)
-- 줄 소요(분) = 줄 servedAt/packedAt − 줄 addedAt(없으면 주문 created_at)
-- ready_btn_min = 「서빙 완료」(status→ready) 이벤트까지 분
-- 직원이 POS에서 서빙/포장 체크를 안 누른 줄은 done_lines에서 빠짐 → 체크율도 같이 볼 것

WITH params AS (
  SELECT
    (timezone('Asia/Bangkok', now()))::date AS d,
    '12:00'::time AS t_from,
    '13:10'::time AS t_to,
    'huamak'::text AS store_kw
),
bounds AS (
  SELECT
    (p.d + p.t_from) AT TIME ZONE 'Asia/Bangkok' AS ts_from,
    (p.d + p.t_to) AT TIME ZONE 'Asia/Bangkok' AS ts_to,
    p.store_kw
  FROM params p
),
orders AS (
  SELECT
    o.id,
    btrim(coalesce(o.store_code, '')) AS store_code,
    o.created_at,
    CASE
      WHEN coalesce(o.memo, '') ~* '(grab_order:|lineman_order:|shopee_order:|sf_order:)'
        OR coalesce(o.delivery_app_code, '') <> ''
        OR lower(replace(btrim(coalesce(o.order_type, '')), '-', '_')) IN ('delivery', 'grab', 'lineman', 'shopee')
        THEN 'delivery'
      WHEN lower(replace(btrim(coalesce(o.order_type, '')), '-', '_')) IN ('takeout', 'take_out')
        THEN 'takeout'
      ELSE 'dine_in'
    END AS channel,
    CASE WHEN jsonb_typeof(o.items_json::jsonb) = 'array' THEN o.items_json::jsonb ELSE '[]'::jsonb END AS items
  FROM public.pos_orders o
  CROSS JOIN bounds b
  WHERE o.created_at >= b.ts_from
    AND o.created_at < b.ts_to
    AND o.store_code ILIKE '%' || b.store_kw || '%'
    AND coalesce(o.memo, '') !~ '\[ORDER_MERGED\s'
    AND lower(btrim(coalesce(o.status, ''))) NOT IN ('cancelled', 'canceled', 'refunded')
),
line_raw AS (
  SELECT
    o.id AS order_id,
    o.created_at,
    coalesce(li.value->>'name', '?') AS name,
    coalesce(nullif(li.value->>'qty', ''), nullif(li.value->>'quantity', ''), '1') AS qty,
    nullif(btrim(coalesce(li.value->>'addedAt', '')), '') AS added_raw,
    nullif(btrim(coalesce(li.value->>'servedAt', li.value->>'packedAt', '')), '') AS done_raw
  FROM orders o
  CROSS JOIN LATERAL jsonb_array_elements(o.items) li(value)
  WHERE coalesce(li.value->>'cancelledAt', '') = ''
),
line_times AS (
  SELECT
    l.order_id,
    l.name,
    l.qty,
    coalesce(
      CASE
        WHEN l.added_raw IS NULL THEN NULL
        WHEN l.added_raw ~ '(Z|[+-]\d{2}:?\d{2})$' THEN l.added_raw::timestamptz
        ELSE l.added_raw::timestamp AT TIME ZONE 'Asia/Bangkok'
      END,
      l.created_at
    ) AS added_ts,
    CASE
      WHEN l.done_raw IS NULL THEN NULL
      WHEN l.done_raw ~ '(Z|[+-]\d{2}:?\d{2})$' THEN l.done_raw::timestamptz
      ELSE l.done_raw::timestamp AT TIME ZONE 'Asia/Bangkok'
    END AS done_ts
  FROM line_raw l
),
ready_events AS (
  SELECT e.order_id, min(e.event_at) AS ready_at
  FROM public.pos_order_events e
  JOIN orders o ON o.id = e.order_id
  WHERE e.after_json->>'status' = 'ready'
  GROUP BY e.order_id
)
SELECT
  to_char(timezone('Asia/Bangkok', o.created_at), 'HH24:MI') AS order_time,
  o.id AS order_id,
  o.store_code,
  o.channel,
  count(lt.order_id) AS lines,
  count(lt.done_ts) AS done_lines,
  round(min(extract(epoch FROM lt.done_ts - lt.added_ts)) / 60.0, 1) AS first_done_min,
  round(max(extract(epoch FROM lt.done_ts - lt.added_ts)) / 60.0, 1) AS last_done_min,
  round(avg(extract(epoch FROM lt.done_ts - lt.added_ts)) / 60.0, 1) AS avg_line_min,
  round(extract(epoch FROM r.ready_at - o.created_at) / 60.0, 1) AS ready_btn_min,
  string_agg(lt.name || ' x' || lt.qty, ', ') AS items
FROM orders o
LEFT JOIN line_times lt ON lt.order_id = o.id
LEFT JOIN ready_events r ON r.order_id = o.id
GROUP BY o.id, o.store_code, o.channel, o.created_at, r.ready_at
ORDER BY o.created_at;
