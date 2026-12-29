alter table public.resume_reviews
    add column if not exists target_role text not null default '';

create table if not exists public.resume_analysis_jobs (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users (id) on delete cascade,
    file_name text not null,
    target_role text not null default '',
    job_description text not null default '',
    storage_path text not null unique,
    status text not null default 'queued'
        check (status in ('queued', 'running', 'completed', 'failed')),
    stage text not null default 'queued',
    progress integer not null default 0 check (progress between 0 and 100),
    attempts integer not null default 0 check (attempts >= 0),
    max_attempts integer not null default 3 check (max_attempts > 0),
    available_at timestamptz not null default now(),
    locked_at timestamptz,
    last_error text,
    review_id uuid references public.resume_reviews (id) on delete set null,
    upload_deleted_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

alter table public.resume_reviews
    add column if not exists analysis_job_id uuid
        references public.resume_analysis_jobs (id) on delete set null;

create unique index if not exists resume_reviews_analysis_job_id_idx
    on public.resume_reviews (analysis_job_id)
    where analysis_job_id is not null;

create index if not exists resume_analysis_jobs_user_created_idx
    on public.resume_analysis_jobs (user_id, created_at desc);

create index if not exists resume_analysis_jobs_claim_idx
    on public.resume_analysis_jobs (available_at, created_at)
    where status = 'queued';

alter table public.resume_analysis_jobs enable row level security;

drop policy if exists "Users can read their own resume analysis jobs"
    on public.resume_analysis_jobs;
create policy "Users can read their own resume analysis jobs"
    on public.resume_analysis_jobs
    for select
    to authenticated
    using ((select auth.uid()) = user_id);

drop policy if exists "Users can create their own resume analysis jobs"
    on public.resume_analysis_jobs;
create policy "Users can create their own resume analysis jobs"
    on public.resume_analysis_jobs
    for insert
    to authenticated
    with check (
        (select auth.uid()) = user_id
        and storage_path like (select auth.uid())::text || '/%'
    );

grant select, insert on public.resume_analysis_jobs to authenticated;
grant all on public.resume_analysis_jobs to service_role;

drop policy if exists "Users can create their own resume reviews"
    on public.resume_reviews;
create policy "Users can create their own resume reviews"
    on public.resume_reviews
    for insert
    to authenticated
    with check (
        (select auth.uid()) = user_id
        and (
            analysis_job_id is null
            or exists (
                select 1
                from public.resume_analysis_jobs as jobs
                where jobs.id = analysis_job_id
                  and jobs.user_id = (select auth.uid())
            )
        )
    );

drop policy if exists "Users can delete their own resume reviews"
    on public.resume_reviews;
create policy "Users can delete their own resume reviews"
    on public.resume_reviews
    for delete
    to authenticated
    using ((select auth.uid()) = user_id);

grant delete on public.resume_reviews to authenticated;

create or replace function public.scrub_resume_analysis_job_after_review_delete()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    if old.analysis_job_id is not null then
        update public.resume_analysis_jobs
        set file_name = 'Deleted resume',
            target_role = '',
            job_description = '',
            updated_at = now()
        where id = old.analysis_job_id
          and status in ('completed', 'failed');
    end if;
    return old;
end;
$$;

drop trigger if exists scrub_resume_analysis_job_after_review_delete
    on public.resume_reviews;
create trigger scrub_resume_analysis_job_after_review_delete
after delete on public.resume_reviews
for each row
execute function public.scrub_resume_analysis_job_after_review_delete();

create table if not exists public.resume_analysis_logs (
    id bigint generated always as identity primary key,
    job_id uuid references public.resume_analysis_jobs (id) on delete set null,
    latency_ms integer not null check (latency_ms >= 0),
    analysis_ms integer not null default 0 check (analysis_ms >= 0),
    save_ms integer not null default 0 check (save_ms >= 0),
    error_code text,
    created_at timestamptz not null default now()
);

create index if not exists resume_analysis_logs_created_idx
    on public.resume_analysis_logs (created_at desc);

alter table public.resume_analysis_logs enable row level security;
grant all on public.resume_analysis_logs to service_role;
grant usage, select on sequence public.resume_analysis_logs_id_seq to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
    'resume-analysis-uploads',
    'resume-analysis-uploads',
    false,
    10485760,
    array[
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users can upload their own resume analysis files"
    on storage.objects;
create policy "Users can upload their own resume analysis files"
    on storage.objects
    for insert
    to authenticated
    with check (
        bucket_id = 'resume-analysis-uploads'
        and (storage.foldername(name))[1] = (select auth.uid())::text
    );

drop policy if exists "Users can read their own resume analysis files"
    on storage.objects;
create policy "Users can read their own resume analysis files"
    on storage.objects
    for select
    to authenticated
    using (
        bucket_id = 'resume-analysis-uploads'
        and (storage.foldername(name))[1] = (select auth.uid())::text
    );

drop policy if exists "Users can delete their own resume analysis files"
    on storage.objects;
create policy "Users can delete their own resume analysis files"
    on storage.objects
    for delete
    to authenticated
    using (
        bucket_id = 'resume-analysis-uploads'
        and (storage.foldername(name))[1] = (select auth.uid())::text
    );

create or replace function public.claim_resume_analysis_job()
returns setof public.resume_analysis_jobs
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    claimed_id uuid;
begin
    update public.resume_analysis_jobs
    set status = case when attempts >= max_attempts then 'failed' else 'queued' end,
        stage = case when attempts >= max_attempts then 'failed' else 'queued' end,
        progress = case when attempts >= max_attempts then 100 else 0 end,
        locked_at = null,
        available_at = now(),
        last_error = case
            when attempts >= max_attempts then 'Resume analysis worker lease expired.'
            else last_error
        end,
        updated_at = now()
    where status = 'running'
      and locked_at < now() - interval '10 minutes';

    select id
    into claimed_id
    from public.resume_analysis_jobs
    where status = 'queued'
      and available_at <= now()
    order by created_at
    for update skip locked
    limit 1;

    if claimed_id is null then
        return;
    end if;

    return query
    update public.resume_analysis_jobs as jobs
    set status = 'running',
        stage = 'starting',
        attempts = jobs.attempts + 1,
        locked_at = now(),
        updated_at = now()
    where jobs.id = claimed_id
    returning jobs.*;
end;
$$;

revoke all on function public.claim_resume_analysis_job()
    from public, anon, authenticated;
grant execute on function public.claim_resume_analysis_job()
    to service_role;

notify pgrst, 'reload schema';
