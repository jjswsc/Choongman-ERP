-- 고정자산·누계상각 계정 시드 (TD 매핑). 없으면 INSERT, 있으면면 이름 보강.
-- account_subjects.code 유니크가 없어도 동작.

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('1461', 'อุปกรณ์สำนักงาน / Office Equipment', 'asset', 1461),
      ('1462', 'คอมพิวเตอร์ / Computer', 'asset', 1462),
      ('1463', 'เครื่องตกแต่งสำนักงาน / Office Furniture', 'asset', 1463),
      ('1470', 'ค่าเสื่อมราคาสะสม – อุปกรณ์สำนักงาน / Accum. Dep. Office Equip.', 'asset', 1470),
      ('1471', 'ค่าเสื่อมราคาสะสม – คอมพิวเตอร์ / Accum. Dep. Computer', 'asset', 1471),
      ('1473', 'ค่าเสื่อมราคาสะสม – เครื่องตกแต่ง / Accum. Dep. Furniture', 'asset', 1473)
    ) AS t(code, name, typ, sort_order)
  LOOP
    IF EXISTS (SELECT 1 FROM public.account_subjects WHERE code = r.code) THEN
      UPDATE public.account_subjects
      SET name = r.name,
          type = COALESCE(NULLIF(TRIM(type), ''), r.typ)
      WHERE code = r.code;
    ELSE
      INSERT INTO public.account_subjects (code, name, type, sort_order)
      VALUES (r.code, r.name, r.typ, r.sort_order);
    END IF;
  END LOOP;
END $$;

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('coa_fixed_asset_accounts_146x_01_upsert.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
