-- 재직(미삭제) · 카시콘 외 은행 등록 직원 명단
SELECT
  id,
  employee_code,
  store,
  name,
  nick,
  employment_status,
  bank_name,
  account_number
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
  AND btrim(coalesce(bank_name, '')) <> ''
  AND bank_name NOT ILIKE '%kasikorn%'
  AND bank_name NOT ILIKE '%kbank%'
  AND bank_name NOT ILIKE '%k-bank%'
  AND bank_name NOT ILIKE '%กสิกร%'
ORDER BY store NULLS LAST, name, id;
