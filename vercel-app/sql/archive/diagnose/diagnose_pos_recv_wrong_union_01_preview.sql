-- CM Union Mall: POS·Grab·LINE → 미수 Receive 오연결 상세 (금액 큼 — 삭제 전 필수 확인)

SELECT
  rt.id AS receivable_id,
  left(trim(rt.trans_date::text), 10) AS recv_date,
  round(rt.amount::numeric, 2) AS amount,
  rt.bank_transaction_id AS bank_id,
  coalesce(bt.category, '') AS bank_category,
  left(coalesce(bt.memo, rt.memo, ''), 120) AS memo,
  CASE
    WHEN coalesce(bt.memo, rt.memo, '') ~* 'รับเงินจากการขาย|CHOONGMAN CH|401017334509|401017334517'
      THEN 'pos_card_alipay'
    WHEN coalesce(bt.memo, rt.memo, '') ~* 'แกร็บแท็กซี่|Grab'
      THEN 'grab'
    WHEN coalesce(bt.memo, rt.memo, '') ~* 'ไลน์ เพย์|LINE Pay|Line Pay'
      THEN 'line_pay'
    ELSE 'other_channel'
  END AS wrong_kind
FROM public.receivable_transactions rt
LEFT JOIN public.bank_transactions bt ON bt.id = rt.bank_transaction_id
WHERE rt.store_name = 'CM Union Mall'
  AND rt.ref_type = 'Receive'
  AND coalesce(rt.memo, '') !~ '선수금 상계|장기채권'
  AND (
    coalesce(bt.memo, '') ~* 'รับเงินจากการขาย|CHOONGMAN CH|401017334509|401017334517|แกร็บแท็กซี่|Grab|ไลน์ เพย์|LINE Pay|Line Pay'
    OR coalesce(rt.memo, '') ~* 'รับเงินจากการขาย|CHOONGMAN CH|401017334509|401017334517|แกร็บแท็กซี่|Grab|ไลน์ เพย์|LINE Pay|Line Pay'
  )
ORDER BY rt.amount ASC
LIMIT 80;
