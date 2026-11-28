-- 시콘: 통장 없는 Receive 전체 (장기채권 등)

SELECT
  rt.id,
  left(trim(rt.trans_date::text), 10) AS recv_date,
  round(rt.amount::numeric, 2) AS amount,
  left(coalesce(rt.memo, ''), 120) AS memo,
  rt.ref_id,
  rt.invoice_no
FROM public.receivable_transactions rt
WHERE rt.store_name = 'CM Seacon Srinakarin'
  AND rt.ref_type = 'Receive'
  AND rt.bank_transaction_id IS NULL
ORDER BY rt.amount ASC;
