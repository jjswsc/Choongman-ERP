-- allocate_voucher_document_no: PMV 접두 허용 (ใบสำคัญจ่าย)
-- 기존 PV/PP 동작 유지. Supabase SQL Editor에서 실행

CREATE OR REPLACE FUNCTION public.allocate_voucher_document_no(p_prefix text, p_yyyymm text)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  v_prefix text := upper(regexp_replace(coalesce(p_prefix, ''), '[^A-Za-z]', '', 'g'));
  v_ym text := regexp_replace(coalesce(p_yyyymm, ''), '[^0-9]', '', 'g');
  v_key text;
  v_seq integer;
BEGIN
  IF v_prefix NOT IN ('PV', 'PP', 'PMV') THEN
    RAISE EXCEPTION 'allocate_voucher_document_no: prefix must be PV, PP, or PMV, got %', p_prefix;
  END IF;
  IF length(v_ym) <> 6 THEN
    RAISE EXCEPTION 'allocate_voucher_document_no: yyyymm must be 6 digits, got %', p_yyyymm;
  END IF;

  v_key := v_prefix || v_ym;

  INSERT INTO public.expense_document_seq (yyyymm, last_seq, updated_at)
  VALUES (v_key, 1, now())
  ON CONFLICT (yyyymm) DO UPDATE
    SET last_seq = public.expense_document_seq.last_seq + 1,
        updated_at = now()
  RETURNING last_seq INTO v_seq;

  RETURN v_prefix || v_ym || lpad(v_seq::text, 4, '0');
END;
$$;

COMMENT ON FUNCTION public.allocate_voucher_document_no(text, text) IS
  '접두(PV/PP/PMV)+월별 순번 증가 후 PVyyyymmNNNN / PPyyyymmNNNN / PMVyyyymmNNNN 반환';

COMMENT ON TABLE public.expense_document_seq IS '문서번호 월별 순번 (키=PV202610|PP202610|PMV202611|구형 202610)';

GRANT EXECUTE ON FUNCTION public.allocate_voucher_document_no(text, text) TO anon, authenticated, service_role;

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('payment_voucher_02_allocate_pmv.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
