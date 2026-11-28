-- Fang: บัญชีภาษี 2026-10
-- Supabase SQL Editor는 세미콜론마다 다른 실행이 되어 TEMP 테이블이 사라진다.
-- 그래서 전체를 DO 한 덩어리로 실행한다.
-- 1) 같은 지출에 PP/PV 가 있으면 EXP·JE- 세무 전표만 삭제 (expense_accruals 는 유지)
-- 2) 통장 실지급액과 같은 대변 2110 을 그 은행계좌(1010)로 변경
-- 3) 그 통장에 붙은 매입채무차변/현금대변 정산 전표만 삭제
-- 세무 월이 마감된 법인-월은 건너뜀. pos_orders 는 건드리지 않음.
-- 다시 실행해도 이미 바뀐 줄은 대상이 아님.

DO $fang$
BEGIN
  DROP TABLE IF EXISTS _dup_victim;
  DROP TABLE IF EXISTS _open;
  DROP TABLE IF EXISTS _settle;
  DROP TABLE IF EXISTS _settle_delete;

  CREATE TEMP TABLE _dup_victim AS
  SELECT v.id AS entry_id
  FROM public.journal_entries v
  WHERE v.book = 'tax'
    AND v.source_type = 'expense_accrual'
    AND v.source_id IS NOT NULL
    AND v.accounting_date >= '2026-10-01'
    AND v.accounting_date < '2026-11-01'
    AND v.entry_no ~* '^(EXP|JE-)'
    AND EXISTS (
      SELECT 1
      FROM public.journal_entries k
      WHERE k.book = 'tax'
        AND k.source_type = 'expense_accrual'
        AND k.source_id = v.source_id
        AND k.id <> v.id
        AND k.entry_no ~* '^(PP|PV)'
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.tax_accounting_periods p
      WHERE p.tax_entity_code = v.tax_entity_code
        AND p.year_month = to_char(v.accounting_date, 'YYYY-MM')
        AND p.is_closed IS TRUE
    );

  DELETE FROM public.journal_lines
  WHERE journal_entry_id IN (SELECT entry_id FROM _dup_victim);

  DELETE FROM public.journal_entries
  WHERE id IN (SELECT entry_id FROM _dup_victim);

  CREATE TEMP TABLE _open AS
  SELECT
    je.id AS journal_id,
    je.source_id,
    jl.id AS line_id,
    CASE
      WHEN btrim(coalesce(ba.bank_name, '')) <> ''
       AND btrim(coalesce(ba.name, '')) <> ''
       AND lower(btrim(ba.name)) <> lower(btrim(ba.bank_name))
       AND strpos(btrim(ba.name), btrim(ba.bank_name)) = 0
      THEN btrim(ba.bank_name) || ' · ' || btrim(ba.name)
      ELSE coalesce(nullif(btrim(ba.name), ''), nullif(btrim(ba.bank_name), ''), 'เงินฝากธนาคาร')
    END AS bank_label
  FROM public.journal_entries je
  JOIN public.journal_lines jl
    ON jl.journal_entry_id = je.id
   AND lower(jl.side) = 'credit'
   AND jl.account_code = '2110'
  JOIN LATERAL (
    SELECT
      round(sum(abs(pt.amount))::numeric, 2) AS paid_amount,
      count(DISTINCT bt.account_id) AS account_count,
      min(bt.account_id) AS account_id
    FROM public.payable_transactions pt
    JOIN public.bank_transactions bt ON bt.id = pt.bank_transaction_id
    WHERE pt.expense_accrual_id = je.source_id
      AND pt.ref_type = 'Payment'
      AND pt.amount < 0
      AND coalesce(pt.bank_transaction_id, 0) > 0
      AND coalesce(bt.note, '') NOT ILIKE '%source:expense_internal%'
      AND bt.account_id IS NOT NULL
  ) pay ON pay.account_count = 1
         AND pay.paid_amount IS NOT NULL
         AND abs(jl.amount - pay.paid_amount) <= 0.02
  JOIN public.bank_accounts ba ON ba.id = pay.account_id
  WHERE je.book = 'tax'
    AND je.source_type = 'expense_accrual'
    AND je.accounting_date >= '2026-10-01'
    AND je.accounting_date < '2026-11-01'
    AND NOT EXISTS (
      SELECT 1
      FROM public.tax_accounting_periods p
      WHERE p.tax_entity_code = je.tax_entity_code
        AND p.year_month = to_char(je.accounting_date, 'YYYY-MM')
        AND p.is_closed IS TRUE
    );

  CREATE TEMP TABLE _settle AS
  SELECT
    je.id AS entry_id,
    je.source_id AS bank_id,
    EXISTS (
      SELECT 1
      FROM public.tax_accounting_periods p
      WHERE p.tax_entity_code = je.tax_entity_code
        AND p.year_month = to_char(je.accounting_date, 'YYYY-MM')
        AND p.is_closed IS TRUE
    ) AS is_closed
  FROM public.journal_entries je
  JOIN public.journal_lines jl ON jl.journal_entry_id = je.id
  WHERE je.book = 'tax'
    AND je.source_type = 'bank_transaction'
    AND je.source_id IN (
      SELECT pt.bank_transaction_id
      FROM _open o
      JOIN public.payable_transactions pt
        ON pt.expense_accrual_id = o.source_id
       AND pt.ref_type = 'Payment'
       AND pt.amount < 0
       AND coalesce(pt.bank_transaction_id, 0) > 0
    )
  GROUP BY je.id, je.source_id, je.tax_entity_code, je.accounting_date
  HAVING bool_and(
           (lower(jl.side) = 'debit' AND jl.account_code = '2110')
           OR (lower(jl.side) = 'credit' AND jl.account_code = '1010')
         )
     AND sum(CASE WHEN lower(jl.side) = 'debit' AND jl.account_code = '2110' THEN jl.amount ELSE 0 END) > 0
     AND abs(
           sum(CASE WHEN lower(jl.side) = 'debit' AND jl.account_code = '2110' THEN jl.amount ELSE 0 END)
           - sum(CASE WHEN lower(jl.side) = 'credit' AND jl.account_code = '1010' THEN jl.amount ELSE 0 END)
         ) <= 0.02;

  DELETE FROM _open o
  WHERE EXISTS (
    SELECT 1
    FROM public.payable_transactions pt
    JOIN _settle s
      ON s.bank_id = pt.bank_transaction_id
     AND s.is_closed
    WHERE pt.expense_accrual_id = o.source_id
      AND pt.ref_type = 'Payment'
      AND pt.amount < 0
  );

  CREATE TEMP TABLE _settle_delete AS
  SELECT s.entry_id
  FROM _settle s
  WHERE s.is_closed IS NOT TRUE
    AND NOT EXISTS (
      SELECT 1
      FROM public.payable_transactions pt
      JOIN public.journal_entries je
        ON je.book = 'tax'
       AND je.source_type = 'expense_accrual'
       AND je.source_id = pt.expense_accrual_id
      JOIN public.journal_lines jl
        ON jl.journal_entry_id = je.id
       AND lower(jl.side) = 'credit'
       AND jl.account_code = '2110'
      WHERE pt.bank_transaction_id = s.bank_id
        AND pt.ref_type = 'Payment'
        AND pt.amount < 0
        AND je.id NOT IN (SELECT journal_id FROM _open)
    );

  DELETE FROM public.journal_lines
  WHERE journal_entry_id IN (SELECT entry_id FROM _settle_delete);

  DELETE FROM public.journal_entries
  WHERE id IN (SELECT entry_id FROM _settle_delete);

  UPDATE public.journal_lines jl
  SET
    account_code = '1010',
    account_name = o.bank_label,
    account_subject_id = (
      SELECT s.id
      FROM public.account_subjects s
      WHERE s.code = '1010'
      ORDER BY s.id
      LIMIT 1
    )
  FROM _open o
  WHERE jl.id = o.line_id
    AND jl.account_code = '2110';

  DROP TABLE IF EXISTS _dup_victim;
  DROP TABLE IF EXISTS _open;
  DROP TABLE IF EXISTS _settle;
  DROP TABLE IF EXISTS _settle_delete;

  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('fang_tax_pp_credit_bank_05_apply.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END
$fang$;
