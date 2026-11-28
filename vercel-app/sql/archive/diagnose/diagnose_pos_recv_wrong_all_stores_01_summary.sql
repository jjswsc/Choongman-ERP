-- 전 매장: POS·배달 정산 입금이 가맹 미수(Receive)로 잡힌 오연결 요약
-- (시콘과 동일 패턴)

SELECT
  rt.store_name,
  count(*) AS wrong_recv_rows,
  round(sum(rt.amount)::numeric, 2) AS wrong_recv_sum,
  round((-1 * sum(rt.amount))::numeric, 2) AS outstanding_restored_if_deleted,
  (
    SELECT round(coalesce(sum(x.amount), 0)::numeric, 2)
    FROM public.receivable_transactions x
    WHERE x.store_name = rt.store_name
  ) AS current_outstanding
FROM public.receivable_transactions rt
LEFT JOIN public.bank_transactions bt ON bt.id = rt.bank_transaction_id
WHERE rt.ref_type = 'Receive'
  AND coalesce(rt.memo, '') !~ '선수금 상계|장기채권'
  AND (
    coalesce(bt.memo, '') ~* 'รับเงินจากการขาย|CHOONGMAN CH|401017334509|401017334517|แกร็บแท็กซี่|Grab|ไลน์ เพย์|LINE Pay|Line Pay'
    OR coalesce(rt.memo, '') ~* 'รับเงินจากการขาย|CHOONGMAN CH|401017334509|401017334517|แกร็บแท็กซี่|Grab|ไลน์ เพย์|LINE Pay|Line Pay'
  )
GROUP BY rt.store_name
ORDER BY wrong_recv_sum ASC;
