-- 직접정산 지정 후보: 매장이 통장으로 직접 지급하는데 손익 매입에 안 잡히는 거래처 — 조회 전용
-- items_cnt > 0 이고 store_recv_cnt > 0 → direct_settlement 지정만으로 매장 손익에 반영됨
-- items_cnt = 0 → 품목 미연결(Shopee·마크로 장보기 등). 매장 입고 등록 또는 비용 계정 처리 필요
WITH params AS (
  SELECT DATE '2026-10-01' AS d0, DATE '2026-11-30' AS d1
),
cand AS (
  SELECT unnest(ARRAY[
    '1008', '1021', '1029', '1079', 'มอร-1944', 'ม-001', '1025', '1024',
    '1063', '1087', 'ไอ-001', 'สยาม-001', '1073'
  ]) AS vcode
),
store_pay AS (
  SELECT
    trim(bt.vendor_code) AS vcode,
    COUNT(*) AS store_pay_cnt,
    COUNT(DISTINCT lower(trim(coalesce(nullif(trim(ba.store), ''), bt.store, '')))) AS store_cnt,
    round(sum(abs(bt.amount::numeric)), 2) AS store_paid_amt
  FROM public.bank_transactions bt
  CROSS JOIN params p
  LEFT JOIN public.bank_accounts ba ON ba.id = bt.account_id
  WHERE bt.trans_type = 'withdraw'
    AND bt.category = 'purchase_payment'
    AND coalesce(nullif(trim(ba.store), ''), bt.store, '') !~* 'office|본사|입고등록|^hq$'
    AND bt.trans_date::date BETWEEN p.d0 AND p.d1
  GROUP BY 1
),
vitems AS (
  SELECT c.vcode, i.code AS item_code
  FROM cand c
  JOIN public.vendors v ON trim(v.code) = c.vcode
  JOIN public.items i
    ON trim(coalesce(i.vendor, '')) IN (trim(v.code), trim(coalesce(v.name, '')), trim(coalesce(v.gps_name, '')))
),
recv AS (
  SELECT
    vi.vcode,
    COUNT(*) FILTER (
      WHERE coalesce(s.location, '') !~* 'office|본사|입고등록|warehouse|창고|^hq$'
    ) AS store_recv_cnt,
    COUNT(*) FILTER (
      WHERE coalesce(s.location, '') ~* 'office|본사|입고등록|warehouse|창고|^hq$'
    ) AS hq_recv_cnt
  FROM vitems vi
  JOIN public.stock_logs s ON s.item_code = vi.item_code
  CROSS JOIN params p
  WHERE s.log_type = 'Inbound'
    AND coalesce(s.is_deleted, false) = false
    AND (s.log_date AT TIME ZONE 'Asia/Bangkok')::date BETWEEN p.d0 AND p.d1
  GROUP BY 1
)
SELECT
  c.vcode AS vendor_code,
  v.name AS vendor_name,
  v.type AS vendor_type,
  coalesce(v.direct_settlement, false) AS direct_settlement,
  (SELECT COUNT(*) FROM vitems vi WHERE vi.vcode = c.vcode) AS items_cnt,
  coalesce(r.store_recv_cnt, 0) AS store_recv_cnt,
  coalesce(r.hq_recv_cnt, 0) AS hq_recv_cnt,
  coalesce(sp.store_pay_cnt, 0) AS store_pay_cnt,
  coalesce(sp.store_cnt, 0) AS paying_store_cnt,
  coalesce(sp.store_paid_amt, 0) AS store_paid_amt
FROM cand c
LEFT JOIN public.vendors v ON trim(v.code) = c.vcode
LEFT JOIN store_pay sp ON sp.vcode = c.vcode
LEFT JOIN recv r ON r.vcode = c.vcode
ORDER BY store_paid_amt DESC;
