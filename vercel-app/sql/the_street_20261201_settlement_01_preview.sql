-- 1/3 조회 — CM The street 개점 불가 확인 (변경 없음)
-- 증상 2026-12-01 06:05: เปิดร้าน บันทึก → 「วันนี้ปิดยอดไปแล้ว…」
-- 화면 영업일 01-Dec-2026 / 집계창 2026-12-01 06:00–2026-12-02 06:00
-- 결과 해석: 12-01 행 없음 + 11-30 closed=true(정상) → 11-30 마감 해제 금지.
--           다음은 02_seed_open.sql 로 12-01 개점 행 생성.

SELECT
  id,
  store_code,
  settle_date,
  closed,
  cash_actual,
  cash_amt,
  card_amt,
  qr_amt,
  delivery_app_amt,
  updated_at,
  left(coalesce(memo, ''), 200) AS memo_head
FROM public.pos_settlements
WHERE store_code ILIKE '%The street%'
  AND settle_date BETWEEN '2026-11-29' AND '2026-12-02'
ORDER BY settle_date DESC, id;
