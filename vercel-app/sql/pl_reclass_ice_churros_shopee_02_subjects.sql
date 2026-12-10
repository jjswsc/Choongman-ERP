-- 재분류에 쓸 계정 후보: 손익 원가(type=expense, p_and_l_section=cost) + 자산 계정 — 조회 전용
SELECT a.id, a.code, a.name, a.type, a.p_and_l_section
FROM public.account_subjects a
WHERE (a.type = 'expense' AND lower(coalesce(a.p_and_l_section, '')) = 'cost')
   OR a.type = 'asset'
ORDER BY a.type DESC, a.code;
