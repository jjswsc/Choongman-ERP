-- 통합된 중복 거래처(메모 '[통합→…]') 중 어느 테이블에서도 쓰이지 않는 것만 거래처 마스터에서 삭제
-- 01_preview 에서 ref_count = 0 목록 확인 후 실행. 데이터가 남은 거래처는 건너뛴다(NOTICE 로 표시).
-- pos_orders 는 건드리지 않음(POS Realtime·자동인쇄 영향 없음).
BEGIN;

DO $$
DECLARE
  v record;
  c record;
  n int;
  total int;
  deleted int := 0;
BEGIN
  FOR v IN
    SELECT trim(code) AS code, coalesce(nullif(trim(name), ''), trim(code)) AS name
    FROM public.vendors
    WHERE coalesce(memo, '') LIKE '[통합→%'
  LOOP
    total := 0;
    FOR c IN
      SELECT cl.table_name, cl.column_name
      FROM information_schema.columns cl
      JOIN information_schema.tables t
        ON t.table_schema = cl.table_schema AND t.table_name = cl.table_name AND t.table_type = 'BASE TABLE'
      WHERE cl.table_schema = 'public'
        AND cl.table_name <> 'vendors'
        AND cl.column_name IN ('vendor_code', 'vendor_target', 'vendor_name', 'vendor')
        AND cl.data_type IN ('text', 'character varying')
    LOOP
      EXECUTE format('SELECT COUNT(*) FROM public.%I WHERE trim(%I) IN ($1, $2)', c.table_name, c.column_name)
        INTO n USING v.code, v.name;
      total := total + n;
    END LOOP;

    IF total = 0 THEN
      DELETE FROM public.vendors WHERE trim(code) = v.code AND coalesce(memo, '') LIKE '[통합→%';
      deleted := deleted + 1;
    ELSE
      RAISE NOTICE '건너뜀 % (%): 참조 %건', v.code, v.name, total;
    END IF;
  END LOOP;
  RAISE NOTICE '삭제 %건', deleted;
END $$;

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('vendor_cleanup_merged_02_delete.sql')
    ON CONFLICT (file_name) DO UPDATE
    SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;

COMMIT;
