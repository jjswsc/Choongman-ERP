-- 더치페이 손님별 즉시 결제 기록 (「일부 결제」 = 손님 1명분 현금·카드 EDC·KBank QR 승인)
-- Supabase SQL Editor에서 이것만 복사 → Run
-- 새 테이블만 만든다. pos_orders 는 건드리지 않음 · Realtime 구독 대상 아님 → 영업 중 실행 가능

CREATE TABLE IF NOT EXISTS public.pos_order_split_payments (
  id bigserial PRIMARY KEY,
  store_code text NOT NULL,
  order_id bigint NULL,
  order_label text NULL,
  session_id text NOT NULL,
  person_index integer NOT NULL CHECK (person_index >= 0),
  person_count integer NOT NULL CHECK (person_count >= 1),
  split_mode text NOT NULL CHECK (split_mode IN ('amount', 'menu')),
  amount numeric(12, 2) NOT NULL DEFAULT 0,
  payment_cash numeric(12, 2) NOT NULL DEFAULT 0,
  payment_card numeric(12, 2) NOT NULL DEFAULT 0,
  payment_qr numeric(12, 2) NOT NULL DEFAULT 0,
  payment_other numeric(12, 2) NOT NULL DEFAULT 0,
  payment_snapshot jsonb NULL,
  linkpos_payment jsonb NULL,
  kbank_partner_txn_id text NULL,
  kbank_txn_no text NULL,
  split_state jsonb NULL,
  status text NOT NULL DEFAULT 'settled'
    CHECK (status IN ('settled', 'finalized', 'abandoned')),
  final_order_id bigint NULL,
  created_by text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  finalized_at timestamptz NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS pos_order_split_payments_session_person_uidx
  ON public.pos_order_split_payments (session_id, person_index)
  WHERE status <> 'abandoned';

CREATE INDEX IF NOT EXISTS pos_order_split_payments_open_order_idx
  ON public.pos_order_split_payments (store_code, order_id)
  WHERE status = 'settled';

CREATE INDEX IF NOT EXISTS pos_order_split_payments_created_idx
  ON public.pos_order_split_payments (store_code, created_at DESC);

ALTER TABLE public.pos_order_split_payments ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.pos_order_split_payments IS
  '더치페이 손님별 즉시 결제. settled=승인됨·주문 미마감, finalized=주문 결제 완료에 합산됨, abandoned=직원이 처음부터 다시 선택.';
COMMENT ON COLUMN public.pos_order_split_payments.split_state IS
  '결제 모달 진행 상태(메뉴 배정·인원별 결제액) — 모달을 닫았다 다시 열 때 이어서 진행';

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('pos_order_split_payments_01_table.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
