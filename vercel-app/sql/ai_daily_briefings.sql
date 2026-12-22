-- AI Center — 아침 브리핑(어제 영업 요약·이상 감지) 저장.
-- 크론(/api/cron/ai-daily-briefing, 방콕 08:00)과 AI 센터 화면이 같은 행을 재사용한다.

create table if not exists public.ai_daily_briefings (
  id bigserial primary key,
  tenant_id text not null default '',
  scope_store text not null default 'All',
  briefing_date date not null,
  lang text not null default 'ko',
  content text not null default '',
  data_json jsonb not null default '{}'::jsonb,
  anomaly_count integer not null default 0,
  sent_json jsonb null,
  created_at timestamp without time zone not null default now(),
  updated_at timestamp without time zone not null default now(),
  constraint uq_ai_daily_briefings unique (tenant_id, scope_store, briefing_date, lang)
);

create index if not exists idx_ai_daily_briefings_date
  on public.ai_daily_briefings (briefing_date desc);

alter table public.ai_daily_briefings enable row level security;

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('ai_daily_briefings.sql')
    ON CONFLICT (file_name) DO UPDATE
    SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
