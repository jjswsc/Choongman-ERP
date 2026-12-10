-- Union Mall 2026-11 Polar Bear 입고가 언제 등록됐는지(입고일 vs 등록 시각) — 조회 전용
-- 오늘 밤 보충 등록분이 있으면 손익 화면 새로고침 후 매입이 늘어난다.
SELECT
  ib.id AS batch_id,
  left(ib.batch_date::text, 10) AS batch_date,
  trim(ib.vendor_name) AS vendor_name,
  round(coalesce(ib.total_amount, 0)::numeric, 2) AS total_amount,
  to_char(ib.created_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI') AS created_bkk
FROM public.inbound_batches ib
WHERE lower(trim(ib.location)) = 'cm union mall'
  AND ib.vendor_name ILIKE '%polar%'
  AND left(ib.batch_date::text, 10) BETWEEN '2026-11-01' AND '2026-11-30'
ORDER BY ib.created_at DESC;
