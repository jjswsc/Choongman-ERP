-- 재직(미삭제) 직원 bank_name 분포
-- 카시콘 외 은행 파악 전, 실제 저장된 은행명 문자열을 확인합니다.
SELECT
  coalesce(nullif(btrim(bank_name), ''), '(empty)') AS bank_name,
  count(*) AS cnt
FROM public.employees
WHERE deleted_at IS NULL
  AND (
    lower(coalesce(employment_status, '')) IN ('active', 'leave', 'suspended')
    OR (
      coalesce(btrim(employment_status), '') = ''
      AND (resign_date IS NULL OR resign_date > (timezone('Asia/Bangkok', now()))::date)
    )
    OR (
      lower(coalesce(employment_status, '')) = 'resigned'
      AND resign_date IS NOT NULL
      AND resign_date > (timezone('Asia/Bangkok', now()))::date
    )
  )
GROUP BY 1
ORDER BY cnt DESC, bank_name;
