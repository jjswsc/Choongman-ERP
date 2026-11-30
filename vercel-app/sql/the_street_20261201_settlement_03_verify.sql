-- 3/3 검증 — CM The street 2026-12-01 개점 행 (변경 없음)
-- 기대: settle_date=2026-12-01 · closed=false · cash_actual=5000

SELECT
  id,
  store_code,
  settle_date,
  closed,
  cash_actual,
  cash_actual_denoms,
  left(coalesce(memo, ''), 160) AS memo_head,
  updated_at
FROM public.pos_settlements
WHERE store_code = 'CM The street'
  AND settle_date = '2026-12-01';
ORDER BY id;
