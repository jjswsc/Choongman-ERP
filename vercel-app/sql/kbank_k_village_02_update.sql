-- 2/3 반영 — K-Village KBank QR 개통
-- pos_printer_settings만 수정. pos_orders 아님. POS Realtime 인쇄와 무관.
-- K-Village: KB000002387942 / SJGLB00013  (고객 모니터 있음 → cashier)
-- 이것만 복사 → Run.

BEGIN;

UPDATE pos_printer_settings
SET
  kbank_skip_api_for_qr = false,
  kbank_merchant_id = 'KB000002387942',
  kbank_partner_shop_id = 'SJGLB00013',
  pos_qr_display_mode = 'cashier'
WHERE store_code IN ('CM K-Village', 'CM K Village', 'K-Village', 'K Village', '1089')
   OR store_code ILIKE '%K-Village%'
   OR store_code ILIKE '%K Village%';

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('kbank_k_village_02_update.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;

COMMIT;
