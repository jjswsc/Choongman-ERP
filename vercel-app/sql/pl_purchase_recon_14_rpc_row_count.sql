-- 손익 매입 RPC(get_stock_logs_purchase_agg)가 매장·월별로 몇 행을 돌려주는지 — 조회 전용
-- 1000행을 넘는 매장은 수정 전 손익 화면에서 매입이 잘렸던 곳(API 응답 상한).
-- 기간: 2026-11 (방콕 00:00 = UTC 전날 17:00)
SELECT
  loc AS store,
  (
    SELECT COUNT(*)
    FROM public.get_stock_logs_purchase_agg(
      ARRAY['Inbound'],
      TIMESTAMPTZ '2026-10-31 17:00:00+00',
      TIMESTAMPTZ '2026-11-30 17:00:00+00',
      ARRAY['%' || loc || '%'],
      NULL
    )
  ) AS rpc_rows
FROM unnest(ARRAY[
  'CM Union Mall', 'CM Silom', 'CM MBK', 'CM The street', 'CM Ekkamai', 'CM Huamak',
  'CM True Digital', 'CM Seacon Srinakarin', 'CM Future Park', 'CM Bangna', 'CM Asoke', 'CM Phuket'
]) AS loc
ORDER BY rpc_rows DESC;
