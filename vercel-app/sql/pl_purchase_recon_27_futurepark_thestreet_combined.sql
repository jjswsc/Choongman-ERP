-- Future Park × The Street 거래처별 합산 대조 — 조회 전용
-- The Street(인수 직후)는 자체 세금계산서 발행이 안 돼 Future Park 명의로 청구·지급, 물건만 두 매장에 나눠 납품(회계 Fang 2026-12-11).
-- fp_gap / st_gap = 매장별 (10월~오늘 지급 − 9월~오늘 입고), combined_gap = 두 매장 합. 합이 0 근처면 정상.
-- 12월 지급이 12월 입고분일 수 있어 입고도 오늘까지 포함. Jidubang 등 본사 경유(From HQ) 직접정산 거래처 입고 포함.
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
inb AS (
  SELECT
    CASE WHEN s.location ~* 'future' THEN 'fp' ELSE 'st' END AS st,
    CASE WHEN fh.is_from_hq THEN ds.dcode ELSE coalesce(vm.vcode, trim(s.vendor_target)) END AS vcode,
    sum(abs(s.qty::numeric) * CASE
      WHEN fh.is_from_hq THEN coalesce(nullif(s.invoice_unit_price, 0), nullif(i.price, 0), s.unit_cost, i.cost, 0)::numeric
      ELSE coalesce(s.invoice_unit_price, s.unit_cost, i.cost, 0)::numeric
    END
      * CASE WHEN lower(coalesce(i.tax, '')) IN ('exempt', '면세', 'zero', '영세율') THEN 1 ELSE 1.07 END) AS amt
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
    AND (s.log_date AT TIME ZONE 'Asia/Bangkok')::date >= DATE '2026-09-01'
    AND (NOT fh.is_from_hq OR ds.dcode IS NOT NULL)
    AND s.location ~* 'future|street'
  GROUP BY 1, 2
),
paid AS (
  SELECT
    CASE WHEN coalesce(nullif(trim(ba.store), ''), bt.store) ~* 'future' THEN 'fp' ELSE 'st' END AS st,
    coalesce(vm.vcode, nullif(trim(bt.vendor_code), ''), '(거래처 미지정)') AS vcode,
    sum(abs(bt.amount::numeric)) AS amt
  FROM public.bank_transactions bt
  LEFT JOIN public.bank_accounts ba ON ba.id = bt.account_id
  LEFT JOIN vmap vm
    ON vm.k = lower(regexp_replace(coalesce(bt.vendor_code, ''), '[\s.,()''"\-_/]+', '', 'g'))
  WHERE bt.trans_type = 'withdraw'
    AND bt.category = 'purchase_payment'
    AND bt.trans_date::date BETWEEN DATE '2026-10-01' AND DATE '2026-12-31'
    AND coalesce(nullif(trim(ba.store), ''), bt.store) ~* 'future|street'
  GROUP BY 1, 2
),
keys AS (
  SELECT vcode FROM inb UNION SELECT vcode FROM paid
),
r AS (
  SELECT
    k.vcode AS vendor_code,
    coalesce((SELECT max(vname) FROM vmap WHERE vmap.vcode = k.vcode), k.vcode) AS vendor_name,
    coalesce((SELECT amt FROM inb WHERE inb.vcode = k.vcode AND inb.st = 'fp'), 0) AS fp_in,
    coalesce((SELECT amt FROM paid WHERE paid.vcode = k.vcode AND paid.st = 'fp'), 0) AS fp_paid,
    coalesce((SELECT amt FROM inb WHERE inb.vcode = k.vcode AND inb.st = 'st'), 0) AS st_in,
    coalesce((SELECT amt FROM paid WHERE paid.vcode = k.vcode AND paid.st = 'st'), 0) AS st_paid
  FROM keys k
  WHERE k.vcode <> 'HQ'
)
SELECT vendor_code, vendor_name,
  round(fp_in) AS fp_in, round(fp_paid) AS fp_paid, round(fp_paid - fp_in) AS fp_gap,
  round(st_in) AS st_in, round(st_paid) AS st_paid, round(st_paid - st_in) AS st_gap,
  round(fp_paid + st_paid - fp_in - st_in) AS combined_gap
FROM r
WHERE abs(fp_paid - fp_in) >= 1000 OR abs(st_paid - st_in) >= 1000
ORDER BY abs(fp_paid - fp_in) + abs(st_paid - st_in) DESC;
