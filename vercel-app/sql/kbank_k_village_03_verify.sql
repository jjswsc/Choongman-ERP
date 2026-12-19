-- 3/3 검증 — K-Village MID=942 Shop=00013 skip=false cashier
-- 이것만 복사 → Run.

SELECT
  store_code,
  kbank_skip_api_for_qr,
  kbank_merchant_id,
  kbank_partner_shop_id,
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
