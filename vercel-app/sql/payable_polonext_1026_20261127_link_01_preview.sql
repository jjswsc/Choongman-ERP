-- Polonext (1026) 2026-11-27 입고 15,408 ↔ 통장 지급 2건 연결 미리보기
-- 출금 2026-11-04 6,163.20 + 2026-11-26 9,244.80 = 15,408.00
-- 조회만. 영업 중 실행 가능 (pos_orders 를 수정하지 않음)
-- 결과가 입고 1건, 지급 2건이면 02_apply 를 실행한다.

SELECT
  'inbound' AS kind,
  pt.id AS payable_id,
  pt.ref_id AS inbound_batch_id,
  NULL::bigint AS bank_transaction_id,
  left(pt.trans_date::text, 10) AS trans_date,
  pt.amount,
  left(coalesce(pt.memo, ''), 80) AS memo
FROM public.payable_transactions pt
WHERE pt.ref_type = 'Inbound'
  AND lower(trim(coalesce(pt.vendor_code, ''))) = '1026'
  AND left(pt.trans_date::text, 10) = '2026-11-27'
  AND abs(abs(coalesce(pt.amount, 0)) - 15408) <= 0.02
UNION ALL
SELECT
  'payment',
  pt.id,
  NULL::bigint,
  pt.bank_transaction_id,
  left(coalesce(bt.trans_date::text, pt.trans_date::text), 10),
  pt.amount,
  left(coalesce(bt.memo, pt.memo, ''), 80)
FROM public.payable_transactions pt
LEFT JOIN public.bank_transactions bt ON bt.id = pt.bank_transaction_id
WHERE pt.ref_type = 'Payment'
  AND lower(trim(coalesce(pt.vendor_code, ''))) = '1026'
  AND (
    (
      left(coalesce(bt.trans_date::text, pt.trans_date::text), 10) = '2026-11-04'
      AND abs(abs(coalesce(bt.amount, pt.amount, 0)) - 6163.20) <= 0.02
    )
    OR (
      left(coalesce(bt.trans_date::text, pt.trans_date::text), 10) = '2026-11-26'
      AND abs(abs(coalesce(bt.amount, pt.amount, 0)) - 9244.80) <= 0.02
    )
  )
ORDER BY kind, trans_date, payable_id;
