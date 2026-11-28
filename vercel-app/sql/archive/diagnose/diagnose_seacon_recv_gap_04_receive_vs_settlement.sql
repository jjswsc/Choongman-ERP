-- receivable_receive 입금이 채널 정산에도 묶인 경우 (이중 처리)

SELECT
  bt.id AS bank_id,
  left(trim(bt.trans_date::text), 10) AS trans_date,
  round(bt.amount::numeric, 2) AS bank_amount,
  bt.category,
  left(coalesce(bt.memo, ''), 100) AS memo,
  round(sum(rt.amount)::numeric, 2) AS receive_sum,
  (
    SELECT count(*)::int
    FROM public.pos_channel_settlements pcs
    WHERE pcs.bank_transaction_id = bt.id
  ) AS settlement_links
FROM public.bank_transactions bt
JOIN public.receivable_transactions rt
  ON rt.bank_transaction_id = bt.id
 AND rt.ref_type = 'Receive'
 AND rt.store_name = 'CM Seacon Srinakarin'
WHERE bt.trans_type = 'deposit'
  AND EXISTS (
    SELECT 1 FROM public.pos_channel_settlements pcs WHERE pcs.bank_transaction_id = bt.id
  )
GROUP BY bt.id, bt.trans_date, bt.amount, bt.category, bt.memo
ORDER BY bt.trans_date DESC
LIMIT 100;
