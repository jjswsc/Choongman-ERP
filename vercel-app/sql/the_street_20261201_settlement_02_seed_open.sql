-- 2/2 적용 — CM The street 2026-12-01 개점(시재) 행 생성
-- 조회 결과: 12-01 행 없음 · 11-30 closed=true(정상 야간 마감, 해제 금지)
-- 증상: เปิดร้าน 화면은 01-Dec-2026인데 저장이 마감된 11-30으로 가서 「ปิดยอดไปแล้ว」
-- 본 SQL로 12-01 cash_actual=5000 · closed=false 를 넣어 주문·개점 게이트 즉시 해제.
-- 권종은 매장 화면(100×31+…=5,000) 기준. 영업 중 Realtime 영수증 재인쇄 없음(pos_settlements).

INSERT INTO public.pos_settlements (
  store_code,
  settle_date,
  cash_actual,
  cash_actual_denoms,
  cash_amt,
  card_amt,
  qr_amt,
  delivery_app_amt,
  other_amt,
  memo,
  closed,
  updated_at
)
VALUES (
  'CM The street',
  '2026-12-01',
  5000,
  '{"1000":0,"500":0,"100":31,"50":6,"20":16,"10":23,"5":68,"2":2,"1":206}'::jsonb,
  0,
  0,
  0,
  0,
  0,
  'HQ seed open 2026-12-01 · unblock เปิดร้าน (do not unclose 2026-11-30)',
  false,
  now()
)
ON CONFLICT (store_code, settle_date) DO UPDATE
SET
  cash_actual = EXCLUDED.cash_actual,
  cash_actual_denoms = EXCLUDED.cash_actual_denoms,
  closed = false,
  memo = CASE
    WHEN coalesce(public.pos_settlements.memo, '') = '' THEN EXCLUDED.memo
    ELSE public.pos_settlements.memo || E'\n' || EXCLUDED.memo
  END,
  updated_at = now()
WHERE public.pos_settlements.closed IS DISTINCT FROM false
   OR public.pos_settlements.cash_actual IS NULL;

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('the_street_20261201_settlement_02_seed_open.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
