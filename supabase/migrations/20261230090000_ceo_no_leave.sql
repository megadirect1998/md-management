-- 직급이 대표인 사람은 근로자가 아니므로 연차가 생기지 않는다.
create function public.granted_days(e public.employees, on_date date) returns numeric
language sql immutable set search_path = '' as
$$ select case when e.job_title = '대표' then 0 else public.granted_days(e.hired_on, on_date) end $$;
revoke execute on function public.granted_days(public.employees, date) from public, anon;
grant execute on function public.granted_days(public.employees, date) to authenticated;

create or replace function public.leave_balances(p_on date default public.kst_today())
returns table (employee_id uuid, year_start date, year_end date, granted numeric, added numeric,
  adjusted numeric, approved numeric, pending numeric, paid numeric, urge_from date, assign_by date, remaining numeric)
language sql stable set search_path = '' as $$
  select b.*, b.granted + b.adjusted - b.approved - b.pending - b.paid
  from (
    select e.id, y.s, y.e - 1, public.granted_days(e.*, p_on) as granted, a.added, a.adjusted,
      r.approved, r.pending,
      (select coalesce(sum(p.days), 0) from public.leave_payouts p
        where p.employee_id = e.id and p.applies_on >= y.s and p.applies_on < y.e) as paid,
      public.add_months(y.e, -6), public.add_months(y.e, -2) - 1
    from public.employees e
    cross join lateral (select public.leave_year_start(e.hired_on, p_on) as s) s
    cross join lateral (select s.s, case when s.s >= '2027-01-01' then (date_trunc('year', s.s) + interval '1 year')::date
      else least(public.add_months(s.s, 12), '2027-01-01') end as e) y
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
    where public.granted_days(emp, c.at) + bal.adjusted - bal.paid < v_days + (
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
