-- 시콘: POS·배달 오연결 Receive 합계 (삭제 시 미수 잔액 복원 규모)

WITH wrong AS (
  SELECT rt.amount
  FROM public.receivable_transactions rt
  LEFT JOIN public.bank_transactions bt ON bt.id = rt.bank_transaction_id
  WHERE rt.store_name = 'CM Seacon Srinakarin'
    AND rt.ref_type = 'Receive'
    AND rt.id <> 975
    AND coalesce(rt.memo, '') !~ '선수금 상계'
    AND (
      coalesce(bt.memo, '') ~* 'รับเงินจากการขาย|CHOONGMAN CH|401017334509|401017334517|แกร็บแท็กซี่|Grab|ไลน์ เพย์|LINE Pay|Line Pay'
      OR coalesce(rt.memo, '') ~* 'รับเงินจากการขาย|CHOONGMAN CH|401017334509|401017334517|แกร็บแท็กซี่|Grab|ไลน์ เพย์|LINE Pay|Line Pay'
    )
),
cur AS (
  SELECT coalesce(sum(amount), 0) AS outstanding
  FROM public.receivable_transactions
  WHERE store_name = 'CM Seacon Srinakarin'
)
SELECT
  (SELECT count(*) FROM wrong) AS recv_rows,
  round((SELECT coalesce(sum(amount), 0) FROM wrong)::numeric, 2) AS recv_sum,
  round((-1 * (SELECT coalesce(sum(amount), 0) FROM wrong))::numeric, 2) AS outstanding_restored_if_deleted,
  round((SELECT outstanding FROM cur)::numeric, 2) AS current_outstanding,
  round(((SELECT outstanding FROM cur) - (SELECT coalesce(sum(amount), 0) FROM wrong))::numeric, 2) AS projected_outstanding_after_delete
;
