-- FY2027 준비: 보증금·공과 선급·은행수수료·5491 명칭 정리
-- 올해는 계정만 심음. 인식일 강제 규칙은 2027-01 이후 운영.
-- Supabase SQL Editor에서 이것만 복사 → Run

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      -- 신규 자산
      ('1161', 'เงินประกันการเช่า / Rental deposits', 'Rental deposits', 'เงินประกันการเช่า', 'asset', 1161, 'bs', 'debit', NULL),
      ('1162', 'ค่าสาธารณูปโภคจ่ายล่วงหน้า / Prepaid utilities', 'Prepaid utilities', 'ค่าสาธารณูปโภคจ่ายล่วงหน้า', 'asset', 1162, 'bs', 'debit', NULL),
      -- 은행 수수료
      ('5511', 'ค่าธรรมเนียมธนาคาร / Bank fees', 'Bank fees', 'ค่าธรรมเนียมธนาคาร', 'expense', 5511, 'pl', 'debit', 'expense'),
      -- 기존 운영코드 명칭 정리 (환급불가 보증만 비용)
      ('5491', 'เงินประกันที่ตัดเป็นค่าใช้จ่าย / Non-refundable deposit expense', 'Non-refundable deposit expense', 'เงินประกันที่ตัดเป็นค่าใช้จ่าย', 'expense', 5491, 'pl', 'debit', 'expense')
    ) AS t(code, name, name_en, name_th, typ, sort_order, statement_type, normal_side, p_and_l_section)
  LOOP
    IF EXISTS (SELECT 1 FROM public.account_subjects WHERE code = r.code) THEN
      -- 명칭·유형은 초안 확정값으로 덮어씀(5491 정리·신규 다국어)
      UPDATE public.account_subjects
      SET name = r.name,
          name_en = r.name_en,
          name_th = r.name_th,
          type = r.typ,
          sort_order = COALESCE(sort_order, r.sort_order),
          statement_type = r.statement_type,
          normal_side = r.normal_side,
          p_and_l_section = r.p_and_l_section,
          coa_class = CASE WHEN r.typ = 'asset' THEN '1' ELSE '5' END
      WHERE code = r.code;
    ELSE
      INSERT INTO public.account_subjects (
        code, name, name_en, name_th, type, sort_order, statement_type, normal_side, p_and_l_section, coa_class
      )
      VALUES (
        r.code, r.name, r.name_en, r.name_th, r.typ, r.sort_order, r.statement_type, r.normal_side, r.p_and_l_section,
        CASE WHEN r.typ = 'asset' THEN '1' ELSE '5' END
      );
    END IF;
  END LOOP;
END $$;

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('coa_fy2027_recognition_presets_01_upsert.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
