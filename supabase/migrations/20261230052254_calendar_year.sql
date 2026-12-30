-- 2027-01-01부터 연차를 입사일이 아니라 달력의 해(1월 1일~12월 31일)로 센다. 그 전 날짜는 입사일 기준 그대로 계산한다.
create or replace function public.leave_year_start(hired date, on_date date) returns date
language sql immutable set search_path = '' as $$
  select case when d >= '2027-01-01' then greatest(date_trunc('year', d)::date, hired)
    else public.add_months(hired, greatest(public.months_served(hired, on_date), 0) / 12 * 12) end
  from (select greatest(hired, on_date) as d) x
$$;

-- 입사 다음 해에는 전년도에 일한 날의 비율(0.5일 단위 올림)에, 만 1년까지 매달 생기는 1일을 더한다.
drop function public.granted_days(date, date);
create function public.granted_days(hired date, on_date date) returns numeric
language sql immutable set search_path = '' as $$
  select case
    when on_date < '2027-01-01' or on_date < hired then
      case when m < 12 then greatest(m, 0) else least(25, 15 + (m / 12 - 1) / 2) end
    when s >= 12 then least(25, 15 + (s / 12 - 1) / 2)
    when hired >= j then least(m, 11)
    else ceil(30.0 * (j - hired) / (j - (j - interval '1 year')::date)) / 2 + least(m, 11) - public.months_served(hired, j - 1)
  end
  from (select date_trunc('year', on_date)::date as j) y
  cross join lateral (select public.months_served(hired, on_date) as m, public.months_served(hired, y.j) as s) x
$$;
revoke execute on function public.granted_days(date, date) from public, anon;
grant execute on function public.granted_days(date, date) to authenticated;

create or replace function public.leave_balances(p_on date default public.kst_today())
returns table (employee_id uuid, year_start date, year_end date, granted numeric, added numeric,
  adjusted numeric, approved numeric, pending numeric, paid numeric, urge_from date, assign_by date, remaining numeric)
language sql stable set search_path = '' as $$
  select b.*, b.granted + b.adjusted - b.approved - b.pending - b.paid
  from (
    select e.id, y.s, y.e - 1, public.granted_days(e.hired_on, p_on) as granted, a.added, a.adjusted,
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

-- 2026년 잔여는 도입 전 사용분이 없어 실제와 다르므로 2027년에는 정리 대상으로 올리지 않는다(사용자 결정).
create or replace function public.expired_leaves()
returns table (employee_id uuid, year_end date, remaining numeric)
language sql stable set search_path = '' as $$
  -- shortcut: 직원 수의 제곱만큼 계산한다. 수백 명이 되면 직원 한 명용 함수로 나눈다.
  select b.employee_id, b.year_end, b.remaining
  from public.employees e
  cross join lateral public.leave_balances(public.leave_year_start(e.hired_on, public.kst_today()) - 1) b
  where e.active and b.employee_id = e.id and b.remaining > 0
    and public.leave_year_start(e.hired_on, public.kst_today()) > e.hired_on
    and public.leave_year_start(e.hired_on, public.kst_today()) <> '2027-01-01'
$$;
