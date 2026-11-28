-- 시콘 미수 갭: 월별 발생(Order/PO/Credit) vs 수금(Receive)
-- outstanding 누적이 언제부터 음수로 갔는지 확인

SELECT
  left(trim(trans_date::text), 7) AS ym,
  round(sum(CASE WHEN ref_type = 'Order' THEN amount ELSE 0 END)::numeric, 2) AS order_amt,
  round(sum(CASE WHEN ref_type = 'AccountingPO' THEN amount ELSE 0 END)::numeric, 2) AS apo_amt,
  round(sum(CASE WHEN ref_type = 'CreditApply' THEN amount ELSE 0 END)::numeric, 2) AS credit_amt,
  round(sum(CASE WHEN ref_type = 'Receive' THEN amount ELSE 0 END)::numeric, 2) AS receive_amt,
  round(sum(amount)::numeric, 2) AS net_month,
  round(sum(sum(amount)) OVER (ORDER BY left(trim(trans_date::text), 7))::numeric, 2) AS running_outstanding
FROM public.receivable_transactions
WHERE store_name = 'CM Seacon Srinakarin'
GROUP BY 1
ORDER BY 1;
