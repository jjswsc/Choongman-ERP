-- 매장 × 거래처 대조 — 지급 시점 차이 반영 — 조회 전용
-- same_period = 10~11월 지급 − 10~11월 입고
-- with_lag    = 10~12월 지급 − 9~11월 입고 (9월 입고를 10월에, 11월 입고를 12월에 지급한 경우 상쇄)
-- 둘 다 +1,000 이상이면 입고 누락 의심. 한쪽만 크면 지급 시점 차이일 가능성이 큼.
-- 12월 지급은 조회일까지만 있음. 본사 대금(HQ)·Phuket·Asoke·Bangna 제외.
WITH vkey AS (
  SELECT
    trim(v.code) AS vcode,
    v.name AS vname,
    lower(regexp_replace(coalesce(x.alias, ''), '[\s.,()''"\-_/]+', '', 'g')) AS k
  FROM public.vendors v
  CROSS JOIN LATERAL unnest(ARRAY[v.code, v.name, v.gps_name]) AS x(alias)
  WHERE coalesce(trim(v.code), '') <> ''
),
vmap AS (
  SELECT DISTINCT ON (k) k, vcode, vname FROM vkey WHERE k <> '' ORDER BY k, vcode
),
inb_lines AS (
  SELECT
    lower(trim(s.location)) AS store_key,
    CASE WHEN fh.is_from_hq THEN ds.dcode ELSE coalesce(vm.vcode, trim(s.vendor_target)) END AS vcode,
    extract(month FROM (s.log_date AT TIME ZONE 'Asia/Bangkok')::date)::int AS m,
    abs(s.qty::numeric) * CASE
      WHEN fh.is_from_hq THEN coalesce(nullif(s.invoice_unit_price, 0), nullif(i.price, 0), s.unit_cost, i.cost, 0)::numeric
      ELSE coalesce(s.invoice_unit_price, s.unit_cost, i.cost, 0)::numeric
    END
    * CASE WHEN lower(coalesce(i.tax, '')) IN ('exempt', '면세', 'zero', '영세율') THEN 1 ELSE 1.07 END AS gross
  FROM public.stock_logs s
  CROSS JOIN LATERAL (
    SELECT lower(trim(coalesce(s.vendor_target, ''))) = 'from hq' AS is_from_hq
  ) fh
  LEFT JOIN public.items i ON i.code = s.item_code
  LEFT JOIN vmap vm
    ON vm.k = lower(regexp_replace(coalesce(s.vendor_target, ''), '[\s.,()''"\-_/]+', '', 'g'))
  LEFT JOIN LATERAL (
    SELECT trim(dv.code) AS dcode
    FROM public.vendors dv
    WHERE dv.direct_settlement = true
      AND trim(coalesce(i.vendor, '')) <> ''
      AND trim(i.vendor) IN (trim(dv.code), trim(coalesce(dv.name, '')), trim(coalesce(dv.gps_name, '')))
    LIMIT 1
  ) ds ON true
  WHERE s.log_type = 'Inbound'
    AND (s.log_date AT TIME ZONE 'Asia/Bangkok')::date BETWEEN DATE '2026-09-01' AND DATE '2026-11-30'
    AND (NOT fh.is_from_hq OR ds.dcode IS NOT NULL)
    AND coalesce(trim(s.location), '') NOT IN ('', 'HQ')
    AND coalesce(s.location, '') !~* 'office|본사|입고등록|warehouse|창고'
),
inb AS (
  SELECT store_key, vcode,
    sum(gross) FILTER (WHERE m = 9) AS in_09,
    sum(gross) FILTER (WHERE m = 10) AS in_10,
    sum(gross) FILTER (WHERE m = 11) AS in_11
  FROM inb_lines
  GROUP BY 1, 2
),
paid AS (
  SELECT
    lower(trim(coalesce(nullif(trim(ba.store), ''), nullif(trim(bt.store), ''), '(통장 매장 미지정)'))) AS store_key,
    coalesce(vm.vcode, nullif(trim(bt.vendor_code), ''), '(거래처 미지정)') AS vcode,
    sum(abs(bt.amount::numeric)) FILTER (WHERE extract(month FROM bt.trans_date::date) = 10) AS pay_10,
    sum(abs(bt.amount::numeric)) FILTER (WHERE extract(month FROM bt.trans_date::date) = 11) AS pay_11,
    sum(abs(bt.amount::numeric)) FILTER (WHERE extract(month FROM bt.trans_date::date) = 12) AS pay_12
  FROM public.bank_transactions bt
  LEFT JOIN public.bank_accounts ba ON ba.id = bt.account_id
  LEFT JOIN vmap vm
    ON vm.k = lower(regexp_replace(coalesce(bt.vendor_code, ''), '[\s.,()''"\-_/]+', '', 'g'))
  WHERE bt.trans_type = 'withdraw'
    AND bt.category = 'purchase_payment'
    AND bt.trans_date::date BETWEEN DATE '2026-10-01' AND DATE '2026-12-31'
  GROUP BY 1, 2
),
keys AS (
  SELECT store_key, vcode FROM inb
  UNION
  SELECT store_key, vcode FROM paid
),
r AS (
  SELECT
    k.store_key AS store,
    k.vcode AS vendor_code,
    coalesce((SELECT max(vname) FROM vmap WHERE vmap.vcode = k.vcode), k.vcode) AS vendor_name,
    coalesce(i.in_09, 0) AS in_09, coalesce(i.in_10, 0) AS in_10, coalesce(i.in_11, 0) AS in_11,
    coalesce(pd.pay_10, 0) AS pay_10, coalesce(pd.pay_11, 0) AS pay_11, coalesce(pd.pay_12, 0) AS pay_12
  FROM keys k
  LEFT JOIN inb i ON i.store_key = k.store_key AND i.vcode = k.vcode
  LEFT JOIN paid pd ON pd.store_key = k.store_key AND pd.vcode = k.vcode
  WHERE k.store_key !~* 'office|본사|입고등록|warehouse|창고|^hq$|head'
    AND k.store_key !~* 'phuket|asoke|bangna'
    AND k.vcode <> 'HQ'
),
d AS (
  SELECT r.*,
    (pay_10 + pay_11) - (in_10 + in_11) AS same_period,
    (pay_10 + pay_11 + pay_12) - (in_09 + in_10 + in_11) AS with_lag
  FROM r
)
SELECT store, vendor_code, vendor_name,
  round(in_09) AS in_09, round(in_10) AS in_10, round(in_11) AS in_11,
  round(pay_10) AS pay_10, round(pay_11) AS pay_11, round(pay_12) AS pay_12,
  round(same_period) AS same_period, round(with_lag) AS with_lag,
  verdict
FROM (
  SELECT store, 0 AS ord, vendor_code, vendor_name, in_09, in_10, in_11, pay_10, pay_11, pay_12, same_period, with_lag,
    CASE
      WHEN same_period >= 1000 AND with_lag >= 1000 THEN '입고 누락 의심'
      WHEN same_period <= -1000 AND with_lag <= -1000 THEN '미지급 또는 다른 거래처로 입고'
      ELSE '지급 시점 차이'
    END AS verdict
  FROM d
  WHERE abs(same_period) >= 1000 OR abs(with_lag) >= 1000
  UNION ALL
  SELECT store, 1, '== 합계', '(HQ 제외 전체)', sum(in_09), sum(in_10), sum(in_11), sum(pay_10), sum(pay_11), sum(pay_12),
    sum(same_period), sum(with_lag), ''
  FROM d
  GROUP BY store
) z
ORDER BY store, ord, abs(same_period) + abs(with_lag) DESC;
