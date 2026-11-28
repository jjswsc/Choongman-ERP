-- 시콘: POS 매출 입금이 receivable_receive 로 잡힌 후보
-- (카드매출 รับเงินจากการขาย / CHOONGMAN CH 등)

SELECT
  rt.id AS receivable_id,
  left(trim(rt.trans_date::text), 10) AS recv_date,
  round(rt.amount::numeric, 2) AS amount,
  rt.bank_transaction_id,
  left(coalesce(bt.memo, rt.memo, ''), 120) AS memo
FROM public.receivable_transactions rt
LEFT JOIN public.bank_transactions bt ON bt.id = rt.bank_transaction_id
WHERE rt.store_name = 'CM Seacon Srinakarin'
  AND rt.ref_type = 'Receive'
  AND (
    coalesce(bt.memo, '') ~* 'รับเงินจากการขาย|CHOONGMAN CH|401017334509'
    OR coalesce(rt.memo, '') ~* 'รับเงินจากการขาย|CHOONGMAN CH|401017334509'
  )
ORDER BY rt.trans_date, rt.id;
