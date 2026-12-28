-- 생일 쿠폰(CMHBDCOUPON) 유효기간 연장 전 확인
SELECT
  c.code,
  c.valid_to AS coupon_valid_to,
  count(i.id) FILTER (WHERE i.status = 'issued') AS issued_count,
  min(i.expires_at) FILTER (WHERE i.status = 'issued') AS issued_expires_min,
  max(i.expires_at) FILTER (WHERE i.status = 'issued') AS issued_expires_max
FROM public.pos_coupons c
LEFT JOIN public.member_coupon_issues i ON i.coupon_code = c.code
WHERE c.code = 'CMHBDCOUPON'
GROUP BY c.code, c.valid_to;
