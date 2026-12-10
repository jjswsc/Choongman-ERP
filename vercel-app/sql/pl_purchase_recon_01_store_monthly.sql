-- =============================================================================
-- 손익 매입 대조 1/5 — 매장별·월별: 손익 매입 소스 vs 실제 지급 (조회 전용)
-- 손익 매입(매장) = 직접 입고(공급가) + 본사 출고 + 시재/통장 원가계정 지출
-- 실제 지급 중 purchase_payment(통장 매입대금)는 2026-10부터 매장 손익에서 제외됨
-- 기간을 바꾸려면 params만 수정. Supabase SQL Editor에 이 블록만 붙여넣기 → Run
-- =============================================================================

WITH params AS (
  SELECT DATE '2026-10-01' AS d0, DATE '2026-11-30' AS d1
),
cost_subj AS (
  SELECT id FROM public.account_subjects
  WHERE lower(coalesce(p_and_l_section, '')) = 'cost'
),
inb AS (
  SELECT
    lower(trim(s.location)) AS store_key,
    to_char((s.log_date AT TIME ZONE 'Asia/Bangkok')::date, 'YYYY-MM') AS ym,
    sum(abs(s.qty::numeric) * coalesce(s.invoice_unit_price, s.unit_cost, i.cost, 0)::numeric) AS amt
  FROM public.stock_logs s
  CROSS JOIN params p
  LEFT JOIN public.items i ON i.code = s.item_code
  WHERE s.log_type = 'Inbound'
    AND coalesce(s.is_deleted, false) = false
    AND (s.log_date AT TIME ZONE 'Asia/Bangkok')::date BETWEEN p.d0 AND p.d1
    AND coalesce(s.location, '') !~* 'office|본사|입고등록|warehouse|창고'
    AND coalesce(trim(s.location), '') NOT IN ('', 'HQ')
    AND lower(trim(coalesce(s.vendor_target, ''))) <> 'from hq'
  GROUP BY 1, 2
),
hq_out AS (
  SELECT
    lower(trim(s.vendor_target)) AS store_key,
    to_char((s.log_date AT TIME ZONE 'Asia/Bangkok')::date, 'YYYY-MM') AS ym,
    sum(abs(s.qty::numeric) * coalesce(s.invoice_unit_price, i.price, 0)::numeric) AS amt
  FROM public.stock_logs s
  CROSS JOIN params p
  LEFT JOIN public.items i ON i.code = s.item_code
  WHERE s.log_type IN ('Outbound', 'ForceOutbound')
    AND coalesce(s.is_deleted, false) = false
    AND (s.log_date AT TIME ZONE 'Asia/Bangkok')::date BETWEEN p.d0 AND p.d1
    AND coalesce(s.location, '') ~* 'office|본사|입고등록|warehouse|창고|^hq$'
    AND coalesce(trim(s.vendor_target), '') <> ''
    AND coalesce(s.vendor_target, '') !~* 'office|본사|입고등록|warehouse|창고|^hq$'
  GROUP BY 1, 2
),
bank AS (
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
    sum(CASE WHEN bt.category = 'purchase_payment' THEN abs(bt.amount::numeric) ELSE 0 END) AS bank_purchase_payment,
    sum(
      CASE
        WHEN bt.category = 'expense' AND bt.account_subject_id IN (SELECT id FROM cost_subj)
          THEN abs(bt.amount::numeric)
        ELSE 0
      END
    ) AS bank_cost_acct
  FROM public.bank_transactions bt
  CROSS JOIN params p
  LEFT JOIN public.bank_accounts ba ON ba.id = bt.account_id
  WHERE bt.trans_type = 'withdraw'
    AND bt.category IN ('purchase_payment', 'expense')
    AND CASE
          WHEN nullif(trim(bt.expense_date::text), '') IS NOT NULL
            THEN left(trim(bt.expense_date::text), 10)::date
          ELSE bt.trans_date::date
        END BETWEEN p.d0 AND p.d1
  GROUP BY 1, 2
),
petty AS (
  SELECT
    lower(trim(pc.store)) AS store_key,
    to_char(left(trim(pc.trans_date::text), 10)::date, 'YYYY-MM') AS ym,
    sum(CASE WHEN pc.account_subject_id IN (SELECT id FROM cost_subj) THEN abs(pc.amount::numeric) ELSE 0 END) AS petty_cost_acct,
    sum(CASE WHEN pc.account_subject_id IS NULL THEN abs(pc.amount::numeric) ELSE 0 END) AS petty_no_acct
  FROM public.petty_cash_transactions pc
  CROSS JOIN params p
  WHERE pc.trans_type = 'expense'
    AND left(trim(pc.trans_date::text), 10)::date BETWEEN p.d0 AND p.d1
  GROUP BY 1, 2
),
keys AS (
  SELECT store_key, ym FROM inb
  UNION SELECT store_key, ym FROM hq_out
  UNION SELECT store_key, ym FROM bank
  UNION SELECT store_key, ym FROM petty
)
SELECT
  k.store_key AS store,
  k.ym,
  round(coalesce(i.amt, 0), 2) AS pl_direct_inbound_supply,
  round(coalesce(h.amt, 0), 2) AS pl_hq_outbound,
  round(coalesce(pt.petty_cost_acct, 0), 2) AS pl_petty_cost_acct,
  round(coalesce(b.bank_cost_acct, 0), 2) AS pl_bank_cost_acct,
  round(
    coalesce(i.amt, 0) + coalesce(h.amt, 0) + coalesce(pt.petty_cost_acct, 0) + coalesce(b.bank_cost_acct, 0),
    2
  ) AS pl_purchase_est,
  round(coalesce(b.bank_purchase_payment, 0), 2) AS paid_bank_purchase_payment_not_in_pl,
  round(coalesce(pt.petty_no_acct, 0), 2) AS petty_no_acct_as_expense,
  round(coalesce(b.bank_purchase_payment, 0) - coalesce(i.amt, 0), 2) AS bank_paid_minus_direct_inbound
FROM keys k
LEFT JOIN inb i ON i.store_key = k.store_key AND i.ym = k.ym
LEFT JOIN hq_out h ON h.store_key = k.store_key AND h.ym = k.ym
LEFT JOIN bank b ON b.store_key = k.store_key AND b.ym = k.ym
LEFT JOIN petty pt ON pt.store_key = k.store_key AND pt.ym = k.ym
WHERE k.store_key !~* 'office|본사|입고등록|warehouse|창고|^hq$'
ORDER BY k.store_key, k.ym;
