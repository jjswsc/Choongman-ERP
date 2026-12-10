-- 입고 없는 「매입 대금」 출금 재분류 18건 (bank_transactions 만 수정, pos_orders 무관)
--  5111 원가: 얼음(Common View·Thai ICE) 4건 — 메모의 대상 월 말일을 인식일로 / 타코 재료(Siam Food) 2건
--  5112 포장 원가: asia commerce 오픈 포장재(C.A.P.·Lucky Feel·Titan Com) 3건
--  5480 소모품 비용: 감열지(Power Pig 4건, CM Office JR Inter 1건)
--  5520 기타 비용: Silom 프린터 3,500
--  1490 기타 고정자산: Silom CCTV 6,650·냉동고 4,290
--  1464 건물 개량(자산): asia commerce L&J 전기·에어컨·배관 공사 2차 계약금 245,098.05
-- 대상이 전부 purchase_payment 가 아니거나 계정이 없으면 전체 취소.
BEGIN;

DO $$
DECLARE
  n int;
  s5480 bigint;
  s5520 bigint;
BEGIN
  SELECT count(*) INTO n FROM public.bank_transactions
  WHERE category = 'purchase_payment'
    AND id IN (15557, 15184, 17634, 20136, 17058, 20343,
               19326, 19325, 19328,
               20029, 16328, 20165, 20059, 20303,
               16040,
               19226, 19493,
               20843);
  IF n <> 18 THEN
    RAISE EXCEPTION '대상 건수 불일치: %건 (예상 18건)', n;
  END IF;

  SELECT min(id) INTO s5480 FROM public.account_subjects WHERE trim(code) = '5480' AND type = 'expense';
  SELECT min(id) INTO s5520 FROM public.account_subjects WHERE trim(code) = '5520' AND type = 'expense';
  IF s5480 IS NULL OR s5520 IS NULL THEN
    RAISE EXCEPTION '계정 5480/5520 을 찾지 못함';
  END IF;

  UPDATE public.bank_transactions SET category = 'expense', account_subject_id = 8106
  WHERE id IN (15557, 15184, 17634, 20136, 17058, 20343);
  UPDATE public.bank_transactions SET expense_date = '2026-09-30' WHERE id IN (15557, 15184) AND expense_date IS NULL;
  UPDATE public.bank_transactions SET expense_date = '2026-10-31' WHERE id = 17634 AND expense_date IS NULL;
  UPDATE public.bank_transactions SET expense_date = '2026-11-30' WHERE id = 20136 AND expense_date IS NULL;

  UPDATE public.bank_transactions SET category = 'expense', account_subject_id = 8107
  WHERE id IN (19326, 19325, 19328);

  UPDATE public.bank_transactions SET category = 'expense', account_subject_id = s5480
  WHERE id IN (20029, 16328, 20165, 20059, 20303);

  UPDATE public.bank_transactions SET category = 'expense', account_subject_id = s5520
  WHERE id = 16040;

  UPDATE public.bank_transactions SET category = 'expense', account_subject_id = 5016
  WHERE id IN (19226, 19493);

  UPDATE public.bank_transactions SET category = 'expense', account_subject_id = 16015
  WHERE id = 20843;

  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('pl_reclass_no_inbound_02_apply.sql')
    ON CONFLICT (file_name) DO UPDATE
    SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;

COMMIT;
