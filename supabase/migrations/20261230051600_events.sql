-- 달력에 보이는 회사 행사. 연차 일수 계산에는 쓰지 않는다.
create table public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (trim(title) <> '' and length(title) <= 50),
  start_date date not null,
  end_date date not null,
  check (end_date >= start_date)
);
create index on public.events (start_date);
alter table public.events enable row level security;
create policy "관리자 조회" on public.events for select to authenticated using ((select public.is_admin()));
create policy "최고관리자 추가" on public.events for insert to authenticated with check ((select public.can_edit()));
create policy "최고관리자 수정" on public.events for update to authenticated
  using ((select public.can_edit())) with check ((select public.can_edit()));
create policy "최고관리자 삭제" on public.events for delete to authenticated using ((select public.can_edit()));
revoke all on public.events from anon, authenticated;
grant select, delete, insert (title, start_date, end_date), update (title, start_date, end_date) on public.events to authenticated;
