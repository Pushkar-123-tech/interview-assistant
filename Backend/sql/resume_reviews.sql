create table if not exists public.resume_reviews (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users (id) on delete cascade,
    file_name text not null,
    resume_text text not null,
    job_description text not null default '',
    analysis jsonb not null,
    created_at timestamptz not null default now()
);

create index if not exists resume_reviews_user_created_at_idx
    on public.resume_reviews (user_id, created_at desc);

alter table public.resume_reviews enable row level security;

drop policy if exists "Users can read their own resume reviews"
    on public.resume_reviews;
create policy "Users can read their own resume reviews"
    on public.resume_reviews
    for select
    using ((select auth.uid()) = user_id);

drop policy if exists "Users can create their own resume reviews"
    on public.resume_reviews;
create policy "Users can create their own resume reviews"
    on public.resume_reviews
    for insert
    with check ((select auth.uid()) = user_id);

grant select, insert on public.resume_reviews to authenticated;

notify pgrst, 'reload schema';
