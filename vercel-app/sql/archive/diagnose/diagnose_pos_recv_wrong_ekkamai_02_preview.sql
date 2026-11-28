-- CM Ekkamai: 엄격 패턴 오연결 상세

SELECT
  rt.id AS receivable_id,
  left(trim(rt.trans_date::text), 10) AS recv_date,
  round(rt.amount::numeric, 2) AS amount,
  rt.bank_transaction_id AS bank_id,
  left(coalesce(bt.memo, rt.memo, ''), 120) AS memo
FROM public.receivable_transactions rt
LEFT JOIN public.bank_transactions bt ON bt.id = rt.bank_transaction_id
WHERE rt.store_name IN ('CM Ekkamai', 'Ekkamai')
  AND rt.ref_type = 'Receive'
  AND coalesce(rt.memo, '') !~ '선수금 상계|장기채권'
  AND coalesce(bt.memo, rt.memo, '') !~* 'Transfer Deposit\s*\|\s*From\s+X[0-9]+\s+CHOONGMAN'
  AND (
    coalesce(bt.memo, rt.memo, '') ~* 'รับเงินจากการขาย'
    OR coalesce(bt.memo, rt.memo, '') ~* 'แกร็บแท็กซี่'
    OR coalesce(bt.memo, rt.memo, '') ~* 'ไลน์ เพย์|LINE Pay|Line Pay'
    OR coalesce(bt.memo, rt.memo, '') ~* '401017334509|401017334517|401060255275'
  )
ORDER BY rt.trans_date, rt.id;
