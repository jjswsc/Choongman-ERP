-- 마라시 거래처 코드 통합 미리보기: 1067·ม-002 → 1030(Sweet potato noodles) — 조회 전용
-- 02_apply 전에 건수와 대상 행을 확인한다.
WITH src AS (
  SELECT trim(code) AS code, trim(coalesce(name, '')) AS name
  FROM public.vendors
  WHERE trim(code) IN ('1067', 'ม-002')
)
SELECT 'bank_transactions' AS tbl, COUNT(*) AS cnt,
       round(sum(abs(amount::numeric)), 2) AS amount,
       min(trans_date::date)::text AS first_date, max(trans_date::date)::text AS last_date
FROM public.bank_transactions WHERE trim(coalesce(vendor_code, '')) IN (SELECT code FROM src)
UNION ALL
SELECT 'payable_transactions', COUNT(*), round(sum(amount::numeric), 2),
       min(left(trans_date::text, 10)), max(left(trans_date::text, 10))
FROM public.payable_transactions WHERE trim(coalesce(vendor_code, '')) IN (SELECT code FROM src)
UNION ALL
SELECT 'petty_cash_transactions', COUNT(*), round(sum(abs(amount::numeric)), 2),
       min(left(trans_date::text, 10)), max(left(trans_date::text, 10))
FROM public.petty_cash_transactions WHERE trim(coalesce(vendor_code, '')) IN (SELECT code FROM src)
UNION ALL
SELECT 'inbound_batches', COUNT(*), round(sum(coalesce(total_amount, 0)::numeric), 2),
       min(left(batch_date::text, 10)), max(left(batch_date::text, 10))
FROM public.inbound_batches
WHERE trim(coalesce(vendor_code, '')) IN (SELECT code FROM src)
   OR trim(coalesce(vendor_name, '')) IN (SELECT name FROM src)
UNION ALL
SELECT 'stock_logs(Inbound vendor_target)', COUNT(*), NULL,
       min((log_date AT TIME ZONE 'Asia/Bangkok')::date)::text, max((log_date AT TIME ZONE 'Asia/Bangkok')::date)::text
FROM public.stock_logs
WHERE log_type = 'Inbound'
  AND (trim(coalesce(vendor_target, '')) IN (SELECT code FROM src)
       OR trim(coalesce(vendor_target, '')) IN (SELECT name FROM src))
UNION ALL
SELECT 'items.vendor', COUNT(*), NULL, NULL, NULL
FROM public.items
WHERE trim(coalesce(vendor, '')) IN (SELECT code FROM src)
   OR trim(coalesce(vendor, '')) IN (SELECT name FROM src)
UNION ALL
SELECT 'item_vendors', COUNT(*), NULL, NULL, NULL
FROM public.item_vendors WHERE trim(coalesce(vendor_code, '')) IN (SELECT code FROM src)
UNION ALL
SELECT 'purchase_orders', COUNT(*), NULL, NULL, NULL
FROM public.purchase_orders WHERE trim(coalesce(vendor_code, '')) IN (SELECT code FROM src);
