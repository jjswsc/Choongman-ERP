-- 1/3 미리보기 — K-Village KBank MID
-- 이것만 복사 → Run. UPDATE 없음.

SELECT
  store_code,
  kbank_skip_api_for_qr,
  kbank_merchant_id,
  kbank_partner_shop_id,
  kbank_terminal_id,
  pos_qr_display_mode
FROM pos_printer_settings
WHERE store_code IN (
    'CM K-Village',
    'CM K Village',
    'K-Village',
    'K Village',
    '1089'
  )
   OR store_code ILIKE '%K-Village%'
   OR store_code ILIKE '%K Village%'
ORDER BY store_code;
