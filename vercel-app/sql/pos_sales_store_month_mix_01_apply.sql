-- 매출 관리: 매장×월×홀·포장·배달앱 집계 모드(store_month_mix) 추가
-- 충만·Omni DB 각각 1회. 헬퍼(pos_sales_analytics_base 등)는 기존 배포본을 그대로 쓴다.
-- 함수 시그니처는 같고 모드만 추가하므로 CREATE OR REPLACE 로 덮어쓴다.
-- 영업 중에도 실행 가능(DDL만, pos_orders UPDATE 없음).

CREATE OR REPLACE FUNCTION public.get_pos_sales_analytics_agg(
  p_start_utc timestamptz,
  p_end_utc_exclusive timestamptz,
  p_start_ymd text,
  p_end_ymd text,
  p_store_codes text[] DEFAULT NULL,
  p_order_types text[] DEFAULT NULL,
  p_agg_mode text DEFAULT 'store',
  p_period_group text DEFAULT 'day',
  p_biz_hours jsonb DEFAULT '{"global":{"startHour":8,"startMinute":0,"endHour":8,"endMinute":0},"stores":{}}'::jsonb,
  p_menu_search_tokens text[] DEFAULT NULL,
  p_menu_search_and boolean DEFAULT false,
  p_tenant_id text DEFAULT NULL
)
RETURNS TABLE (
  bucket_key text,
  bucket_key2 text,
  order_count bigint,
  subtotal numeric,
  vat numeric,
  discount numeric,
  service_amt numeric,
  total numeric,
  guest_sum bigint,
  dine_in_order_count bigint,
  dine_in_total numeric,
  dine_in_guest_sum bigint,
  menu_qty numeric,
  payment_key text,
  cash_sales numeric,
  credit_sales numeric,
  qr_sales numeric,
  other_sales numeric,
  delivery_app_sales numeric,
  crypto_sales numeric
)
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_mode text := lower(coalesce(p_agg_mode, 'store'));
  v_start date := p_start_ymd::date;
  v_end date := p_end_ymd::date;
BEGIN
  IF v_mode = 'store' THEN
    RETURN QUERY
    SELECT
      f.store_code,
      ''::text,
      count(*)::bigint,
      sum(f.subtotal),
      sum(f.vat),
      sum(f.discount),
      sum(f.service_amt),
      sum(f.total),
      coalesce(sum(f.guest_count), 0)::bigint,
      count(*) FILTER (WHERE f.norm_order_type IN ('dine_in', ''))::bigint,
      coalesce(sum(f.total) FILTER (WHERE f.norm_order_type IN ('dine_in', '')), 0),
      coalesce(sum(f.guest_count) FILTER (WHERE f.norm_order_type IN ('dine_in', '')), 0)::bigint,
      0::numeric,
      NULL::text,
      0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric
    FROM public.pos_sales_analytics_base(
      p_start_utc, p_end_utc_exclusive, v_start, v_end,
      p_store_codes, p_order_types, p_biz_hours, p_tenant_id
    ) f
    GROUP BY f.store_code;

  ELSIF v_mode = 'store_channel' THEN
    RETURN QUERY
    SELECT
      f.store_code,
      CASE
        WHEN f.norm_order_type IN ('dine_in', '') THEN 'dine_in'
        WHEN f.norm_order_type IN ('takeout', 'delivery') THEN f.norm_order_type
        ELSE 'unknown'
      END,
      count(*)::bigint,
      sum(f.subtotal), sum(f.vat), sum(f.discount), sum(f.service_amt), sum(f.total),
      coalesce(sum(f.guest_count), 0)::bigint,
      0::bigint, 0::numeric, 0::bigint, 0::numeric, NULL::text,
      0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric
    FROM public.pos_sales_analytics_base(
      p_start_utc, p_end_utc_exclusive, v_start, v_end,
      p_store_codes, p_order_types, p_biz_hours, p_tenant_id
    ) f
    GROUP BY f.store_code, 2;

  ELSIF v_mode = 'store_delivery_platform' THEN
    RETURN QUERY
    SELECT
      f.store_code,
      CASE WHEN btrim(f.delivery_app_code) = '' THEN '_unspecified' ELSE btrim(f.delivery_app_code) END,
      count(*)::bigint,
      sum(f.subtotal), sum(f.vat), sum(f.discount), sum(f.service_amt), sum(f.total),
      0::bigint, 0::bigint, 0::numeric, 0::bigint, 0::numeric, NULL::text,
      0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric
    FROM public.pos_sales_analytics_base(
      p_start_utc, p_end_utc_exclusive, v_start, v_end,
      p_store_codes, p_order_types, p_biz_hours, p_tenant_id
    ) f
    WHERE f.norm_order_type = 'delivery'
    GROUP BY f.store_code, 2;

  ELSIF v_mode = 'store_month_mix' THEN
    RETURN QUERY
    SELECT
      to_char(f.biz_ymd, 'YYYY-MM') || chr(9) || f.store_code,
      CASE
        WHEN f.norm_order_type IN ('dine_in', '') THEN 'ch:dine_in'
        WHEN f.norm_order_type = 'takeout' THEN 'ch:takeout'
        WHEN f.norm_order_type = 'delivery' THEN
          'plat:' || CASE
            WHEN btrim(f.delivery_app_code) = '' THEN '_unspecified'
            ELSE btrim(f.delivery_app_code)
          END
        ELSE 'ch:unknown'
      END,
      count(*)::bigint,
      sum(f.subtotal), sum(f.vat), sum(f.discount), sum(f.service_amt), sum(f.total),
      0::bigint, 0::bigint, 0::numeric, 0::bigint, 0::numeric, NULL::text,
      0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric
    FROM public.pos_sales_analytics_base(
      p_start_utc, p_end_utc_exclusive, v_start, v_end,
      p_store_codes, p_order_types, p_biz_hours, p_tenant_id
    ) f
    GROUP BY 1, 2;

  ELSIF v_mode = 'period' THEN
    RETURN QUERY
    SELECT
      public.pos_sales_period_bucket_key(f.biz_ymd, f.created_at, p_period_group),
      ''::text,
      count(*)::bigint,
      sum(f.subtotal), sum(f.vat), sum(f.discount), sum(f.service_amt), sum(f.total),
      coalesce(sum(f.guest_count), 0)::bigint,
      count(*) FILTER (WHERE f.norm_order_type IN ('dine_in', ''))::bigint,
      coalesce(sum(f.total) FILTER (WHERE f.norm_order_type IN ('dine_in', '')), 0),
      coalesce(sum(f.guest_count) FILTER (WHERE f.norm_order_type IN ('dine_in', '')), 0)::bigint,
      0::numeric, NULL::text,
      coalesce(sum(f.payment_cash), 0),
      coalesce(sum(f.payment_card), 0),
      coalesce(sum(f.payment_qr), 0),
      coalesce(sum(f.payment_other), 0),
      coalesce(sum(f.payment_delivery_app), 0),
      coalesce(sum(f.payment_crypto), 0)
    FROM public.pos_sales_analytics_base(
      p_start_utc, p_end_utc_exclusive, v_start, v_end,
      p_store_codes, p_order_types, p_biz_hours, p_tenant_id
    ) f
    GROUP BY 1;

  ELSIF v_mode = 'period_by_store' THEN
    RETURN QUERY
    SELECT
      public.pos_sales_period_bucket_key(f.biz_ymd, f.created_at, p_period_group),
      f.store_code,
      count(*)::bigint,
      sum(f.subtotal), sum(f.vat), sum(f.discount), sum(f.service_amt), sum(f.total),
      coalesce(sum(f.guest_count), 0)::bigint,
      count(*) FILTER (WHERE f.norm_order_type IN ('dine_in', ''))::bigint,
      coalesce(sum(f.total) FILTER (WHERE f.norm_order_type IN ('dine_in', '')), 0),
      coalesce(sum(f.guest_count) FILTER (WHERE f.norm_order_type IN ('dine_in', '')), 0)::bigint,
      0::numeric, NULL::text,
      coalesce(sum(f.payment_cash), 0),
      coalesce(sum(f.payment_card), 0),
      coalesce(sum(f.payment_qr), 0),
      coalesce(sum(f.payment_other), 0),
      coalesce(sum(f.payment_delivery_app), 0),
      coalesce(sum(f.payment_crypto), 0)
    FROM public.pos_sales_analytics_base(
      p_start_utc, p_end_utc_exclusive, v_start, v_end,
      p_store_codes, p_order_types, p_biz_hours, p_tenant_id
    ) f
    GROUP BY 1, f.store_code;

  ELSIF v_mode = 'channel' THEN
    RETURN QUERY
    SELECT
      CASE
        WHEN f.norm_order_type IN ('dine_in', '') THEN 'dine_in'
        WHEN f.norm_order_type IN ('takeout', 'delivery') THEN f.norm_order_type
        ELSE 'unknown'
      END,
      ''::text,
      count(*)::bigint,
      sum(f.subtotal), sum(f.vat), sum(f.discount), sum(f.service_amt), sum(f.total),
      coalesce(sum(f.guest_count), 0)::bigint,
      0::bigint, 0::numeric, 0::bigint, 0::numeric, NULL::text,
      0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric
    FROM public.pos_sales_analytics_base(
      p_start_utc, p_end_utc_exclusive, v_start, v_end,
      p_store_codes, p_order_types, p_biz_hours, p_tenant_id
    ) f
    GROUP BY 1;

  ELSIF v_mode = 'delivery_platform' THEN
    RETURN QUERY
    SELECT
      CASE WHEN btrim(f.delivery_app_code) = '' THEN '_unspecified' ELSE btrim(f.delivery_app_code) END,
      ''::text,
      count(*)::bigint,
      sum(f.subtotal), sum(f.vat), sum(f.discount), sum(f.service_amt), sum(f.total),
      0::bigint, 0::bigint, 0::numeric, 0::bigint, 0::numeric, NULL::text,
      0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric
    FROM public.pos_sales_analytics_base(
      p_start_utc, p_end_utc_exclusive, v_start, v_end,
      p_store_codes, p_order_types, p_biz_hours, p_tenant_id
    ) f
    WHERE f.norm_order_type = 'delivery'
    GROUP BY 1;

  ELSIF v_mode = 'delivery_payment' THEN
    RETURN QUERY
    SELECT
      CASE
        WHEN lower(btrim(coalesce(f.delivery_app_code, ''))) LIKE '%foodpanda%' THEN 'foodpanda'
        WHEN lower(btrim(coalesce(f.delivery_app_code, f.delivery_payment_channel, ''))) LIKE '%robinhood%' THEN 'robinhood'
        WHEN lower(btrim(coalesce(f.delivery_app_code, f.delivery_payment_channel, ''))) LIKE '%shopee%pay%' THEN 'shopee_pay'
        WHEN lower(btrim(coalesce(f.delivery_app_code, f.delivery_payment_channel, ''))) LIKE '%shopee%' THEN 'shopee'
        WHEN lower(btrim(coalesce(f.delivery_app_code, f.delivery_payment_channel, ''))) IN ('grab', 'lineman', 'line_man') THEN
          CASE WHEN lower(btrim(coalesce(f.delivery_app_code, f.delivery_payment_channel, ''))) IN ('lineman', 'line_man') THEN 'lineman' ELSE 'grab' END
        WHEN btrim(coalesce(f.delivery_app_code, '')) <> '' THEN lower(btrim(f.delivery_app_code))
        WHEN btrim(coalesce(f.delivery_payment_channel, '')) <> '' THEN lower(btrim(f.delivery_payment_channel))
        ELSE '_unspecified'
      END,
      ''::text,
      count(*)::bigint,
      0::numeric, 0::numeric, 0::numeric, 0::numeric,
      sum(f.payment_delivery_app),
      0::bigint, 0::bigint, 0::numeric, 0::bigint, 0::numeric, NULL::text,
      0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric
    FROM public.pos_sales_analytics_base(
      p_start_utc, p_end_utc_exclusive, v_start, v_end,
      p_store_codes, p_order_types, p_biz_hours, p_tenant_id
    ) f
    WHERE coalesce(f.payment_delivery_app, 0) > 0
      AND NOT (
        f.norm_order_type = 'dine_in'
        OR lower(btrim(coalesce(f.delivery_payment_channel, ''))) = 'dine_in'
      )
    GROUP BY 1;

  ELSIF v_mode = 'delivery_app' THEN
    RETURN QUERY
    SELECT
      CASE
        WHEN f.norm_order_type IN ('dine_in', '') THEN 'dine_in'
        WHEN f.norm_order_type IN ('takeout', 'delivery') THEN f.norm_order_type
        ELSE 'unknown'
      END,
      'channel'::text,
      count(*)::bigint,
      sum(f.subtotal), sum(f.vat), sum(f.discount), sum(f.service_amt), sum(f.total),
      coalesce(sum(f.guest_count), 0)::bigint,
      0::bigint, 0::numeric, 0::bigint, 0::numeric, NULL::text,
      0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric
    FROM public.pos_sales_analytics_base(
      p_start_utc, p_end_utc_exclusive, v_start, v_end,
      p_store_codes, p_order_types, p_biz_hours, p_tenant_id
    ) f
    GROUP BY 1;

    RETURN QUERY
    SELECT
      CASE WHEN btrim(f.delivery_app_code) = '' THEN '_unspecified' ELSE btrim(f.delivery_app_code) END,
      'platform'::text,
      count(*)::bigint,
      sum(f.subtotal), sum(f.vat), sum(f.discount), sum(f.service_amt), sum(f.total),
      0::bigint, 0::bigint, 0::numeric, 0::bigint, 0::numeric, NULL::text,
      0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric
    FROM public.pos_sales_analytics_base(
      p_start_utc, p_end_utc_exclusive, v_start, v_end,
      p_store_codes, p_order_types, p_biz_hours, p_tenant_id
    ) f
    WHERE f.norm_order_type = 'delivery'
    GROUP BY 1;

  ELSIF v_mode = 'payment' THEN
    RETURN QUERY
    SELECT p.bucket_key, ''::text, 0::bigint, 0::numeric, 0::numeric, 0::numeric, 0::numeric,
           p.sales, 0::bigint, 0::bigint, 0::numeric, 0::bigint, 0::numeric,
           p.bucket_key, 0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric
    FROM (
      SELECT k AS bucket_key, s AS sales
      FROM (
        SELECT
          coalesce(sum(f.payment_cash), 0) AS cash,
          coalesce(sum(f.payment_card), 0) AS card,
          coalesce(sum(f.payment_qr), 0) AS qr,
          coalesce(sum(f.payment_other), 0) AS other,
          coalesce(sum(f.payment_delivery_app), 0) AS delivery_app,
          coalesce(sum(f.payment_crypto), 0) AS crypto
        FROM public.pos_sales_analytics_base(
          p_start_utc, p_end_utc_exclusive, v_start, v_end,
          p_store_codes, p_order_types, p_biz_hours, p_tenant_id
        ) f
      ) t
      CROSS JOIN LATERAL (VALUES
        ('cash', t.cash),
        ('card', t.card),
        ('qr', t.qr),
        ('other', t.other),
        ('delivery_app', t.delivery_app),
        ('crypto', t.crypto)
      ) v(k, s)
      WHERE s > 0
    ) p;

  ELSIF v_mode = 'menu' THEN
    RETURN QUERY
    SELECT
      mf.menu_name,
      ''::text,
      0::bigint, 0::numeric, 0::numeric, 0::numeric, 0::numeric,
      sum(mf.sales),
      0::bigint, 0::bigint, 0::numeric, 0::bigint,
      sum(mf.qty),
      NULL::text,
      0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric
    FROM (
      SELECT
        coalesce(nullif(btrim(ml.item->>'name'), ''), '(없음)') AS menu_name,
        greatest(coalesce((ml.item->>'qty')::numeric, 0), 0) AS qty,
        greatest(coalesce((ml.item->>'qty')::numeric, 0), 0)
          * coalesce((ml.item->>'price')::numeric, 0) AS sales
      FROM (
        SELECT elem AS item
        FROM public.pos_sales_analytics_base(
          p_start_utc, p_end_utc_exclusive, v_start, v_end,
          p_store_codes, p_order_types, p_biz_hours, p_tenant_id
        ) f
        INNER JOIN public.pos_orders o ON o.id = f.id
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE
            WHEN coalesce(o.items_json, '') ~ '^\s*\['
              THEN coalesce(o.items_json::jsonb, '[]'::jsonb)
            ELSE '[]'::jsonb
          END
        ) AS elem
      ) ml
      WHERE (
        p_menu_search_tokens IS NULL
        OR coalesce(array_length(p_menu_search_tokens, 1), 0) = 0
        OR (
          CASE
            WHEN coalesce(p_menu_search_and, false) THEN
              NOT EXISTS (
                SELECT 1 FROM unnest(p_menu_search_tokens) tok
                WHERE lower(coalesce(ml.item->>'name', '')) NOT LIKE '%' || lower(tok) || '%'
              )
            ELSE
              EXISTS (
                SELECT 1 FROM unnest(p_menu_search_tokens) tok
                WHERE lower(coalesce(ml.item->>'name', '')) LIKE '%' || lower(tok) || '%'
              )
          END
        )
      )
    ) mf
    GROUP BY mf.menu_name;
  END IF;
END;
$$;

COMMENT ON FUNCTION public.get_pos_sales_analytics_agg(
  timestamptz, timestamptz, text, text, text[], text[], text, text, jsonb, text[], boolean, text
) IS '매출 관리: store/period/channel/payment/menu 등 DB 집계. 모드별 단일 스캔(57014 완화). Omni는 p_tenant_id로 격리.';

GRANT EXECUTE ON FUNCTION public.get_pos_sales_analytics_agg(
  timestamptz, timestamptz, text, text, text[], text[], text, text, jsonb, text[], boolean, text
) TO anon, authenticated, service_role;

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('pos_sales_store_month_mix_01_apply.sql')
    ON CONFLICT (file_name) DO UPDATE
      SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
