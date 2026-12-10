-- 손익 매입 RPC 가 Union Mall 2026-11 Polar Bear 로 돌려주는 금액 — 조회 전용
-- 기대값: 입고 원장 합계 68,330 (매입 62,077 + 비용 품목 6,253).
-- 여기서 이미 3.8만 근처면 → 배포된 RPC 정의가 repo 와 다름(단가 기준 등)
-- 여기서 6.8만이면 → RPC 는 정상, 손익 앱 로직에서 빠짐
SELECT
  r.vendor_target,
  COUNT(*) AS groups,
  round(sum(r.line_qty), 2) AS qty,
  round(sum(r.line_amount), 2) AS rpc_amount
FROM public.get_stock_logs_purchase_agg(
  ARRAY['Inbound'],
  TIMESTAMPTZ '2026-10-31 17:00:00+00',
  TIMESTAMPTZ '2026-11-30 17:00:00+00',
  ARRAY['%CM Union Mall%'],
  NULL
) r
WHERE r.vendor_target ILIKE '%polar%'
GROUP BY r.vendor_target;
