-- 매장 × 거래처 대조 요약(20번과 같은 계산): 차이 1,000바트 이상 줄 + 매장별 합계 — 조회 전용
-- 기간: 손익 맞추기 시작한 2026-10 ~ 11. 손익 화면과 맞춰 볼 때는 한 달(예: 11-01~11-30)로.
-- 대상 외 매장: Phuket, Asoke, Bangna
--
-- inbound_net        매장 입고 매입(공급가). 본사 발주 수령(From HQ)은 제외하되 직접정산 품목 수령은 포함
-- inbound_gross      위 금액 + 과세 품목 VAT 7% (통장 출금과 비교용)
-- bank_paid          매장 통장에서 그 거래처로 나간 매입 대금(purchase_payment)
-- paid_minus_inbound 플러스 = 돈은 나갔는데 입고가 없음(입고 누락 의심) / 마이너스 = 입고는 있는데 아직 미지급
-- pl_purchase_expect 손익 「매입」에 그 거래처 이름으로 나와야 하는 금액
-- pl_to_expense      비용 계정 품목이라 손익 「비용」으로 가는 금액
WITH params AS (
  SELECT DATE '2026-10-01' AS d0, DATE '2026-11-30' AS d1
),
vkey AS (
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
-- 직접정산 품목(지두방·Thai Agro·1007 등)을 본사 발주로 받은 입고(From HQ)는 그 거래처 매입. 매장이 직접 지급.
inb_lines AS (
  SELECT
    lower(trim(s.location)) AS store_key,
    CASE WHEN fh.is_from_hq THEN ds.dcode ELSE coalesce(vm.vcode, trim(s.vendor_target)) END AS vcode,
    abs(s.qty::numeric) * CASE
      WHEN fh.is_from_hq THEN coalesce(nullif(s.invoice_unit_price, 0), nullif(i.price, 0), s.unit_cost, i.cost, 0)::numeric
      ELSE coalesce(s.invoice_unit_price, s.unit_cost, i.cost, 0)::numeric
    END AS amt,
    lower(coalesce(i.tax, '')) IN ('exempt', '면세', 'zero', '영세율') AS vat_free,
    lower(coalesce(a.type, '')) = 'expense' AND lower(coalesce(a.p_and_l_section, '')) <> 'cost' AS to_expense
  FROM public.stock_logs s
  CROSS JOIN params p
  CROSS JOIN LATERAL (
    SELECT lower(trim(coalesce(s.vendor_target, ''))) = 'from hq' AS is_from_hq
  ) fh
  LEFT JOIN public.items i ON i.code = s.item_code
  LEFT JOIN public.account_subjects a ON a.id = i.account_subject_id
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
    AND (s.log_date AT TIME ZONE 'Asia/Bangkok')::date BETWEEN p.d0 AND p.d1
    AND (NOT fh.is_from_hq OR ds.dcode IS NOT NULL)
    AND coalesce(trim(s.location), '') NOT IN ('', 'HQ')
    AND coalesce(s.location, '') !~* 'office|본사|입고등록|warehouse|창고'
),
inb AS (
  SELECT
    store_key,
    vcode,
    sum(amt) AS net,
    sum(amt * CASE WHEN vat_free THEN 1 ELSE 1.07 END) AS gross,
    sum(CASE WHEN to_expense THEN amt ELSE 0 END) AS to_expense
  FROM inb_lines
  GROUP BY 1, 2
),
paid AS (
  SELECT
    lower(trim(coalesce(nullif(trim(ba.store), ''), nullif(trim(bt.store), ''), '(통장 매장 미지정)'))) AS store_key,
    coalesce(vm.vcode, nullif(trim(bt.vendor_code), ''), '(거래처 미지정)') AS vcode,
    sum(abs(bt.amount::numeric)) AS amt
  FROM public.bank_transactions bt
  CROSS JOIN params p
  LEFT JOIN public.bank_accounts ba ON ba.id = bt.account_id
  LEFT JOIN vmap vm
    ON vm.k = lower(regexp_replace(coalesce(bt.vendor_code, ''), '[\s.,()''"\-_/]+', '', 'g'))
  WHERE bt.trans_type = 'withdraw'
    AND bt.category = 'purchase_payment'
    AND bt.trans_date::date BETWEEN p.d0 AND p.d1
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
    coalesce(i.gross, 0) AS inbound_gross,
    coalesce(pd.amt, 0) AS bank_paid,
    coalesce(pd.amt, 0) - coalesce(i.gross, 0) AS diff
  FROM keys k
  LEFT JOIN inb i ON i.store_key = k.store_key AND i.vcode = k.vcode
  LEFT JOIN paid pd ON pd.store_key = k.store_key AND pd.vcode = k.vcode
  WHERE k.store_key !~* 'office|본사|입고등록|warehouse|창고|^hq$|head'
    AND k.store_key !~* 'phuket|asoke|bangna'
)
SELECT store, vendor_code, vendor_name,
       round(inbound_gross, 0) AS inbound_gross, round(bank_paid, 0) AS bank_paid, round(diff, 0) AS paid_minus_inbound
FROM (
  SELECT store, 0 AS ord, vendor_code, vendor_name, inbound_gross, bank_paid, diff FROM r WHERE abs(diff) >= 1000
  UNION ALL
  SELECT store, 1, '== 합계', '(1,000 미만 포함 전체)', sum(inbound_gross), sum(bank_paid), sum(diff) FROM r GROUP BY store
) z
ORDER BY store, ord, abs(diff) DESC;