-- =============================================================================
-- 손익 매입 대조 4/5 — 이중 의심: 같은 매장·같은 달·같은 거래처에 입고 + 시재 원가계정 지출 (조회 전용)
-- 시재 원가계정 지출은 입고와 중복제거 없이 손익 매입에 더해짐
-- Supabase SQL Editor에 이 블록만 붙여넣기 → Run
-- =============================================================================

WITH params AS (
  SELECT DATE '2026-10-01' AS d0, DATE '2026-11-30' AS d1
),
cost_subj AS (
  SELECT id FROM public.account_subjects
  WHERE lower(coalesce(p_and_l_section, '')) = 'cost'
),
petty AS (
  SELECT
    lower(trim(pc.store)) AS store_key,
    to_char(left(trim(pc.trans_date::text), 10)::date, 'YYYY-MM') AS ym,
    lower(trim(coalesce(pc.vendor_code, ''))) AS vendor_code,
    COUNT(*) AS petty_cnt,
    sum(abs(pc.amount::numeric)) AS petty_amt
  FROM public.petty_cash_transactions pc
  CROSS JOIN params p
  WHERE pc.trans_type = 'expense'
    AND pc.account_subject_id IN (SELECT id FROM cost_subj)
    AND left(trim(pc.trans_date::text), 10)::date BETWEEN p.d0 AND p.d1
    AND trim(coalesce(pc.vendor_code, '')) <> ''
  GROUP BY 1, 2, 3
),
inb AS (
  SELECT
    lower(trim(s.location)) AS store_key,
    to_char((s.log_date AT TIME ZONE 'Asia/Bangkok')::date, 'YYYY-MM') AS ym,
    lower(trim(coalesce(s.vendor_target, ''))) AS vendor_raw,
    sum(abs(s.qty::numeric) * coalesce(s.invoice_unit_price, s.unit_cost, i.cost, 0)::numeric) AS inbound_amt
  FROM public.stock_logs s
  CROSS JOIN params p
  LEFT JOIN public.items i ON i.code = s.item_code
  WHERE s.log_type = 'Inbound'
    AND coalesce(s.is_deleted, false) = false
    AND (s.log_date AT TIME ZONE 'Asia/Bangkok')::date BETWEEN p.d0 AND p.d1
  GROUP BY 1, 2, 3
)
SELECT
  pt.store_key AS store,
  pt.ym,
  pt.vendor_code,
  v.name AS vendor_name,
  pt.petty_cnt,
  round(pt.petty_amt, 2) AS petty_cost_amt,
  round(sum(i.inbound_amt), 2) AS inbound_supply_amt
FROM petty pt
LEFT JOIN public.vendors v ON lower(trim(v.code)) = pt.vendor_code
JOIN inb i
  ON i.store_key = pt.store_key
 AND i.ym = pt.ym
 AND (i.vendor_raw = pt.vendor_code OR i.vendor_raw = lower(trim(coalesce(v.name, ''))))
GROUP BY 1, 2, 3, 4, 5, 6
ORDER BY petty_cost_amt DESC
LIMIT 50;
