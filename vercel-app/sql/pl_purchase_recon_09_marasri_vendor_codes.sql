-- 마라시(고구마면) 거래처 코드 3개 사용 현황 — 조회 전용
-- 1030 Sweet potato noodles / 1067 Miss Marasri Saeyang / ม-002 มารศรี แซ่ย่าง
-- 입고·통장·미지급 원장이 서로 다른 코드를 쓰면 본사 손익에서 입고+지급이 둘 다 매입으로 잡힌다.
WITH codes AS (
  SELECT unnest(ARRAY['1030', '1067', 'ม-002']) AS vcode
),
v AS (
  SELECT c.vcode, vd.name, vd.gps_name, vd.type
  FROM codes c
  LEFT JOIN public.vendors vd ON trim(vd.code) = c.vcode
)
SELECT
  v.vcode,
  v.name,
  v.type,
  (
    SELECT COUNT(*) FROM public.items i
    WHERE trim(coalesce(i.vendor, '')) IN (v.vcode, trim(coalesce(v.name, '')), trim(coalesce(v.gps_name, '')))
  ) AS items_cnt,
  (
    SELECT COUNT(*) FROM public.inbound_batches ib
    WHERE trim(coalesce(ib.vendor_code, '')) = v.vcode
       OR trim(coalesce(ib.vendor_name, '')) = trim(coalesce(v.name, ''))
  ) AS inbound_batch_cnt,
  (
    SELECT COUNT(*) FROM public.bank_transactions bt
    WHERE trim(coalesce(bt.vendor_code, '')) = v.vcode
  ) AS bank_tx_cnt,
  (
    SELECT COUNT(*) FROM public.payable_transactions pt
    WHERE trim(coalesce(pt.vendor_code, '')) = v.vcode
  ) AS payable_tx_cnt,
  (
    SELECT max(bt.trans_date::date) FROM public.bank_transactions bt
    WHERE trim(coalesce(bt.vendor_code, '')) = v.vcode
  ) AS last_bank_date
FROM v
ORDER BY v.vcode;
