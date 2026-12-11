-- 통합된 중복 거래처(메모 '[통합→…]') 중 남은 데이터가 있는지 확인 — 조회 전용
-- public 스키마에서 vendor_code / vendor_target / vendor_name / vendor 컬럼을 가진 모든 테이블을 검사한다.
-- ref_count = 0 인 행만 vendor_cleanup_merged_02_delete.sql 에서 삭제된다.
WITH cand AS (
  SELECT trim(code) AS code, coalesce(nullif(trim(name), ''), trim(code)) AS name, memo
  FROM public.vendors
  WHERE coalesce(memo, '') LIKE '[통합→%'
),
cols AS (
  SELECT c.table_name, c.column_name
  FROM information_schema.columns c
  JOIN information_schema.tables t
    ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
  WHERE c.table_schema = 'public'
    AND c.table_name <> 'vendors'
    AND c.column_name IN ('vendor_code', 'vendor_target', 'vendor_name', 'vendor')
    AND c.data_type IN ('text', 'character varying')
),
refs AS (
  SELECT cand.code, cols.table_name || '.' || cols.column_name AS col,
    (xpath('/row/c/text()', query_to_xml(format(
      'SELECT COUNT(*) AS c FROM public.%I WHERE trim(%I) IN (%L, %L)',
      cols.table_name, cols.column_name, cand.code, cand.name), false, true, '')))[1]::text::int AS n
  FROM cand CROSS JOIN cols
)
SELECT cand.code, cand.name, left(cand.memo, 30) AS memo,
  COALESCE(SUM(r.n), 0) AS ref_count,
  string_agg(r.col || '=' || r.n, ', ') FILTER (WHERE r.n > 0) AS where_used
FROM cand LEFT JOIN refs r ON r.code = cand.code
GROUP BY cand.code, cand.name, cand.memo
ORDER BY ref_count DESC, cand.code;
