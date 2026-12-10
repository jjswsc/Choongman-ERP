-- 태국어 이름 통합 실행 여부 + Heng Charoen Intertrade 가 C.A.P.(1021) 로 잘못 합쳐졌는지 — 조회 전용
SELECT 'vendors ม-001 memo' AS chk, NULL::bigint AS id, NULL::text AS dt, NULL::numeric AS amount, memo AS detail
FROM public.vendors WHERE trim(code) = 'ม-001'
UNION ALL
SELECT 'bank 1021', bt.id, bt.trans_date::text, abs(bt.amount::numeric), concat_ws(' | ', bt.memo, bt.note)
FROM public.bank_transactions bt
WHERE trim(coalesce(bt.vendor_code, '')) = '1021'
  AND concat_ws(' ', bt.memo, bt.note) !~* 'c\.?\s*a\.?\s*p|ซี\s*\.?\s*เอ'
UNION ALL
SELECT 'payable 1021', p.id, left(coalesce(to_jsonb(p) ->> 'trans_date', to_jsonb(p) ->> 'created_at', ''), 10),
       abs(coalesce((to_jsonb(p) ->> 'amount')::numeric, 0)), coalesce(to_jsonb(p) ->> 'memo', '')
FROM public.payable_transactions p
WHERE trim(coalesce(p.vendor_code, '')) = '1021'
  AND coalesce(to_jsonb(p) ->> 'memo', '') ~* 'เฮง|heng'
ORDER BY 1, 3;
