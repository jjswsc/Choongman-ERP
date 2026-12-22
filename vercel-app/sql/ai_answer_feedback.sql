-- AI Center — 답변 평가(👍/👎) 저장. 정답 질문 세트 후보·오답 패턴 확인용.
-- 서버(service role)만 읽고 쓴다.

create table if not exists public.ai_answer_feedback (
  id bigserial primary key,
  created_at timestamp without time zone not null default now(),
  user_name text not null default '',
  user_role text not null default '',
  user_store text not null default 'All',
  conversation_id bigint null,
  message_id bigint null,
  rating smallint not null check (rating in (-1, 1)),
  comment text not null default '',
  query text not null default '',
  answer text not null default '',
  facts_json jsonb not null default '[]'::jsonb,
  tool_names text not null default '',
  model text not null default '',
  model_tier text not null default ''
);

create index if not exists idx_ai_answer_feedback_created
  on public.ai_answer_feedback (created_at desc);

create index if not exists idx_ai_answer_feedback_store_created
  on public.ai_answer_feedback (user_store, created_at desc);

alter table public.ai_answer_feedback enable row level security;

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('ai_answer_feedback.sql')
    ON CONFLICT (file_name) DO UPDATE
    SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;
