-- 시콘: 수동 수령·잔액 맞춤 후보 (통장 없음 / 장기채권 / 메모에 수동·맞춤 등)
-- 삭제 cutoff 날짜 확인용

SELECT
  rt.id,
  left(trim(rt.trans_date::text), 10) AS recv_date,
  round(rt.amount::numeric, 2) AS amount,
  rt.bank_transaction_id,
  left(coalesce(rt.memo, ''), 120) AS memo
FROM public.receivable_transactions rt
WHERE rt.store_name = 'CM Seacon Srinakarin'
  AND rt.ref_type = 'Receive'
  AND (
    rt.bank_transaction_id IS NULL
    OR coalesce(rt.memo, '') ~* '장기|수동|맞춤|조정|Opening|기초'
  )
ORDER BY rt.trans_date, rt.id;
