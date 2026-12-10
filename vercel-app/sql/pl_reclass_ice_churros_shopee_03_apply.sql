-- 통장 출금 재분류 (bank_transactions 만 수정, pos_orders 무관)
--  ① Lhinghuii's Churros(1029) 10건·ICE STORE(1079) 6건: purchase_payment → expense + 5111 Food Raw Materials
--     → 매장 손익 「매입(원가)」에 반영. 얼음은 메모의 「ด.N / เดือนN」 달 말일을 인식일(expense_date)로.
--  ② asia commerce 신규 매장 오픈 구입 7건(110,013): purchase_payment → expense + 1490 Other Fixed Assets
--     (출금관리 「자산」 출금과 같은 저장 형태) → 손익 제외, 매입 대조에서도 빠짐.
-- 대상이 전부 purchase_payment 상태가 아니면 전체 취소.
BEGIN;

DO $$
DECLARE
  n int;
BEGIN
  SELECT count(*) INTO n FROM public.bank_transactions
  WHERE category = 'purchase_payment'
    AND id IN (20853, 16391, 15669, 20359, 15959, 18908, 16045, 19752, 15331, 16305,
               15274, 20264, 17810, 15399, 17666, 20283,
               18190, 19316, 18743, 19646, 19648, 19763, 19762);
  IF n <> 23 THEN
    RAISE EXCEPTION '대상 건수 불일치: %건 (예상 23건)', n;
  END IF;

  UPDATE public.bank_transactions
  SET category = 'expense', account_subject_id = 8106
  WHERE id IN (20853, 16391, 15669, 20359, 15959, 18908, 16045, 19752, 15331, 16305,
               15274, 20264, 17810, 15399, 17666, 20283);

  UPDATE public.bank_transactions SET expense_date = '2026-09-30' WHERE id IN (15274, 15399) AND expense_date IS NULL;
  UPDATE public.bank_transactions SET expense_date = '2026-10-31' WHERE id IN (17810, 17666) AND expense_date IS NULL;
  UPDATE public.bank_transactions SET expense_date = '2026-11-30' WHERE id IN (20264, 20283) AND expense_date IS NULL;

  UPDATE public.bank_transactions
  SET category = 'expense', account_subject_id = 5016
  WHERE id IN (18190, 19316, 18743, 19646, 19648, 19763, 19762);

  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('pl_reclass_ice_churros_shopee_03_apply.sql')
    ON CONFLICT (file_name) DO UPDATE
    SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;

COMMIT;
