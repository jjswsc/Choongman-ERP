-- =============================================================================
-- 손익 매입 대조 5/5 — 본사(CM Office) 거래처별·월별: 창고 입고 vs 통장 매입대금 (조회 전용)
-- 본사 손익 규칙: 같은 달 입고가 있는 거래처는 통장 매입대금을 통째로 제외, 입고 없으면 통장분 반영
-- → 입고가 일부만 입력된 거래처는 (지급 − 입고) 차액이 손익에서 사라질 수 있음
-- Supabase SQL Editor에 이 블록만 붙여넣기 → Run
-- =============================================================================

WITH params AS (
  SELECT DATE '2026-10-01' AS d0, DATE '2026-11-30' AS d1
),
inb AS (
  SELECT
    lower(trim(coalesce(nullif(trim(ib.vendor_code), ''), ib.vendor_name, ''))) AS vendor_key,
    to_char(left(trim(ib.batch_date::text), 10)::date, 'YYYY-MM') AS ym,
    sum(coalesce(ib.total_amount, 0)::numeric) AS inbound_gross
  FROM public.inbound_batches ib
  CROSS JOIN params p
  WHERE left(trim(ib.batch_date::text), 10)::date BETWEEN p.d0 AND p.d1
    AND coalesce(ib.location, '') ~* 'office|본사|입고등록|warehouse|창고|^hq$'
  GROUP BY 1, 2
),
bank AS (
  SELECT
    lower(trim(coalesce(nullif(trim(bt.vendor_code), ''), '__unknown__'))) AS vendor_key,
    to_char(
      CASE
        WHEN nullif(trim(bt.expense_date::text), '') IS NOT NULL
          THEN left(trim(bt.expense_date::text), 10)::date
        ELSE bt.trans_date::date
      END,
      'YYYY-MM'
    ) AS ym,
    sum(greatest(0, abs(bt.amount::numeric) - coalesce(link.linked, 0))) AS bank_net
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
    AND coalesce(nullif(trim(ba.store), ''), nullif(trim(bt.store), ''), '') ~* 'office|본사|입고등록|^hq$'
    AND CASE
          WHEN nullif(trim(bt.expense_date::text), '') IS NOT NULL
            THEN left(trim(bt.expense_date::text), 10)::date
          ELSE bt.trans_date::date
        END BETWEEN p.d0 AND p.d1
  GROUP BY 1, 2
),
keys AS (
  SELECT vendor_key, ym FROM inb
  UNION SELECT vendor_key, ym FROM bank
)
SELECT
  k.ym,
  k.vendor_key AS vendor_code,
  v.name AS vendor_name,
  round(coalesce(i.inbound_gross, 0), 2) AS hq_inbound_gross,
  round(coalesce(b.bank_net, 0), 2) AS hq_bank_purchase_payment_net,
  CASE
    WHEN coalesce(i.inbound_gross, 0) > 0 THEN '입고 반영 / 통장 제외'
    WHEN coalesce(b.bank_net, 0) > 0 THEN '입고 없음 / 통장 반영'
    ELSE '-'
  END AS pl_rule,
  round(
    CASE
      WHEN coalesce(i.inbound_gross, 0) > 0 THEN coalesce(b.bank_net, 0) - coalesce(i.inbound_gross, 0)
      ELSE 0
    END,
    2
  ) AS bank_over_inbound_lost_in_pl
FROM keys k
LEFT JOIN inb i ON i.vendor_key = k.vendor_key AND i.ym = k.ym
LEFT JOIN bank b ON b.vendor_key = k.vendor_key AND b.ym = k.ym
LEFT JOIN public.vendors v ON lower(trim(v.code)) = k.vendor_key
ORDER BY k.ym, abs(coalesce(b.bank_net, 0) - coalesce(i.inbound_gross, 0)) DESC;
