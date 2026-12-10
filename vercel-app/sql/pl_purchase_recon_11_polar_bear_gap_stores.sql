-- Polar Bear(1008) 지급 > 입고 매장: 월별 입고(표기 변형 포함) vs 지급 — 조회 전용
-- inbound_any_name: vendor_target 에 polar 가 들어간 모든 입고(오타·다른 표기 포함)
-- paid / 1.07 과 inbound 를 비교. 차이가 계속 쌓이면 입고 등록 누락.
WITH params AS (
  SELECT DATE '2026-07-01' AS d0, DATE '2026-11-30' AS d1
),
stores AS (
  SELECT unnest(ARRAY['cm union mall', 'cm true digital', 'cm future park', 'cm seacon srinakarin', 'cm huamak']) AS store_key
),
inb AS (
  SELECT
    lower(trim(s.location)) AS store_key,
    to_char((s.log_date AT TIME ZONE 'Asia/Bangkok')::date, 'YYYY-MM') AS ym,
    string_agg(DISTINCT trim(s.vendor_target), ' / ') AS vendor_target_names,
    sum(abs(s.qty::numeric) * coalesce(s.invoice_unit_price, s.unit_cost, 0)::numeric) AS inbound_amt
  FROM public.stock_logs s
  CROSS JOIN params p
  WHERE s.log_type = 'Inbound'
    AND coalesce(s.is_deleted, false) = false
    AND (s.log_date AT TIME ZONE 'Asia/Bangkok')::date BETWEEN p.d0 AND p.d1
    AND (s.vendor_target ILIKE '%polar%' OR trim(s.vendor_target) = '1008')
    AND lower(trim(s.location)) IN (SELECT store_key FROM stores)
  GROUP BY 1, 2
),
paid AS (
  SELECT
    lower(trim(coalesce(nullif(trim(ba.store), ''), bt.store, ''))) AS store_key,
    to_char(bt.trans_date::date, 'YYYY-MM') AS ym,
    COUNT(*) AS pay_cnt,
    sum(abs(bt.amount::numeric)) AS paid_amt
  FROM public.bank_transactions bt
  CROSS JOIN params p
  LEFT JOIN public.bank_accounts ba ON ba.id = bt.account_id
  WHERE bt.trans_type = 'withdraw'
    AND bt.category = 'purchase_payment'
    AND trim(coalesce(bt.vendor_code, '')) = '1008'
    AND bt.trans_date::date BETWEEN p.d0 AND p.d1
  GROUP BY 1, 2
),
keys AS (
  SELECT store_key, ym FROM inb
  UNION SELECT store_key, ym FROM paid WHERE store_key IN (SELECT store_key FROM stores)
)
SELECT
  k.store_key AS store,
  k.ym,
  i.vendor_target_names,
  round(coalesce(i.inbound_amt, 0), 2) AS inbound_amt,
  coalesce(p.pay_cnt, 0) AS pay_cnt,
  round(coalesce(p.paid_amt, 0), 2) AS paid_amt,
  round(coalesce(p.paid_amt, 0) / 1.07 - coalesce(i.inbound_amt, 0), 2) AS paid_ex_vat_minus_inbound
FROM keys k
LEFT JOIN inb i ON i.store_key = k.store_key AND i.ym = k.ym
LEFT JOIN paid p ON p.store_key = k.store_key AND p.ym = k.ym
ORDER BY k.store_key, k.ym;
