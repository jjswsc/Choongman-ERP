-- CM Union Mall: 오연결 종류별 합계

SELECT
  CASE
    WHEN coalesce(bt.memo, rt.memo, '') ~* 'รับเงินจากการขาย|CHOONGMAN|4010'
      THEN 'pos_card_alipay'
    WHEN coalesce(bt.memo, rt.memo, '') ~* 'แกร็บแท็กซี่|Grab'
      THEN 'grab'
    WHEN coalesce(bt.memo, rt.memo, '') ~* 'ไลน์ เพย์|LINE Pay|Line Pay'
      THEN 'line_pay'
    ELSE 'other_channel'
  END AS wrong_kind,
  count(*) AS rows,
  round(sum(rt.amount)::numeric, 2) AS sum_amount
FROM public.receivable_transactions rt
LEFT JOIN public.bank_transactions bt ON bt.id = rt.bank_transaction_id
WHERE rt.store_name = 'CM Union Mall'
  AND rt.ref_type = 'Receive'
  AND coalesce(rt.memo, '') !~ '선수금 상계|장기채권'
  AND (
    coalesce(bt.memo, '') ~* 'รับเงินจากการขาย|CHOONGMAN CH|401017334509|401017334517|แกร็บแท็กซี่|Grab|ไลน์ เพย์|LINE Pay|Line Pay'
    OR coalesce(rt.memo, '') ~* 'รับเงินจากการขาย|CHOONGMAN CH|401017334509|401017334517|แกร็บแท็กซี่|Grab|ไลน์ เพย์|LINE Pay|Line Pay'
  )
GROUP BY 1
ORDER BY sum_amount ASC;
