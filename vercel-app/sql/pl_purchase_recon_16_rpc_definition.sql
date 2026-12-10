-- 배포된 get_stock_logs_purchase_agg 함수 본문 확인 — 조회 전용
SELECT pg_get_functiondef(p.oid) AS definition
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = 'get_stock_logs_purchase_agg';
