-- 자산: ส่วนปรับปรุงอาคาร / Building Improvements (1464)
-- 누계상각: 1474 (고정자산 유형 building_improvements 연동)
-- account_subjects.code 유니크가 없어도 동작.

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('1464', 'ส่วนปรับปรุงอาคาร / Building Improvements', 'Building Improvements', 'ส่วนปรับปรุงอาคาร', 'asset', 1464, 'bs', 'debit'),
      ('1474', 'ค่าเสื่อมราคาสะสม – ส่วนปรับปรุงอาคาร / Accum. Dep. Building Imp.', 'Accum. Dep. Building Improvements', 'ค่าเสื่อมราคาสะสม – ส่วนปรับปรุงอาคาร', 'asset', 1474, 'bs', 'credit')
    ) AS t(code, name, name_en, name_th, typ, sort_order, statement_type, normal_side)
  LOOP
    IF EXISTS (SELECT 1 FROM public.account_subjects WHERE code = r.code) THEN
      UPDATE public.account_subjects
      SET name = r.name,
          name_en = COALESCE(NULLIF(TRIM(name_en), ''), r.name_en),
          name_th = COALESCE(NULLIF(TRIM(name_th), ''), r.name_th),
          type = COALESCE(NULLIF(TRIM(type), ''), r.typ),
          sort_order = COALESCE(sort_order, r.sort_order),
          statement_type = COALESCE(NULLIF(TRIM(statement_type), ''), r.statement_type),
          normal_side = COALESCE(NULLIF(TRIM(normal_side), ''), r.normal_side),
          coa_class = COALESCE(NULLIF(TRIM(coa_class), ''), '1')
      WHERE code = r.code;
    ELSE
      INSERT INTO public.account_subjects (
        code, name, name_en, name_th, type, sort_order, statement_type, normal_side, coa_class
      )
      VALUES (
        r.code, r.name, r.name_en, r.name_th, r.typ, r.sort_order, r.statement_type, r.normal_side, '1'
      );
    END IF;
  END LOOP;
END $$;

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('coa_building_improvements_1464_01_upsert.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
