-- PMV bank_account 컬럼 적용 여부 확인 (읽기 전용)
-- Supabase SQL Editor에서 이것만 복사 → Run

SELECT
  c.column_name,
  c.data_type,
  c.is_nullable
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.table_name = 'payment_vouchers'
  AND c.column_name IN ('bank_account_id', 'bank_account_label')
ORDER BY c.column_name;
