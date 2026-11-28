-- 재직(미삭제) · 은행 등록됨 · 카시콘(Kasikorn/KBank/กสิกร)이 아닌 직원
-- bank_name별 소계 + 각 행에 total_non_kasikorn(전체 합) 표시
SELECT
  btrim(bank_name) AS bank_name,
  count(*) AS cnt,
  sum(count(*)) OVER () AS total_non_kasikorn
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
GROUP BY 1
ORDER BY cnt DESC, bank_name;
