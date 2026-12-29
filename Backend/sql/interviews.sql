create table if not exists public.interview_sessions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users (id) on delete cascade,
    configuration jsonb not null default '{}'::jsonb,
    questions jsonb not null default '[]'::jsonb,
    status text not null default 'in_progress'
        check (status in ('in_progress', 'completed')),
    result jsonb,
    started_at timestamptz not null default now(),
    completed_at timestamptz,
    duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
    created_at timestamptz not null default now()
);

create index if not exists interview_sessions_user_completed_idx
    on public.interview_sessions (user_id, completed_at desc)
    where status = 'completed';

create table if not exists public.interview_answers (
    interview_id uuid not null references public.interview_sessions (id) on delete cascade,
    question_index integer not null check (question_index >= 0),
    answer text not null default '',
    duration_seconds numeric(10, 2) not null default 0
        check (duration_seconds >= 0),
    updated_at timestamptz not null default now(),
    primary key (interview_id, question_index)
);

alter table public.user_profiles
    add column if not exists resume_storage_path text,
    add column if not exists resume_file_name text;

alter table public.interview_sessions enable row level security;
alter table public.interview_answers enable row level security;

drop policy if exists "Users can read their own interview sessions"
    on public.interview_sessions;
create policy "Users can read their own interview sessions"
    on public.interview_sessions
    for select
    using ((select auth.uid()) = user_id);

drop policy if exists "Users can create their own interview sessions"
    on public.interview_sessions;
create policy "Users can create their own interview sessions"
    on public.interview_sessions
    for insert
    with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own interview sessions"
    on public.interview_sessions;
create policy "Users can update their own interview sessions"
    on public.interview_sessions
    for update
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own interview sessions"
    on public.interview_sessions;
create policy "Users can delete their own interview sessions"
    on public.interview_sessions
    for delete
    using ((select auth.uid()) = user_id);

drop policy if exists "Users can read answers from their own interviews"
    on public.interview_answers;
create policy "Users can read answers from their own interviews"
    on public.interview_answers
    for select
    using (
        exists (
            select 1
            from public.interview_sessions
            where interview_sessions.id = interview_answers.interview_id
              and interview_sessions.user_id = (select auth.uid())
        )
    );

drop policy if exists "Users can create answers for their own interviews"
    on public.interview_answers;
create policy "Users can create answers for their own interviews"
    on public.interview_answers
    for insert
    with check (
        exists (
            select 1
            from public.interview_sessions
            where interview_sessions.id = interview_answers.interview_id
              and interview_sessions.user_id = (select auth.uid())
        )
    );

drop policy if exists "Users can update answers for their own interviews"
    on public.interview_answers;
create policy "Users can update answers for their own interviews"
    on public.interview_answers
    for update
    using (
        exists (
            select 1
            from public.interview_sessions
            where interview_sessions.id = interview_answers.interview_id
              and interview_sessions.user_id = (select auth.uid())
        )
    )
    with check (
        exists (
            select 1
            from public.interview_sessions
            where interview_sessions.id = interview_answers.interview_id
              and interview_sessions.user_id = (select auth.uid())
        )
    );

grant select, insert, update, delete on public.interview_sessions to authenticated;
grant select, insert, update on public.interview_answers to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
    'interview-resumes',
    'interview-resumes',
    false,
    10485760,
    array[
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users can upload their own interview resumes"
    on storage.objects;
create policy "Users can upload their own interview resumes"
    on storage.objects
    for insert
    to authenticated
    with check (
        bucket_id = 'interview-resumes'
        and (storage.foldername(name))[1] = (select auth.uid())::text
    );

drop policy if exists "Users can read their own interview resumes"
    on storage.objects;
create policy "Users can read their own interview resumes"
    on storage.objects
    for select
    to authenticated
    using (
        bucket_id = 'interview-resumes'
        and (storage.foldername(name))[1] = (select auth.uid())::text
    );

drop policy if exists "Users can update their own interview resumes"
    on storage.objects;
create policy "Users can update their own interview resumes"
    on storage.objects
    for update
    to authenticated
    using (
        bucket_id = 'interview-resumes'
        and (storage.foldername(name))[1] = (select auth.uid())::text
    )
    with check (
        bucket_id = 'interview-resumes'
        and (storage.foldername(name))[1] = (select auth.uid())::text
    );

drop policy if exists "Users can delete their own interview resumes"
    on storage.objects;
create policy "Users can delete their own interview resumes"
    on storage.objects
    for delete
    to authenticated
    using (
        bucket_id = 'interview-resumes'
        and (storage.foldername(name))[1] = (select auth.uid())::text
    );

create or replace function public.get_interview_dashboard_summary()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
    with completed as (
        select
            id,
            configuration,
            result,
            completed_at,
            started_at,
            created_at,
            duration_seconds,
            coalesce(completed_at, started_at, created_at) as completed_on,
            case
                when coalesce(
                    result ->> 'overallScore',
                    case
                        when jsonb_typeof(result -> 'categoryBreakdown') = 'array'
                        then result ->> 'score'
                    end
                ) ~ '^[0-9]+([.][0-9]+)?%?$'
                then trim(trailing '%' from coalesce(
                    result ->> 'overallScore',
                    case
                        when jsonb_typeof(result -> 'categoryBreakdown') = 'array'
                        then result ->> 'score'
                    end
                ))::numeric
            end as report_score
        from public.interview_sessions
        where user_id = (select auth.uid())
          and status = 'completed'
    ),
    stats as (
        select
            count(*)::integer as total_interviews,
            round(avg(report_score))::integer as average_score,
            count(*) filter (where report_score is not null)::integer as scored_interviews,
            count(*) filter (
                where completed_on >= date_trunc('week', now())
            )::integer as completed_this_week
        from completed
    ),
    category_scores as (
        select
            breakdown.item ->> 'category' as name,
            round(avg(
                case
                    when breakdown.item ->> 'score' ~ '^[0-9]+([.][0-9]+)?$'
                    then (breakdown.item ->> 'score')::numeric
                end
            ))::integer as score
        from completed
        cross join lateral jsonb_array_elements(
            case
                when jsonb_typeof(result -> 'categoryBreakdown') = 'array'
                then result -> 'categoryBreakdown'
                else '[]'::jsonb
            end
        ) as breakdown(item)
        where breakdown.item ->> 'category' is not null
        group by breakdown.item ->> 'category'
    ),
    category_performance as (
        select coalesce(
            jsonb_agg(jsonb_build_object('name', name, 'score', score) order by name),
            '[]'::jsonb
        ) as categories
        from category_scores
    ),
    recent as (
        select coalesce(
            jsonb_agg(
                jsonb_build_object(
                    'id', id,
                    'role', configuration ->> 'role',
                    'type', configuration ->> 'type',
                    'completedAt', completed_on,
                    'score', report_score,
                    'durationSeconds', duration_seconds,
                    'answeredQuestions', case
                        when result ->> 'answeredQuestions' ~ '^[0-9]+$'
                        then (result ->> 'answeredQuestions')::integer
                    end,
                    'totalQuestions', case
                        when result ->> 'totalQuestions' ~ '^[0-9]+$'
                        then (result ->> 'totalQuestions')::integer
                    end,
                    'completionRate', case
                        when result ->> 'completionRate' ~ '^[0-9]+$'
                        then (result ->> 'completionRate')::integer
                    end,
                    'averageWordsPerAnswer', case
                        when result ->> 'averageWordsPerAnswer' ~ '^[0-9]+$'
                        then (result ->> 'averageWordsPerAnswer')::integer
                    end
                )
                order by completed_at desc
            ),
            '[]'::jsonb
        ) as interviews
        from (
            select *
            from completed
            order by completed_on desc
            limit 10
        ) recent_interviews
    ),
    practice_days as (
        select coalesce(
            jsonb_agg(to_char(day, 'YYYY-MM-DD') order by day desc),
            '[]'::jsonb
        ) as days
        from (
            select distinct (completed_on at time zone 'UTC')::date as day
            from completed
            where completed_on >= now() - interval '366 days'
        ) distinct_days
    )
    select jsonb_build_object(
        'totalInterviews', stats.total_interviews,
        'averageScore', stats.average_score,
        'scoredInterviewCount', stats.scored_interviews,
        'completedThisWeek', stats.completed_this_week,
        'categoryPerformance', category_performance.categories,
        'recentInterviews', recent.interviews,
        'practiceDays', practice_days.days
    )
    from stats, category_performance, recent, practice_days;
$$;

grant execute on function public.get_interview_dashboard_summary() to authenticated;

notify pgrst, 'reload schema';
