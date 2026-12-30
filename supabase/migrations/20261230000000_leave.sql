create table public.employees (
  id uuid primary key references auth.users (id),
  name text not null check (trim(name) <> ''),
  email text not null unique,
  department text not null default '',
  hired_on date not null,
  is_admin boolean not null default false,
  active boolean not null default true,
  must_change_password boolean not null default true
);

create table public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id),
  kind text not null check (kind in ('full', 'am', 'pm')),
  start_date date not null,
  end_date date not null check (end_date >= start_date),
  days numeric(4, 1) not null check (days > 0),
  reason text not null default '' check (length(reason) <= 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by uuid references public.employees (id),
  decided_at timestamptz,
  decision_note text not null default '' check (length(decision_note) <= 500),
  created_at timestamptz not null default now()
);
create index on public.leave_requests (employee_id, start_date);
create index on public.leave_requests (start_date);

create table public.leave_adjustments (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id),
  applies_on date not null,
  days numeric(4, 1) not null check (days <> 0 and days * 2 = trunc(days * 2)),
  reason text not null check (trim(reason) <> ''),
  created_by uuid not null default auth.uid() references public.employees (id),
  created_at timestamptz not null default now()
);
create index on public.leave_adjustments (employee_id, applies_on);

create table public.holidays (
  day date primary key,
  name text not null check (trim(name) <> '')
);

-- 2027년 평일 공휴일(월력요항). 주말과 겹치는 날은 원래 차감하지 않으므로 넣지 않는다.
insert into public.holidays values
  ('2027-01-01', '신정'), ('2027-02-08', '설날 연휴'), ('2027-02-09', '설날 대체공휴일'),
  ('2027-03-01', '삼일절'), ('2027-05-03', '노동절 대체공휴일'), ('2027-05-05', '어린이날'),
  ('2027-05-13', '부처님오신날'), ('2027-07-19', '제헌절 대체공휴일'), ('2027-08-16', '광복절 대체공휴일'),
  ('2027-09-14', '추석 연휴'), ('2027-09-15', '추석'), ('2027-09-16', '추석 연휴'),
  ('2027-10-04', '개천절 대체공휴일'), ('2027-10-11', '한글날 대체공휴일'), ('2027-12-27', '성탄절 대체공휴일');

create function public.kst_today() returns date
language sql stable set search_path = '' as
$$ select (now() at time zone 'Asia/Seoul')::date $$;

-- 해당 날짜가 없는 달(1/31 + 1개월)은 다음 달 1일로 본다(민법 제160조).
create function public.add_months(d date, n int) returns date
language sql immutable set search_path = '' as $$
  select (d + make_interval(months => n))::date
    + (extract(day from d + make_interval(months => n)) < extract(day from d))::int
$$;

create function public.months_served(hired date, on_date date) returns int
language sql immutable set search_path = '' as $$
  select m - (public.add_months(hired, m) > on_date)::int
  from (select ((extract(year from on_date) - extract(year from hired)) * 12
    + extract(month from on_date) - extract(month from hired))::int as m) x
$$;

create function public.leave_year_start(hired date, on_date date) returns date
language sql immutable set search_path = '' as
$$ select public.add_months(hired, greatest(public.months_served(hired, on_date), 0) / 12 * 12) $$;

-- 근로기준법 제60조. 개근과 출근율 80%는 충족한 것으로 본다.
create function public.granted_days(hired date, on_date date) returns int
language sql immutable set search_path = '' as $$
  select case when m < 12 then greatest(m, 0) else least(25, 15 + (m / 12 - 1) / 2) end
  from (select public.months_served(hired, on_date) as m) x
$$;

create function public.is_active() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.employees where id = auth.uid() and active) $$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.employees where id = auth.uid() and active and is_admin) $$;

create function public.leave_days(p_kind text, p_start date, p_end date) returns numeric
language sql stable set search_path = '' as $$
  select count(*) * case when p_kind = 'full' then 1 else 0.5 end
  from generate_series(p_start, least(p_end, p_start + 366), interval '1 day') d
  where extract(isodow from d) < 6
    and not exists (select 1 from public.holidays h where h.day = d::date)
$$;

-- 호출자가 볼 수 있는 직원만 나온다(RLS).
create function public.leave_balances(p_on date default public.kst_today())
returns table (employee_id uuid, year_start date, year_end date, granted numeric,
  adjusted numeric, approved numeric, pending numeric, remaining numeric)
language sql stable set search_path = '' as $$
  select b.*, b.granted + b.adjusted - b.approved - b.pending
  from (
    select e.id, y.s, y.e - 1, public.granted_days(e.hired_on, p_on)::numeric as granted,
      (select coalesce(sum(a.days), 0) from public.leave_adjustments a
        where a.employee_id = e.id and a.applies_on >= y.s and a.applies_on < y.e) as adjusted,
      r.approved, r.pending
    from public.employees e
    cross join lateral (select public.leave_year_start(e.hired_on, p_on) as s) s
    cross join lateral (select s.s, public.add_months(e.hired_on,
      greatest(public.months_served(e.hired_on, p_on), 0) / 12 * 12 + 12) as e) y
    cross join lateral (
      select coalesce(sum(q.days) filter (where q.status = 'approved'), 0) as approved,
        coalesce(sum(q.days) filter (where q.status = 'pending'), 0) as pending
      from public.leave_requests q
      where q.employee_id = e.id and q.start_date >= y.s and q.start_date < y.e) r
  ) b
$$;

create function public.request_leave(p_kind text, p_start date, p_end date, p_reason text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  emp public.employees;
  bal record;
  v_days numeric;
  v_id uuid;
begin
  -- 행 잠금으로 같은 직원의 동시 신청을 차례로 처리한다.
  select * into emp from public.employees where id = auth.uid() and active for update;
  if not found then raise exception '재직 중인 직원만 신청할 수 있습니다.'; end if;
  if p_kind is null or p_kind not in ('full', 'am', 'pm') then raise exception '휴가 종류를 선택하세요.'; end if;
  if p_start is null or p_end is null or p_end < p_start then
    raise exception '시작일과 종료일을 확인하세요.';
  end if;
  if p_start < public.kst_today() then raise exception '오늘 이후 날짜만 신청할 수 있습니다.'; end if;
  if p_start < emp.hired_on then raise exception '입사일 이후 날짜만 신청할 수 있습니다.'; end if;
  if p_kind <> 'full' and p_start <> p_end then raise exception '반차는 하루만 선택하세요.'; end if;

  select * into bal from public.leave_balances(p_start) b where b.employee_id = emp.id;
  if p_end > bal.year_end then
    raise exception '연차 사용 기한(%)을 넘습니다. 기한 전후로 나눠 신청하세요.', bal.year_end;
  end if;

  v_days := public.leave_days(p_kind, p_start, p_end);
  if v_days = 0 then raise exception '선택한 기간은 모두 휴일입니다.'; end if;

  if exists (select 1 from public.leave_requests r
    where r.employee_id = emp.id and r.status in ('pending', 'approved')
      and r.start_date <= p_end and r.end_date >= p_start
      and (r.kind = 'full' or p_kind = 'full' or r.kind = p_kind)) then
    raise exception '이미 신청한 날짜와 겹칩니다.';
  end if;

  -- 1년 미만은 발생분이 매달 늘기 때문에, 이 날짜와 이후 신청일마다 누적 사용분을 확인한다.
  if exists (
    select 1 from (
      select p_start as at
      union select r.start_date from public.leave_requests r
      where r.employee_id = emp.id and r.status in ('pending', 'approved')
        and r.start_date > p_start and r.start_date <= bal.year_end) c
    where public.granted_days(emp.hired_on, c.at) + bal.adjusted < v_days + (
      select coalesce(sum(r.days), 0) from public.leave_requests r
      where r.employee_id = emp.id and r.status in ('pending', 'approved')
        and r.start_date between bal.year_start and c.at)) then
    raise exception '남은 연차가 부족합니다.';
  end if;

  insert into public.leave_requests (employee_id, kind, start_date, end_date, days, reason)
  values (emp.id, p_kind, p_start, p_end, v_days, coalesce(trim(p_reason), ''))
  returning id into v_id;
  return v_id;
end $$;

create function public.set_leave_status(p_id uuid, p_status text, p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.leave_requests;
  v_note text := coalesce(trim(p_note), '');
begin
  select * into r from public.leave_requests where id = p_id for update;
  if not found or not (public.is_admin() or (public.is_active() and r.employee_id = auth.uid())) then
    raise exception '신청을 찾을 수 없습니다.';
  end if;
  if not ((r.status = 'pending' and p_status = 'cancelled' and r.employee_id = auth.uid())
    or (public.is_admin() and r.status = 'pending' and p_status in ('approved', 'rejected'))
    or (public.is_admin() and r.status = 'approved' and p_status = 'cancelled')) then
    raise exception '이미 처리됐거나 권한이 없는 신청입니다. 새로고침해 확인하세요.';
  end if;
  if p_status = 'rejected' and v_note = '' then raise exception '반려 사유를 입력하세요.'; end if;
  update public.leave_requests
  set status = p_status, decision_note = v_note, decided_by = auth.uid(), decided_at = now()
  where id = p_id;
end $$;

create function public.password_changed() returns void
language sql security definer set search_path = '' as
$$ update public.employees set must_change_password = false where id = auth.uid() $$;

create function public.keep_own_admin() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.id = auth.uid() and not (new.is_admin and new.active) and old.is_admin then
    raise exception '자신의 관리자 권한이나 재직 상태는 해제할 수 없습니다.';
  end if;
  return new;
end $$;
create trigger keep_own_admin before update on public.employees
for each row execute function public.keep_own_admin();

alter table public.employees enable row level security;
alter table public.leave_requests enable row level security;
alter table public.leave_adjustments enable row level security;
alter table public.holidays enable row level security;

create policy "본인 또는 관리자 조회" on public.employees for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));
create policy "관리자 수정" on public.employees for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "본인 또는 관리자 조회" on public.leave_requests for select to authenticated
  using ((select public.is_admin()) or (employee_id = (select auth.uid()) and (select public.is_active())));
create policy "본인 또는 관리자 조회" on public.leave_adjustments for select to authenticated
  using ((select public.is_admin()) or (employee_id = (select auth.uid()) and (select public.is_active())));
create policy "관리자 입력" on public.leave_adjustments for insert to authenticated
  with check ((select public.is_admin()) and created_by = (select auth.uid()));
create policy "재직자 조회" on public.holidays for select to authenticated using ((select public.is_active()));
create policy "관리자 추가" on public.holidays for insert to authenticated with check ((select public.is_admin()));
create policy "관리자 삭제" on public.holidays for delete to authenticated using ((select public.is_admin()));

revoke all on public.employees, public.leave_requests, public.leave_adjustments, public.holidays
  from anon, authenticated;
grant select on public.employees, public.leave_requests, public.leave_adjustments, public.holidays to authenticated;
grant update (name, department, hired_on, is_admin, active) on public.employees to authenticated;
grant insert (employee_id, applies_on, days, reason) on public.leave_adjustments to authenticated;
grant insert, delete on public.holidays to authenticated;
grant select, insert, update on public.employees to service_role;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
