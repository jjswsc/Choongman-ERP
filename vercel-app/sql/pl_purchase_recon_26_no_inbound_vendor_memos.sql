-- 입고 없이 「매입 대금」 출금만 있는 거래처 메모 — 원가(입고/5111)·비용·자산 중 무엇인지 판단용 — 조회 전용
-- Thai ICE·Common View(얼음?), Silom Shopee, มอร์แดนบรีท, L&J 엔지니어링(asia commerce 공사?), 기타 소액
SELECT
  bt.id,
  bt.trans_date::text AS dt,
  coalesce(nullif(trim(ba.store), ''), bt.store) AS store,
  trim(bt.vendor_code) AS vendor_code,
  abs(bt.amount::numeric) AS amount,
  concat_ws(' | ', bt.memo, bt.note) AS detail
FROM public.bank_transactions bt
LEFT JOIN public.bank_accounts ba ON ba.id = bt.account_id
WHERE bt.trans_type = 'withdraw'
  AND bt.category = 'purchase_payment'
  AND bt.trans_date::date >= DATE '2026-10-01'
  AND (
    trim(coalesce(bt.vendor_code, '')) IN ('1068', '1063', 'มอร-1944', 'แอล-001', '1054', 'สยาม-001', '1087', 'ไอ-001')
    OR (trim(coalesce(bt.vendor_code, '')) = '1073' AND coalesce(ba.store, bt.store, '') ILIKE '%silom%')
    OR (trim(coalesce(bt.vendor_code, '')) IN ('1021', '1025', '1024') AND coalesce(ba.store, bt.store, '') ILIKE '%asia commerce%')
  )
ORDER BY vendor_code, store, bt.trans_date;
