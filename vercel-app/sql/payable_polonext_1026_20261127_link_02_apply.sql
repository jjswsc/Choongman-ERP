-- Polonext (1026) 2026-11-27 입고 15,408 를 통장 지급 2건에 연결
-- 미리보기(01)에서 입고 1건·지급 2건이 맞을 때만 실행
-- 지급일(11-04, 11-26)이 입고일(11-27)보다 앞이어도 그 입고에 붙인다.
-- pos_orders 는 수정하지 않음. 매입채무 연결 테이블만 INSERT (영업 중 실행 가능)
-- 건수가 1·2가 아니면 예외로 멈추고 아무 것도 넣지 않는다.

DO $$
DECLARE
  v_accrual_id bigint;
  v_batch_id bigint;
  v_accrual_count int;
  v_pay_count int;
BEGIN
  SELECT COUNT(*)::int, MIN(pt.id), MIN(pt.ref_id)
    INTO v_accrual_count, v_accrual_id, v_batch_id
  FROM public.payable_transactions pt
  WHERE pt.ref_type = 'Inbound'
    AND lower(trim(coalesce(pt.vendor_code, ''))) = '1026'
    AND left(pt.trans_date::text, 10) = '2026-11-27'
    AND abs(abs(coalesce(pt.amount, 0)) - 15408) <= 0.02;

  IF v_accrual_count <> 1 OR v_accrual_id IS NULL THEN
    RAISE EXCEPTION 'Polonext inbound 2026-11-27 15408 count is %, expected 1', v_accrual_count;
  END IF;

  SELECT COUNT(*)::int INTO v_pay_count
  FROM public.payable_transactions pt
  LEFT JOIN public.bank_transactions bt ON bt.id = pt.bank_transaction_id
  WHERE pt.ref_type = 'Payment'
    AND lower(trim(coalesce(pt.vendor_code, ''))) = '1026'
    AND (
      (
        left(coalesce(bt.trans_date::text, pt.trans_date::text), 10) = '2026-11-04'
        AND abs(abs(coalesce(bt.amount, pt.amount, 0)) - 6163.20) <= 0.02
      )
      OR (
        left(coalesce(bt.trans_date::text, pt.trans_date::text), 10) = '2026-11-26'
        AND abs(abs(coalesce(bt.amount, pt.amount, 0)) - 9244.80) <= 0.02
      )
    );

  IF v_pay_count <> 2 THEN
    RAISE EXCEPTION 'Polonext payment count is %, expected 2 (6163.20 on 2026-11-04 and 9244.80 on 2026-11-26)', v_pay_count;
  END IF;

  INSERT INTO public.payable_settlement_links (payment_id, accrual_id)
  SELECT pt.id, v_accrual_id
  FROM public.payable_transactions pt
  LEFT JOIN public.bank_transactions bt ON bt.id = pt.bank_transaction_id
  WHERE pt.ref_type = 'Payment'
    AND lower(trim(coalesce(pt.vendor_code, ''))) = '1026'
    AND (
      (
        left(coalesce(bt.trans_date::text, pt.trans_date::text), 10) = '2026-11-04'
        AND abs(abs(coalesce(bt.amount, pt.amount, 0)) - 6163.20) <= 0.02
      )
      OR (
        left(coalesce(bt.trans_date::text, pt.trans_date::text), 10) = '2026-11-26'
        AND abs(abs(coalesce(bt.amount, pt.amount, 0)) - 9244.80) <= 0.02
      )
    )
  ON CONFLICT (payment_id, accrual_id) DO NOTHING;

  IF v_batch_id IS NOT NULL THEN
    INSERT INTO public.bank_transaction_inbound_links (bank_transaction_id, inbound_batch_id, amount)
    SELECT pt.bank_transaction_id, v_batch_id, round(abs(coalesce(pt.amount, 0))::numeric, 2)
    FROM public.payable_transactions pt
    LEFT JOIN public.bank_transactions bt ON bt.id = pt.bank_transaction_id
    WHERE pt.ref_type = 'Payment'
      AND pt.bank_transaction_id IS NOT NULL
      AND lower(trim(coalesce(pt.vendor_code, ''))) = '1026'
      AND (
        (
          left(coalesce(bt.trans_date::text, pt.trans_date::text), 10) = '2026-11-04'
          AND abs(abs(coalesce(bt.amount, pt.amount, 0)) - 6163.20) <= 0.02
        )
        OR (
          left(coalesce(bt.trans_date::text, pt.trans_date::text), 10) = '2026-11-26'
          AND abs(abs(coalesce(bt.amount, pt.amount, 0)) - 9244.80) <= 0.02
        )
      )
    ON CONFLICT (bank_transaction_id, inbound_batch_id) DO NOTHING;
  END IF;

  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('payable_polonext_1026_20261127_link_02_apply.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
