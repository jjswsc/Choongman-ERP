-- 시콘: POS·배달 정산 입금이 가맹 미수(Receive)로 잡힌 오연결 — 미리보기
-- 삭제 대상만 표시. 장기채권·가맹 FARWELL 인보이스 수금·선수금 상계는 제외.
-- ★ 영업 중 실행 OK (SELECT)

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
WHERE rt.store_name = 'CM Seacon Srinakarin'
  AND rt.ref_type = 'Receive'
  AND rt.id <> 975  -- 장기채권 유지
  AND coalesce(rt.memo, '') !~ '선수금 상계'
  AND (
    coalesce(bt.memo, '') ~* 'รับเงินจากการขาย|CHOONGMAN CH|401017334509|401017334517|แกร็บแท็กซี่|Grab|ไลน์ เพย์|LINE Pay|Line Pay'
    OR coalesce(rt.memo, '') ~* 'รับเงินจากการขาย|CHOONGMAN CH|401017334509|401017334517|แกร็บแท็กซี่|Grab|ไลน์ เพย์|LINE Pay|Line Pay'
  )
ORDER BY rt.trans_date, rt.id;
