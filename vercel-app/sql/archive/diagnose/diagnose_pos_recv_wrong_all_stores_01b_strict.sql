-- 전 매장: POS·배달 오연결 (엄격) — 가맹 계좌 Transfer Deposit 제외
-- 포함: รับเงินจากการขาย / Alipay·WeChat MID / Grab택시 / LINE Pay
-- 제외: Transfer Deposit From X#### CHOONGMAN… (가맹 B2B 송금)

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
  AND coalesce(bt.memo, rt.memo, '') !~* 'Transfer Deposit\s*\|\s*From\s+X[0-9]+\s+CHOONGMAN'
  AND (
    coalesce(bt.memo, rt.memo, '') ~* 'รับเงินจากการขาย'
    OR coalesce(bt.memo, rt.memo, '') ~* 'แกร็บแท็กซี่'
    OR coalesce(bt.memo, rt.memo, '') ~* 'ไลน์ เพย์|LINE Pay|Line Pay'
    OR coalesce(bt.memo, rt.memo, '') ~* '401017334509|401017334517|401060255275'
  )
GROUP BY rt.store_name
ORDER BY wrong_recv_sum ASC;
