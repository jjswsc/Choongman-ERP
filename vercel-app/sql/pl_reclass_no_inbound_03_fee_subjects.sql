-- 회계 수수료(มอร์แดนบรีท 6,760 × 2, Huamak·Seacon)에 쓸 비용 계정 후보 — 조회 전용
SELECT a.id, a.code, a.name, a.type, a.p_and_l_section
FROM public.account_subjects a
WHERE a.type = 'expense'
  AND lower(coalesce(a.p_and_l_section, '')) <> 'cost'
  AND (a.name ~* 'account|audit|professional|consult|service fee|บัญชี|สอบบัญชี|วิชาชีพ|ที่ปรึกษา')
ORDER BY a.code;
