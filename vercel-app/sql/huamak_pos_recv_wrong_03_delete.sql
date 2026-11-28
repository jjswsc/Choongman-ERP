-- CM Huamak: POS·LINE 오연결 Receive 2건 삭제 (미리보기 확인됨)
-- receivable_id 3479, 4911 / 합 -4,954.08
-- ★ 통장·분개 유지, Receive만 삭제

BEGIN;

DELETE FROM public.receivable_transactions
WHERE id IN (3479, 4911)
  AND store_name IN ('CM Huamak', 'Huamak')
  AND ref_type = 'Receive';

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('huamak_pos_recv_wrong_03_delete.sql')
    ON CONFLICT (file_name) DO UPDATE
    SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;

COMMIT;
