-- =============================================================================
-- 손익 매입 대조 2/5 — 매장별: 지급했는데 손익 매입·비용 어디에도 없는 통장 매입대금 (조회 전용)
-- 조건: purchase_payment 출금, 입고연결 차감 후 잔액 > 0, 본사 거래처 아님,
--       같은 매장·같은 달·같은 거래처 직접 입고 없음 (2026-10부터 매장 손익 미반영)
-- Supabase SQL Editor에 이 블록만 붙여넣기 → Run
-- =============================================================================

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
  CROSS JOIN params p
  WHERE s.log_type = 'Inbound'
    AND coalesce(s.is_deleted, false) = false
    AND (s.log_date AT TIME ZONE 'Asia/Bangkok')::date BETWEEN p.d0 AND p.d1
  GROUP BY 1, 2, 3
),
orphan AS (
  SELECT b.*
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
  store_key AS store,
  ym,
  COUNT(*) AS orphan_cnt,
  COUNT(DISTINCT vendor_code) AS vendor_cnt,
  round(sum(net_amt), 2) AS orphan_amount_not_in_pl
FROM orphan
GROUP BY 1, 2
ORDER BY orphan_amount_not_in_pl DESC;
