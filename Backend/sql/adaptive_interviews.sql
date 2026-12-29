create extension if not exists vector with schema extensions;

alter table public.interview_sessions
    drop constraint if exists interview_sessions_status_check;

alter table public.interview_sessions
    add constraint interview_sessions_status_check
    check (status in ('in_progress', 'processing', 'completed', 'failed'));

alter table public.interview_sessions
    add column if not exists profile jsonb not null default '{}'::jsonb,
    add column if not exists evaluation_rubric jsonb not null default '[]'::jsonb,
    add column if not exists session_state jsonb not null default '{}'::jsonb,
    add column if not exists processing_error text;

update public.interview_sessions
set session_state = jsonb_build_object(
    'session_id', id,
    'domain', coalesce(configuration ->> 'type', 'Mixed'),
    'difficulty_level', case lower(coalesce(configuration ->> 'difficulty', 'medium'))
        when 'easy' then 'easy'
        when 'hard' then 'hard'
        else 'medium'
    end,
    'covered_topics', '[]'::jsonb,
    'pending_topics', '[]'::jsonb,
    'current_followup_depth', 0,
    'current_topic', null,
    'conversation_history', '[]'::jsonb,
    'conversation_summary', '',
    'turn_evaluations', '[]'::jsonb,
    'start_time', started_at,
    'max_duration_minutes', coalesce((configuration ->> 'durationMinutes')::integer, 20),
    'question_count', 1,
    'max_questions', jsonb_array_length(questions)
)
where session_state = '{}'::jsonb
  and status = 'in_progress';

create table if not exists public.interview_knowledge_chunks (
    id bigint generated always as identity primary key,
    interview_id uuid not null references public.interview_sessions (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    source text not null check (source in ('resume', 'job_description', 'domain')),
    content text not null,
    embedding extensions.vector(1536) not null,
    created_at timestamptz not null default now()
);

create index if not exists interview_knowledge_chunks_embedding_idx
    on public.interview_knowledge_chunks
    using hnsw (embedding extensions.vector_cosine_ops);

create index if not exists interview_knowledge_chunks_owner_idx
    on public.interview_knowledge_chunks (user_id, interview_id);

alter table public.interview_knowledge_chunks enable row level security;

drop policy if exists "Users can insert their interview knowledge chunks"
    on public.interview_knowledge_chunks;
create policy "Users can insert their interview knowledge chunks"
    on public.interview_knowledge_chunks
    for insert
    to authenticated
    with check (
        user_id = (select auth.uid())
        and exists (
            select 1 from public.interview_sessions
            where id = interview_id and user_id = (select auth.uid())
        )
    );

drop policy if exists "Users can read their interview knowledge chunks"
    on public.interview_knowledge_chunks;
create policy "Users can read their interview knowledge chunks"
    on public.interview_knowledge_chunks
    for select
    to authenticated
    using (user_id = (select auth.uid()));

grant select, insert on public.interview_knowledge_chunks to authenticated;
grant usage, select on sequence public.interview_knowledge_chunks_id_seq to authenticated;

create or replace function public.match_interview_knowledge_chunks(
    p_interview_id uuid,
    p_embedding extensions.vector(1536),
    p_limit integer default 3
)
returns table (id bigint, source text, content text, similarity double precision)
language sql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
    select
        chunks.id,
        chunks.source,
        chunks.content,
        (1 - (chunks.embedding <=> p_embedding))::double precision as similarity
    from public.interview_knowledge_chunks as chunks
    where chunks.interview_id = p_interview_id
      and chunks.user_id = (select auth.uid())
    order by chunks.embedding <=> p_embedding
    limit least(greatest(p_limit, 1), 3);
$$;

grant execute on function public.match_interview_knowledge_chunks(uuid, extensions.vector, integer)
    to authenticated;

create table if not exists public.interview_jobs (
    id bigint generated always as identity primary key,
    interview_id uuid not null references public.interview_sessions (id) on delete cascade,
    job_type text not null check (job_type in ('evaluate_turn', 'final_report')),
    dedupe_key text not null,
    payload jsonb not null default '{}'::jsonb,
    status text not null default 'queued'
        check (status in ('queued', 'running', 'completed', 'failed')),
    attempts integer not null default 0 check (attempts >= 0),
    max_attempts integer not null default 3 check (max_attempts > 0),
    available_at timestamptz not null default now(),
    locked_at timestamptz,
    last_error text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (interview_id, job_type, dedupe_key)
);

create index if not exists interview_jobs_claim_idx
    on public.interview_jobs (available_at, created_at)
    where status = 'queued';

alter table public.interview_jobs enable row level security;

grant all on public.interview_jobs to service_role;
grant usage, select on sequence public.interview_jobs_id_seq to service_role;

create or replace function public.enqueue_interview_job(
    p_interview_id uuid,
    p_job_type text,
    p_dedupe_key text,
    p_payload jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    if p_job_type not in ('evaluate_turn', 'final_report')
       or (p_job_type = 'final_report' and p_dedupe_key != 'final')
       or (p_job_type = 'evaluate_turn' and p_dedupe_key !~ '^(0|[1-9]|1[0-9])$')
       or length(p_dedupe_key) > 80
       or pg_column_size(p_payload) > 30000
       or not exists (
           select 1
           from public.interview_sessions
           where id = p_interview_id
             and user_id = auth.uid()
             and (
                 (
                     p_job_type = 'evaluate_turn'
                     and status = 'in_progress'
                     and case
                         when p_dedupe_key ~ '^(0|[1-9]|1[0-9])$'
                         then p_dedupe_key::integer < jsonb_array_length(questions)
                         else false
                     end
                 )
                 or (p_job_type = 'final_report' and status = 'processing')
             )
       ) then
        raise exception 'Interview job request is invalid.';
    end if;

    insert into public.interview_jobs (
        interview_id, job_type, dedupe_key, payload
    )
    values (p_interview_id, p_job_type, p_dedupe_key, coalesce(p_payload, '{}'::jsonb))
    on conflict (interview_id, job_type, dedupe_key)
    do update set
        payload = excluded.payload,
        status = 'queued',
        attempts = 0,
        available_at = now(),
        last_error = null,
        updated_at = now()
    where public.interview_jobs.status != 'running';
end;
$$;

revoke all on function public.enqueue_interview_job(uuid, text, text, jsonb)
    from public, anon;
grant execute on function public.enqueue_interview_job(uuid, text, text, jsonb)
    to authenticated;

create or replace function public.claim_interview_job()
returns setof public.interview_jobs
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    claimed_id bigint;
begin
    update public.interview_sessions as sessions
    set status = 'failed',
        processing_error = 'The report worker lease expired.'
    where sessions.status = 'processing'
      and exists (
          select 1
          from public.interview_jobs as jobs
          where jobs.interview_id = sessions.id
            and jobs.job_type = 'final_report'
            and jobs.status = 'running'
            and jobs.attempts >= jobs.max_attempts
            and jobs.locked_at < now() - interval '5 minutes'
      );

    update public.interview_jobs
    set status = case when attempts >= max_attempts then 'failed' else 'queued' end,
        locked_at = null,
        available_at = now(),
        last_error = case
            when attempts >= max_attempts then 'The background worker lease expired.'
            else last_error
        end,
        updated_at = now()
    where status = 'running'
      and locked_at < now() - interval '5 minutes';

    select id
    into claimed_id
    from public.interview_jobs
    where status = 'queued'
      and available_at <= now()
      and (
          job_type != 'final_report'
          or not exists (
              select 1
              from public.interview_jobs as evaluations
              where evaluations.interview_id = interview_jobs.interview_id
                and evaluations.job_type = 'evaluate_turn'
                and evaluations.status in ('queued', 'running')
          )
      )
    order by created_at
    for update skip locked
    limit 1;

    if claimed_id is null then
        return;
    end if;

    return query
    update public.interview_jobs as jobs
    set status = 'running',
        attempts = jobs.attempts + 1,
        locked_at = now(),
        updated_at = now()
    where jobs.id = claimed_id
    returning jobs.*;
end;
$$;

revoke all on function public.claim_interview_job() from public, anon, authenticated;
grant execute on function public.claim_interview_job() to service_role;

create table if not exists public.interview_system_logs (
    id bigint generated always as identity primary key,
    interview_id uuid references public.interview_sessions (id) on delete set null,
    job_type text not null,
    latency_ms integer not null check (latency_ms >= 0),
    input_tokens integer not null default 0 check (input_tokens >= 0),
    output_tokens integer not null default 0 check (output_tokens >= 0),
    error_code text,
    created_at timestamptz not null default now()
);

create index if not exists interview_system_logs_report_latency_idx
    on public.interview_system_logs (job_type, created_at desc)
    where error_code is null;

alter table public.interview_system_logs enable row level security;
grant all on public.interview_system_logs to service_role;
grant usage, select on sequence public.interview_system_logs_id_seq to service_role;

create or replace function public.log_interview_metric(
    p_interview_id uuid,
    p_job_type text,
    p_latency_ms integer,
    p_input_tokens integer default 0,
    p_output_tokens integer default 0,
    p_error_code text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    if auth.uid() is null or not exists (
        select 1
        from public.interview_sessions
        where id = p_interview_id and user_id = auth.uid()
    ) then
        raise exception 'Interview metric access denied.';
    end if;

    insert into public.interview_system_logs (
        interview_id, job_type, latency_ms, input_tokens, output_tokens, error_code
    )
    values (
        p_interview_id,
        left(p_job_type, 80),
        greatest(0, p_latency_ms),
        greatest(0, p_input_tokens),
        greatest(0, p_output_tokens),
        left(p_error_code, 100)
    );
end;
$$;

revoke all on function public.log_interview_metric(uuid, text, integer, integer, integer, text)
    from public, anon;
grant execute on function public.log_interview_metric(uuid, text, integer, integer, integer, text)
    to authenticated, service_role;

notify pgrst, 'reload schema';
