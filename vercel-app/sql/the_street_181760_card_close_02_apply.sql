-- 적용 — order #181760 카드 140฿ 마감 (테이블 12)
-- 전제: EDC 슬립에 140฿ 승인 확인됨. 미승인·미결제이면 실행 금지(이중청구/매출 왜곡).
-- POS에서「ปิดบิลด้วยเลขอนุมัติ」로 처리 가능하면 SQL보다 POS 우선.
-- 단일 주문 1건만. 영업 중 Realtime으로 플로어에서 테이블이 비워질 수 있음.

BEGIN;

UPDATE public.pos_orders o
SET
  payment_card = 140,
  status = 'completed',
  paid_at = coalesce(o.paid_at, now())
WHERE o.id = 181760
  AND o.store_code ILIKE '%the street%'
  AND lower(coalesce(o.status, '')) = 'ready'
  AND o.total::numeric = 140
  AND (
    coalesce(o.payment_cash, 0) + coalesce(o.payment_card, 0)
    + coalesce(o.payment_qr, 0) + coalesce(o.payment_other, 0)
    + coalesce(o.payment_delivery_app, 0) + coalesce(o.payment_crypto, 0)
  )::numeric = 0;

COMMIT;

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('the_street_181760_card_close_02_apply.sql')
    ON CONFLICT (file_name) DO UPDATE
    SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
