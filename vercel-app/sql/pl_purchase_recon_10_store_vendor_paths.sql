-- 매장이 직접 지급하는 거래처의 물건 경로 — 조회 전용
-- from_hq_order_amt: 본사 발주로 받은 금액(「From HQ」입고, 본사 출고·매장 미수금 청구 대상)
-- store_direct_inbound_amt: 매장이 입고 화면에서 직접 등록한 금액(손익 매입 반영)
-- store_paid_amt: 매장 통장에서 그 거래처로 지급한 금액
-- 본사 발주 금액이 크고 매장도 거래처에 직접 지급 → 본사 청구 + 거래처 지급 이중 부담 의심
WITH params AS (
  SELECT DATE '2026-10-01' AS d0, DATE '2026-11-30' AS d1
),
cand AS (
  SELECT unnest(ARRAY['1008', '1021', '1025', '1024', '1029']) AS vcode
),
vid AS (
  SELECT c.vcode, v.name, v.gps_name
  FROM cand c
  JOIN public.vendors v ON trim(v.code) = c.vcode
),
vitems AS (
  SELECT vid.vcode, i.code AS item_code, i.price
  FROM vid
  JOIN public.items i
    ON trim(coalesce(i.vendor, '')) IN (vid.vcode, trim(coalesce(vid.name, '')), trim(coalesce(vid.gps_name, '')))
),
from_hq AS (
  SELECT
    vi.vcode,
    lower(trim(s.location)) AS store_key,
    sum(abs(s.qty::numeric) * coalesce(nullif(s.invoice_unit_price, 0), vi.price, 0)::numeric) AS amt
  FROM vitems vi
  JOIN public.stock_logs s ON s.item_code = vi.item_code
  CROSS JOIN params p
  WHERE s.log_type = 'Inbound'
    AND coalesce(s.is_deleted, false) = false
    AND lower(trim(coalesce(s.vendor_target, ''))) = 'from hq'
    AND (s.log_date AT TIME ZONE 'Asia/Bangkok')::date BETWEEN p.d0 AND p.d1
    AND coalesce(s.location, '') !~* 'office|본사|입고등록|warehouse|창고|^hq$'
  GROUP BY 1, 2
),
direct_inb AS (
  SELECT
    vid.vcode,
    lower(trim(s.location)) AS store_key,
    sum(abs(s.qty::numeric) * coalesce(s.invoice_unit_price, s.unit_cost, 0)::numeric) AS amt
  FROM vid
  JOIN public.stock_logs s
    ON trim(coalesce(s.vendor_target, '')) IN (vid.vcode, trim(coalesce(vid.name, '')), trim(coalesce(vid.gps_name, '')))
  CROSS JOIN params p
  WHERE s.log_type = 'Inbound'
    AND coalesce(s.is_deleted, false) = false
    AND (s.log_date AT TIME ZONE 'Asia/Bangkok')::date BETWEEN p.d0 AND p.d1
    AND coalesce(s.location, '') !~* 'office|본사|입고등록|warehouse|창고|^hq$'
  GROUP BY 1, 2
),
paid AS (
  SELECT
    trim(bt.vendor_code) AS vcode,
    lower(trim(coalesce(nullif(trim(ba.store), ''), bt.store, ''))) AS store_key,
    sum(abs(bt.amount::numeric)) AS amt
  FROM public.bank_transactions bt
  CROSS JOIN params p
  LEFT JOIN public.bank_accounts ba ON ba.id = bt.account_id
  WHERE bt.trans_type = 'withdraw'
    AND bt.category = 'purchase_payment'
    AND trim(coalesce(bt.vendor_code, '')) IN (SELECT vcode FROM cand)
    AND coalesce(nullif(trim(ba.store), ''), bt.store, '') !~* 'office|본사|입고등록|^hq$'
    AND bt.trans_date::date BETWEEN p.d0 AND p.d1
  GROUP BY 1, 2
),
keys AS (
  SELECT vcode, store_key FROM from_hq
  UNION SELECT vcode, store_key FROM direct_inb
  UNION SELECT vcode, store_key FROM paid
)
SELECT
  k.vcode AS vendor_code,
  (SELECT name FROM vid WHERE vid.vcode = k.vcode) AS vendor_name,
  k.store_key AS store,
  round(coalesce(h.amt, 0), 2) AS from_hq_order_amt,
  round(coalesce(d.amt, 0), 2) AS store_direct_inbound_amt,
  round(coalesce(pd.amt, 0), 2) AS store_paid_amt
FROM keys k
LEFT JOIN from_hq h ON h.vcode = k.vcode AND h.store_key = k.store_key
LEFT JOIN direct_inb d ON d.vcode = k.vcode AND d.store_key = k.store_key
LEFT JOIN paid pd ON pd.vcode = k.vcode AND pd.store_key = k.store_key
ORDER BY k.vcode, k.store_key;
