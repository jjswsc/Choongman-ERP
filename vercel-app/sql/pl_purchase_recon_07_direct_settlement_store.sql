-- 직접정산 거래처(vendors.direct_settlement, 지두방 등): 매장 수령(손익 매입) vs 매장 통장 지급 — 조회 전용
-- 손익은 매장 Inbound 중 items.vendor 가 직접정산 거래처인 품목을 「From HQ」여도 매입으로 넣는다.
-- 단가: invoice_unit_price, 없으면 items.price (손익 directSettlementStoreUnitPrice 와 근사)
WITH params AS (
  SELECT DATE '2026-10-01' AS d0, DATE '2026-11-30' AS d1
),
dv AS (
  SELECT code, name, gps_name
  FROM public.vendors
  WHERE coalesce(direct_settlement, false) = true
),
dv_ident AS (
  SELECT trim(code) AS ident, trim(code) AS vcode FROM dv WHERE trim(coalesce(code, '')) <> ''
  UNION SELECT trim(name), trim(code) FROM dv WHERE trim(coalesce(name, '')) <> ''
  UNION SELECT trim(gps_name), trim(code) FROM dv WHERE trim(coalesce(gps_name, '')) <> ''
),
recv AS (
  SELECT
    lower(trim(s.location)) AS store_key,
    to_char((s.log_date AT TIME ZONE 'Asia/Bangkok')::date, 'YYYY-MM') AS ym,
    di.vcode,
    sum(abs(s.qty::numeric) * coalesce(nullif(s.invoice_unit_price, 0), i.price, 0)::numeric) AS recv_amt
  FROM public.stock_logs s
  CROSS JOIN params p
  JOIN public.items i ON i.code = s.item_code
  JOIN dv_ident di ON di.ident = trim(coalesce(i.vendor, ''))
  WHERE s.log_type = 'Inbound'
    AND coalesce(s.is_deleted, false) = false
    AND (s.log_date AT TIME ZONE 'Asia/Bangkok')::date BETWEEN p.d0 AND p.d1
    AND coalesce(s.location, '') !~* 'office|본사|입고등록|warehouse|창고|^hq$'
  GROUP BY 1, 2, 3
),
paid AS (
  SELECT
    lower(trim(coalesce(nullif(trim(ba.store), ''), nullif(trim(bt.store), ''), '(미지정)'))) AS store_key,
    to_char(
      CASE
        WHEN nullif(trim(bt.expense_date::text), '') IS NOT NULL
          THEN left(trim(bt.expense_date::text), 10)::date
        ELSE bt.trans_date::date
      END,
      'YYYY-MM'
    ) AS ym,
    trim(bt.vendor_code) AS vcode,
    COUNT(*) AS pay_cnt,
    sum(abs(bt.amount::numeric)) AS paid_amt
  FROM public.bank_transactions bt
  CROSS JOIN params p
  LEFT JOIN public.bank_accounts ba ON ba.id = bt.account_id
  WHERE bt.trans_type = 'withdraw'
    AND bt.category = 'purchase_payment'
    AND trim(coalesce(bt.vendor_code, '')) IN (SELECT trim(code) FROM dv)
    AND CASE
          WHEN nullif(trim(bt.expense_date::text), '') IS NOT NULL
            THEN left(trim(bt.expense_date::text), 10)::date
          ELSE bt.trans_date::date
        END BETWEEN p.d0 AND p.d1
  GROUP BY 1, 2, 3
),
keys AS (
  SELECT store_key, ym, vcode FROM recv
  UNION SELECT store_key, ym, vcode FROM paid
)
SELECT
  k.store_key AS store,
  k.ym,
  k.vcode AS vendor_code,
  round(coalesce(r.recv_amt, 0), 2) AS pl_direct_recv_amt,
  coalesce(pd.pay_cnt, 0) AS pay_cnt,
  round(coalesce(pd.paid_amt, 0), 2) AS bank_paid_amt,
  round(coalesce(pd.paid_amt, 0) - coalesce(r.recv_amt, 0), 2) AS paid_minus_recv
FROM keys k
LEFT JOIN recv r ON r.store_key = k.store_key AND r.ym = k.ym AND r.vcode = k.vcode
LEFT JOIN paid pd ON pd.store_key = k.store_key AND pd.ym = k.ym AND pd.vcode = k.vcode
ORDER BY k.store_key, k.ym, k.vcode;
