-- 휴가 종류
create table public.leave_kinds (
  id text primary key default gen_random_uuid()::text,
  name text not null unique check (trim(name) <> ''),
  days numeric(4, 3) not null check (days > 0 and days <= 1 and days * 8 = trunc(days * 8)),
  deducts boolean not null default true,
  active boolean not null default true,
  created_at timestamptz not null default clock_timestamp()
);
insert into public.leave_kinds (id, name, days, deducts) values
  ('full', '연차', 1, true), ('am', '오전 반차', 0.5, true), ('pm', '오후 반차', 0.5, true),
  ('quarter', '반반차', 0.25, true), ('late', '지각(1시간)', 0.125, true),
  ('family', '경조휴가', 1, false), ('reserve', '예비군 훈련', 1, false), ('sick', '병가', 1, false);

-- 신청할 때의 차감 여부를 남겨, 설정을 바꿔도 지난 신청의 일수는 그대로 둔다.
alter table public.leave_requests
  drop constraint leave_requests_kind_check,
  add foreign key (kind) references public.leave_kinds (id),
  add column deducts boolean not null default true,
  alter column days type numeric(6, 3);
alter table public.leave_adjustments
  drop constraint leave_adjustments_days_check,
  alter column days type numeric(6, 3),
  add constraint leave_adjustments_days_check check (days <> 0 and days * 8 = trunc(days * 8));

-- 부서와 직급 목록
create table public.choices (
  kind text not null check (kind in ('department', 'job_title')),
  name text not null check (trim(name) <> ''),
  created_at timestamptz not null default clock_timestamp(),
  primary key (kind, name)
);
insert into public.choices (kind, name) values
  ('department', '홍보팀'), ('department', '경영지원팀'), ('department', '영업지원팀'),
  ('job_title', '팀장'), ('job_title', '과장'), ('job_title', '대리'), ('job_title', '사원');
insert into public.choices (kind, name)
  select 'department', department from public.employees where trim(department) <> ''
  union select 'job_title', job_title from public.employees where trim(job_title) <> ''
  on conflict do nothing;

-- 급여는 본인 조회가 되는 employees에 두지 않고 관리자만 읽는 표에 둔다.
create table public.employee_wages (
  employee_id uuid primary key references public.employees (id),
  monthly numeric(10, 0) not null check (monthly > 0)
);

create table public.leave_payouts (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id),
  applies_on date not null, -- 이 날짜가 속한 근속연도의 연차에서 뺀다
  paid_on date not null,
  days numeric(6, 3) not null check (days > 0 and days * 8 = trunc(days * 8)),
  amount numeric(12, 0) not null check (amount >= 0),
  created_by uuid not null default auth.uid() references public.employees (id),
  created_at timestamptz not null default now()
);
create index on public.leave_payouts (employee_id, applies_on);

create table public.leave_notices (
  employee_id uuid not null references public.employees (id),
  year_end date not null,
  step text not null check (step in ('urge', 'plan', 'assign')),
  done_on date not null default public.kst_today(),
  dates date[] not null default '{}',
  created_by uuid not null default auth.uid() references public.employees (id),
  primary key (employee_id, year_end, step)
);

create or replace function public.leave_days(p_kind text, p_start date, p_end date) returns numeric
language sql stable set search_path = '' as $$
  select count(*) * (select k.days from public.leave_kinds k where k.id = p_kind)
  from generate_series(p_start, least(p_end, p_start + 366), interval '1 day') d
  where extract(isodow from d) < 6
    and not exists (select 1 from public.holidays h where h.day = d::date)
$$;

-- urge_from, assign_by: 근로기준법 제61조. 1년 미만은 3개월 전 촉구, 1개월 전까지 지정. 그 외는 6개월, 2개월.
drop function public.leave_balances(date);
create function public.leave_balances(p_on date default public.kst_today())
returns table (employee_id uuid, year_start date, year_end date, granted numeric, added numeric,
  adjusted numeric, approved numeric, pending numeric, paid numeric, urge_from date, assign_by date, remaining numeric)
language sql stable set search_path = '' as $$
  select b.*, b.granted + b.adjusted - b.approved - b.pending - b.paid
  from (
    select e.id, y.s, y.e - 1, public.granted_days(e.hired_on, p_on)::numeric as granted, a.added, a.adjusted,
      r.approved, r.pending,
      (select coalesce(sum(p.days), 0) from public.leave_payouts p
        where p.employee_id = e.id and p.applies_on >= y.s and p.applies_on < y.e) as paid,
      public.add_months(y.e, case when y.first then -3 else -6 end),
      public.add_months(y.e, case when y.first then -1 else -2 end) - 1
    from public.employees e
    cross join lateral (select public.leave_year_start(e.hired_on, p_on) as s,
      public.add_months(e.hired_on, greatest(public.months_served(e.hired_on, p_on), 0) / 12 * 12 + 12) as e,
      public.months_served(e.hired_on, p_on) < 12 as first) y
    cross join lateral (
      select coalesce(sum(j.days) filter (where j.days > 0), 0) as added, coalesce(sum(j.days), 0) as adjusted
      from public.leave_adjustments j
      where j.employee_id = e.id and j.applies_on >= y.s and j.applies_on < y.e) a
    cross join lateral (
      select coalesce(sum(q.days) filter (where q.status = 'approved'), 0) as approved,
        coalesce(sum(q.days) filter (where q.status = 'pending'), 0) as pending
      from public.leave_requests q
      where q.employee_id = e.id and q.deducts and q.start_date >= y.s and q.start_date < y.e) r
  ) b
$$;

create or replace function public.request_leave(p_kind text, p_start date, p_end date, p_reason text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  emp public.employees;
  k public.leave_kinds;
  bal record;
  v_days numeric;
  v_id uuid;
begin
  -- 행 잠금으로 같은 직원의 동시 신청을 차례로 처리한다.
  select * into emp from public.employees where id = auth.uid() and active for update;
  if not found then raise exception '재직 중인 직원만 신청할 수 있습니다.'; end if;
  select * into k from public.leave_kinds where id = p_kind and active;
  if not found then raise exception '휴가 종류를 선택하세요.'; end if;
  if p_start is null or p_end is null or p_end < p_start then
    raise exception '시작일과 종료일을 확인하세요.';
  end if;
  if p_start < public.kst_today() then raise exception '오늘 이후 날짜만 신청할 수 있습니다.'; end if;
  if p_start < emp.hired_on then raise exception '입사일 이후 날짜만 신청할 수 있습니다.'; end if;
  if k.days < 1 and p_start <> p_end then raise exception '반차처럼 하루보다 짧은 휴가는 하루만 선택하세요.'; end if;
  if p_end > p_start + 366 then raise exception '한 번에 1년까지만 신청할 수 있습니다.'; end if;

  select * into bal from public.leave_balances(p_start) b where b.employee_id = emp.id;
  if k.deducts and p_end > bal.year_end then
    raise exception '연차 사용 기한(%)을 넘습니다. 기한 전후로 나눠 신청하세요.', bal.year_end;
  end if;

  v_days := public.leave_days(p_kind, p_start, p_end);
  if v_days = 0 then raise exception '선택한 기간은 모두 휴일입니다.'; end if;

  -- 하루짜리는 어떤 신청과도, 반차 같은 부분 휴가는 같은 종류이거나 합이 하루를 넘으면 겹친다.
  if exists (select 1 from public.leave_requests r join public.leave_kinds o on o.id = r.kind
      where r.employee_id = emp.id and r.status in ('pending', 'approved')
        and r.start_date <= p_end and r.end_date >= p_start
        and (o.days = 1 or k.days = 1 or r.kind = p_kind))
    or (k.days < 1 and v_days + (select coalesce(sum(r.days), 0) from public.leave_requests r
      where r.employee_id = emp.id and r.status in ('pending', 'approved')
        and r.start_date = p_start and r.end_date = p_start) > 1) then
    raise exception '이미 신청한 날짜와 겹칩니다.';
  end if;

  -- 1년 미만은 발생분이 매달 늘기 때문에, 이 날짜와 이후 신청일마다 누적 사용분을 확인한다.
  if k.deducts and exists (
    select 1 from (
      select p_start as at
      union select r.start_date from public.leave_requests r
      where r.employee_id = emp.id and r.deducts and r.status in ('pending', 'approved')
        and r.start_date > p_start and r.start_date <= bal.year_end) c
    where public.granted_days(emp.hired_on, c.at) + bal.adjusted - bal.paid < v_days + (
      select coalesce(sum(r.days), 0) from public.leave_requests r
      where r.employee_id = emp.id and r.deducts and r.status in ('pending', 'approved')
        and r.start_date between bal.year_start and c.at)) then
    raise exception '남은 연차가 부족합니다.';
  end if;

  insert into public.leave_requests (employee_id, kind, start_date, end_date, days, reason, deducts)
  values (emp.id, p_kind, p_start, p_end, v_days, coalesce(trim(p_reason), ''), k.deducts)
  returning id into v_id;
  return v_id;
end $$;

-- 직전 근속연도에서 기한이 끝났는데 남아 있는 연차. 호출자가 볼 수 있는 직원만 나온다(RLS).
create function public.expired_leaves()
returns table (employee_id uuid, year_end date, remaining numeric)
language sql stable set search_path = '' as $$
  -- shortcut: 직원 수의 제곱만큼 계산한다. 수백 명이 되면 직원 한 명용 함수로 나눈다.
  select b.employee_id, b.year_end, b.remaining
  from public.employees e
  cross join lateral public.leave_balances(public.leave_year_start(e.hired_on, public.kst_today()) - 1) b
  where e.active and b.employee_id = e.id and b.remaining > 0
    and public.leave_year_start(e.hired_on, public.kst_today()) > e.hired_on
$$;

create function public.daily_wage(p_monthly numeric) returns numeric
language sql immutable set search_path = '' as $$ select trunc(p_monthly / 209 * 8) $$;

-- 기한이 끝난 연차를 이월, 소멸, 수당 지급 중 하나로 정리한다.
create function public.close_expired(p_employee uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  x record;
  v_monthly numeric;
begin
  if not public.is_admin() then raise exception '관리자만 할 수 있습니다.'; end if;
  perform 1 from public.employees where id = p_employee for update;
  select * into x from public.expired_leaves() l where l.employee_id = p_employee;
  if not found then raise exception '이미 정리했거나 남은 연차가 없습니다.'; end if;
  if p_action = 'pay' then
    select monthly into v_monthly from public.employee_wages where employee_id = p_employee;
    if not found then raise exception '직원 화면에서 월 통상임금을 먼저 입력하세요.'; end if;
    insert into public.leave_payouts (employee_id, applies_on, paid_on, days, amount)
    values (p_employee, x.year_end, public.kst_today(), x.remaining, trunc(public.daily_wage(v_monthly) * x.remaining));
  elsif p_action in ('carry', 'expire') then
    insert into public.leave_adjustments (employee_id, applies_on, days, reason)
    values (p_employee, x.year_end, -x.remaining, case p_action when 'carry' then '다음 해로 이월' else '기한이 끝나 소멸' end);
    if p_action = 'carry' then
      insert into public.leave_adjustments (employee_id, applies_on, days, reason)
      values (p_employee, x.year_end + 1, x.remaining, '이월');
    end if;
  else
    raise exception '정리 방법을 선택하세요.';
  end if;
end $$;

alter table public.leave_kinds enable row level security;
alter table public.choices enable row level security;
alter table public.employee_wages enable row level security;
alter table public.leave_payouts enable row level security;
alter table public.leave_notices enable row level security;

create policy "재직자 조회" on public.leave_kinds for select to authenticated using ((select public.is_active()));
create policy "관리자 추가" on public.leave_kinds for insert to authenticated with check ((select public.is_admin()));
create policy "관리자 수정" on public.leave_kinds for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "관리자 전용" on public.choices for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "관리자 전용" on public.employee_wages for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "관리자 전용" on public.leave_notices for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()) and created_by = (select auth.uid()));
create policy "본인 또는 관리자 조회" on public.leave_payouts for select to authenticated
  using ((select public.is_admin()) or (employee_id = (select auth.uid()) and (select public.is_active())));
create policy "관리자 입력" on public.leave_payouts for insert to authenticated
  with check ((select public.is_admin()) and created_by = (select auth.uid()));
create policy "관리자 삭제" on public.leave_payouts for delete to authenticated using ((select public.is_admin()));

revoke all on public.leave_kinds, public.choices, public.employee_wages, public.leave_payouts, public.leave_notices
  from anon, authenticated;
grant select on public.leave_kinds, public.choices, public.employee_wages, public.leave_payouts, public.leave_notices to authenticated;
grant insert (name, days, deducts), update (deducts, active) on public.leave_kinds to authenticated;
grant insert (kind, name), delete on public.choices to authenticated;
grant insert, update, delete on public.employee_wages to authenticated;
grant insert (employee_id, applies_on, paid_on, days, amount), delete on public.leave_payouts to authenticated;
grant insert (employee_id, year_end, step, dates), delete on public.leave_notices to authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
