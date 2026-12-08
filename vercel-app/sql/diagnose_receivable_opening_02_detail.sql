-- =============================================================================
-- 미수금 기초이월(Opening) 상세 목록 (조회 전용)
-- 목적: 금액·메모·입력시각 확인. 수동 「기초 이월」 기본 메모는 '기초이월'
-- Supabase SQL Editor에 이 블록만 붙여넣기 → Run
-- =============================================================================

SELECT
  rt.id,
  trim(rt.store_name) AS store_name,
  left(trim(rt.trans_date::text), 10) AS trans_date,
  ROUND(rt.amount::numeric, 2) AS amount,
  coalesce(rt.memo, '') AS memo,
  (rt.created_at AT TIME ZONE 'Asia/Bangkok') AS created_at_bkk,
  rt.bank_transaction_id,
  rt.ref_id
FROM public.receivable_transactions rt
WHERE rt.ref_type = 'Opening'
ORDER BY rt.created_at DESC NULLS LAST, rt.id DESC
LIMIT 200;
