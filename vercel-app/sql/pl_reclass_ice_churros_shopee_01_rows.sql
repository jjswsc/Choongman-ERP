-- ICE STORE·Lhinghuii's Churros(원가로 반영할 출금) + asia commerce Shopee(신규 매장 오픈 구입) — 조회 전용
-- 2026-10 이후 매장 손익은 category=purchase_payment 출금을 넣지 않음 → 지금은 손익에 빠져 있음
SELECT
  bt.id,
  bt.trans_date::text AS dt,
  coalesce(nullif(trim(ba.store), ''), bt.store) AS store,
  trim(bt.vendor_code) AS vendor_code,
  abs(bt.amount::numeric) AS amount,
  bt.category,
  a.code AS subject_code,
  a.name AS subject_name,
  concat_ws(' | ', bt.memo, bt.note) AS detail
FROM public.bank_transactions bt
LEFT JOIN public.bank_accounts ba ON ba.id = bt.account_id
LEFT JOIN public.account_subjects a ON a.id = bt.account_subject_id
WHERE bt.trans_type = 'withdraw'
  AND bt.trans_date::date >= DATE '2026-10-01'
  AND (
    trim(coalesce(bt.vendor_code, '')) IN ('1079', '1029')
    OR (trim(coalesce(bt.vendor_code, '')) = '1073' AND coalesce(ba.store, bt.store, '') ILIKE '%asia commerce%')
  )
ORDER BY bt.vendor_code, store, bt.trans_date;
