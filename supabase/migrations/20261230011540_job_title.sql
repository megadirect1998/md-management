alter table public.employees add column job_title text not null default '';
grant update (job_title) on public.employees to authenticated;
