-- Heng Charoen Intertrade 가 C.A.P.(1021) 로 잘못 통합된 행 — 조회 전용 (통장 1 + 미지급 2 예상)
SELECT 'bank' AS src, t.id, t.trans_date::text AS dt, t.amount::numeric AS amount, t.vendor_code, concat_ws(' | ', t.memo, t.note) AS detail
FROM public.bank_transactions t
WHERE t.id = 18459
UNION ALL
SELECT 'payable', p.id, p.trans_date, p.amount, p.vendor_code, concat_ws(' | ', p.ref_type, p.ref_id::text, p.memo)
FROM public.payable_transactions p
WHERE trim(p.vendor_code) = '1021'
  AND abs(p.amount) = 22363
  AND p.trans_date LIKE '2026-11%'
ORDER BY 1, 2;
