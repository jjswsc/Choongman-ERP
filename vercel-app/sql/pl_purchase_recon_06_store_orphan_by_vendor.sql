-- 매장 고아 매입대금(손익 미반영) 거래처별 상세 — 조회 전용
-- ever_inbound_cnt = 0 이면 그 매장에 해당 거래처 입고가 한 번도 없음(입고 미등록 습관)
-- ever_inbound_cnt > 0 이면 월 경계(시점 차) 또는 거래처명 표기 불일치 가능
WITH params AS (
  SELECT DATE '2026-10-01' AS d0, DATE '2026-11-30' AS d1
),
hq_codes AS (
  SELECT lower(trim(code)) AS code
  FROM public.vendors
  WHERE lower(trim(coalesce(code, ''))) = 'hq'
     OR lower(trim(coalesce(type, ''))) LIKE '%본사%'
     OR lower(trim(coalesce(type, ''))) LIKE '%head office%'
     OR lower(trim(coalesce(type, ''))) = 'hq'
     OR coalesce(name, '') ~* '\(head office\)|\(본사\)'
),
bank_pp AS (
  SELECT
    bt.id AS bank_id,
    lower(trim(coalesce(nullif(trim(ba.store), ''), nullif(trim(bt.store), ''), '(미지정)'))) AS store_key,
    to_char(
      CASE
        WHEN nullif(trim(bt.expense_date::text), '') IS NOT NULL
          THEN left(trim(bt.expense_date::text), 10)::date
        ELSE bt.trans_date::date
      END,
      'YYYY-MM'
    ) AS ym,
    coalesce(nullif(trim(bt.vendor_code), ''), '__unknown__') AS vendor_code,
    left(coalesce(nullif(trim(bt.memo), ''), ''), 40) AS memo,
    greatest(0, abs(bt.amount::numeric) - coalesce(link.linked, 0)) AS net_amt
  FROM public.bank_transactions bt
  CROSS JOIN params p
  LEFT JOIN public.bank_accounts ba ON ba.id = bt.account_id
  LEFT JOIN LATERAL (
    SELECT sum(abs(l.amount::numeric)) AS linked
    FROM public.bank_transaction_inbound_links l
    WHERE l.bank_transaction_id = bt.id
  ) link ON true
  WHERE bt.trans_type = 'withdraw'
    AND bt.category = 'purchase_payment'
    AND CASE
          WHEN nullif(trim(bt.expense_date::text), '') IS NOT NULL
            THEN left(trim(bt.expense_date::text), 10)::date
          ELSE bt.trans_date::date
        END BETWEEN p.d0 AND p.d1
),
inb AS (
  SELECT
    lower(trim(s.location)) AS store_key,
    to_char((s.log_date AT TIME ZONE 'Asia/Bangkok')::date, 'YYYY-MM') AS ym,
    lower(trim(coalesce(s.vendor_target, ''))) AS vendor_raw
  FROM public.stock_logs s
  WHERE s.log_type = 'Inbound'
    AND coalesce(s.is_deleted, false) = false
  GROUP BY 1, 2, 3
),
orphan AS (
  SELECT b.*, v.name AS vendor_name
  FROM bank_pp b
  LEFT JOIN public.vendors v ON lower(trim(v.code)) = lower(trim(b.vendor_code))
  WHERE b.net_amt > 0
    AND lower(trim(b.vendor_code)) NOT IN (SELECT code FROM hq_codes)
    AND b.store_key !~* 'office|본사|입고등록|warehouse|창고|^hq$'
    AND NOT EXISTS (
      SELECT 1 FROM inb i
      WHERE i.store_key = b.store_key
        AND i.ym = b.ym
        AND (
          i.vendor_raw = lower(trim(b.vendor_code))
          OR i.vendor_raw = lower(trim(coalesce(v.name, '')))
        )
    )
)
SELECT
  o.store_key AS store,
  o.vendor_code,
  o.vendor_name,
  string_agg(DISTINCT o.ym, ',') AS months,
  COUNT(*) AS pay_cnt,
  round(sum(o.net_amt), 2) AS orphan_amount,
  (
    SELECT COUNT(*) FROM inb i
    WHERE i.store_key = o.store_key
      AND (
        i.vendor_raw = lower(trim(o.vendor_code))
        OR i.vendor_raw = lower(trim(coalesce(o.vendor_name, '')))
      )
  ) AS ever_inbound_cnt,
  (array_agg(DISTINCT o.memo))[1:5] AS sample_memos
FROM orphan o
GROUP BY o.store_key, o.vendor_code, o.vendor_name
ORDER BY orphan_amount DESC
LIMIT 100;
