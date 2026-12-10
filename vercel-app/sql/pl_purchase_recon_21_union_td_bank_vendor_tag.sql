-- Union Mall · True Digital 2026-10~11 통장 매입대금 중 Polar Bear(1008)·Thai Agro(1076)·TPD(1007) 지급 건 — 조회 전용
-- 대조표에서 이 거래처들은 「지급 > 입고」, CP Axtra(1055)는 「입고 > 지급」 → 출금의 거래처 지정이 바뀐 것인지 memo 로 확인
SELECT
  coalesce(nullif(trim(ba.store), ''), bt.store) AS store,
  bt.trans_date,
  bt.vendor_code,
  abs(bt.amount::numeric) AS amount,
  bt.memo,
  bt.note,
  bt.id
FROM public.bank_transactions bt
LEFT JOIN public.bank_accounts ba ON ba.id = bt.account_id
WHERE bt.trans_type = 'withdraw'
  AND bt.category = 'purchase_payment'
  AND bt.trans_date::date BETWEEN DATE '2026-10-01' AND DATE '2026-11-30'
  AND trim(coalesce(bt.vendor_code, '')) IN ('1008', '1076', '1007')
  AND coalesce(nullif(trim(ba.store), ''), bt.store, '') ~* 'union|true digital'
ORDER BY 1, bt.vendor_code, bt.trans_date, bt.id;
