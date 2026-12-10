-- Union Mall 2026-11 Polar Bear 입고: 품목별 손익 분류(매입 vs 비용) — 조회 전용
-- 손익 규칙: 품목 account_subject_id 가 type=expense 이고 p_and_l_section<>'cost' 이면 매입이 아니라 「비용」
-- 금액 = 수량 × coalesce(invoice_unit_price, unit_cost, items.cost) (손익 RPC 와 동일)
-- is_deleted 줄도 따로 표시(손익 RPC 는 삭제 플래그를 거르지 않음)
WITH params AS (
  SELECT DATE '2026-11-01' AS d0, DATE '2026-11-30' AS d1, 'cm union mall'::text AS store_key
)
SELECT
  CASE
    WHEN s2.id IS NULL THEN '매입(계정 없음)'
    WHEN lower(coalesce(s2.type, '')) = 'expense' AND lower(coalesce(s2.p_and_l_section, '')) <> 'cost'
      THEN '비용으로 빠짐'
    ELSE '매입'
  END AS pl_routing,
  s2.code AS subject_code,
  s2.name AS subject_name,
  s.item_code,
  max(s.item_name) AS item_name,
  bool_or(coalesce(s.is_deleted, false)) AS has_deleted_rows,
  COUNT(*) AS lines,
  round(sum(abs(s.qty::numeric)), 2) AS qty,
  round(sum(abs(s.qty::numeric) * coalesce(s.invoice_unit_price, s.unit_cost, i.cost, 0)::numeric), 2) AS amount
FROM public.stock_logs s
CROSS JOIN params p
LEFT JOIN public.items i ON i.code = s.item_code
LEFT JOIN public.account_subjects s2 ON s2.id = i.account_subject_id
WHERE s.log_type = 'Inbound'
  AND lower(trim(s.location)) = p.store_key
  AND (s.log_date AT TIME ZONE 'Asia/Bangkok')::date BETWEEN p.d0 AND p.d1
  AND s.vendor_target ILIKE '%polar%'
GROUP BY 1, 2, 3, 4
ORDER BY 1, amount DESC;
