-- npm test 로 실행한다. 모든 변경은 마지막에 되돌린다.
begin;
-- 결과가 실행하는 날에 따라 달라지지 않게 오늘을 고정한다.
create or replace function public.kst_today() returns date language sql stable set search_path = '' as $$ select '2028-03-15'::date $$;
do $$
declare
  c record;
  u uuid := gen_random_uuid();
  t date := public.kst_today();
  m date;
  x date;
begin
  for c in select * from (values
    ('2026-01-15', '2026-01-15', 0), ('2026-01-15', '2026-02-14', 0), ('2026-01-15', '2026-02-15', 1),
    ('2026-01-15', '2026-12-15', 11), ('2025-01-15', '2026-01-14', 11), ('2025-01-15', '2026-01-15', 15),
    ('2020-03-02', '2022-03-02', 15), ('2020-03-02', '2023-03-01', 15), ('2020-03-02', '2023-03-02', 16),
    ('2020-03-02', '2025-03-02', 17), ('2000-03-02', '2021-03-02', 25), ('2000-03-02', '2030-03-02', 25),
    ('2026-01-31', '2026-02-28', 0), ('2026-01-31', '2026-03-01', 1), ('2026-01-31', '2026-03-31', 2),
    ('2024-02-29', '2025-02-28', 11), ('2024-02-29', '2025-03-01', 15), ('2024-02-29', '2026-12-31', 15),
    ('2027-05-01', '2027-04-01', 0),
    -- 2027년부터는 1월 1일 기준
    ('2010-04-01', '2027-01-01', 22), ('2010-04-01', '2027-12-31', 22), ('2021-03-08', '2027-01-01', 17),
    ('2023-11-06', '2027-01-01', 16), ('2024-11-14', '2027-01-01', 15), ('2024-11-14', '2028-01-01', 16),
    ('2026-03-03', '2027-01-01', 12.5), ('2026-03-03', '2027-01-03', 13.5), ('2026-03-03', '2027-12-31', 14.5), ('2026-03-03', '2028-01-01', 15),
    ('2026-11-12', '2026-12-31', 1), ('2026-11-12', '2027-01-01', 2.5), ('2026-11-12', '2027-01-12', 3.5), ('2026-11-12', '2027-12-31', 12.5),
    ('2026-12-01', '2027-01-01', 2.5), ('2026-12-01', '2027-12-31', 12.5), ('2026-12-31', '2027-01-01', 0.5),
    ('2027-01-01', '2027-12-31', 11), ('2027-01-01', '2028-01-01', 15), ('2027-01-01', '2030-01-01', 16), ('2027-06-15', '2027-12-31', 6)
  ) v(hired, on_date, want) loop
    assert public.granted_days(c.hired::date, c.on_date::date) = c.want,
      format('granted %s %s: %s, want %s', c.hired, c.on_date, public.granted_days(c.hired::date, c.on_date::date), c.want);
  end loop;

  assert public.leave_days('full', '2027-02-05', '2027-02-10') = 2, '설 연휴와 주말 제외';
  assert public.leave_days('am', '2027-02-10', '2027-02-10') = 0.5, '반차';
  assert public.leave_days('full', '2027-02-06', '2027-02-09') = 0, '휴일만';

  -- 이후 날짜 계산이 실행하는 날의 공휴일에 흔들리지 않게 한다.
  delete from public.holidays;
  insert into auth.users (id, email) values (u, 'sqltest@example.com');
  insert into public.employees (id, name, email, hired_on)
    values (u, '테스트', 'sqltest@example.com', '2025-02-15');
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true);
  m := t + 8 - extract(isodow from t)::int; -- 다음 월요일

  perform public.request_leave('full', m, m + 6);
  assert (select approved + pending = 5 and remaining = 10 from public.leave_balances(m) where employee_id = u), '잔여';
  perform public.request_leave('am', m + 7, m + 7);
  perform public.request_leave('pm', m + 7, m + 7);

  for c in select * from (values
    ('full', m + 4, m + 8, '이미 신청한 날짜와 겹칩니다.'),
    ('am', m + 7, m + 7, '이미 신청한 날짜와 겹칩니다.'),
    ('am', m + 14, m + 15, '반차처럼 하루보다 짧은 휴가는 하루만 선택하세요.'),
    ('full', t - 1, t, '오늘 이후 날짜만 신청할 수 있습니다.'),
    ('full', m + 12, m + 13, '선택한 기간은 모두 휴일입니다.'),
    ('full', m + 14, m + 27, '남은 연차가 부족합니다.'),
    ('full', m + 9, m + 8, '시작일과 종료일을 확인하세요.')
  ) v(kind, s, e, want) loop
    begin
      perform public.request_leave(c.kind, c.s, c.e);
      raise exception 'accepted: %', c;
    exception when others then
      assert sqlerrm = c.want, format('%s: got "%s"', c, sqlerrm);
    end;
  end loop;

  begin
    select year_end into x from public.leave_balances() where employee_id = u;
    perform public.request_leave('full', x, x + 1);
    raise exception 'accepted';
  exception when others then assert sqlerrm like '연차 사용 기한%', sqlerrm;
  end;

  -- 차감하지 않는 휴가는 잔여를 줄이지 않고, 부분 휴가는 합이 하루를 넘으면 거부한다.
  select remaining into c from public.leave_balances(m) where employee_id = u;
  perform public.request_leave('sick', m + 14, m + 27);
  assert (select remaining = c.remaining from public.leave_balances(m) where employee_id = u), '병가는 차감하지 않는다';
  perform public.request_leave('quarter', m + 8, m + 8);
  perform public.request_leave('am', m + 8, m + 8);
  assert (select remaining = c.remaining - 0.75 from public.leave_balances(m) where employee_id = u), '반반차';
  begin
    perform public.request_leave('pm', m + 8, m + 8);
    raise exception 'accepted';
  exception when others then assert sqlerrm = '이미 신청한 날짜와 겹칩니다.', sqlerrm;
  end;

  -- 2026년은 12월 31일에 끝나고 2027년부터 1월 1일에 새로 시작한다.
  update public.employees set hired_on = '2020-01-01' where id = u;
  select * into c from public.leave_balances('2027-03-01') where employee_id = u;
  assert c.year_end = '2027-12-31' and c.urge_from = '2027-07-01' and c.assign_by = '2027-10-31', c::text;
  update public.employees set hired_on = '2021-03-08' where id = u;
  assert (select year_start = '2026-03-08' and year_end = '2026-12-31' from public.leave_balances('2026-12-31') where employee_id = u), '2026년';
  assert (select year_start = '2027-01-01' and year_end = '2027-12-31' from public.leave_balances('2027-01-01') where employee_id = u), '2027년';
  assert (select year_end = '2026-03-07' from public.leave_balances('2026-01-10') where employee_id = u), '그 전은 입사일 기준';

  -- 대표는 연차가 생기지 않아 차감되는 휴가를 신청할 수 없고, 직급을 바꾸면 다시 생긴다.
  update public.employees set job_title = '대표' where id = u;
  assert (select bool_and(granted = 0) from unnest(array['2026-12-31', '2027-01-01', '2030-06-01']::date[]) d,
    public.leave_balances(d) where employee_id = u), '대표';
  begin
    perform public.request_leave('full', m + 35, m + 35);
    raise exception 'accepted';
  exception when others then assert sqlerrm = '남은 연차가 부족합니다.', sqlerrm;
  end;
  perform public.request_leave('sick', m + 35, m + 35);
  update public.employees set job_title = '팀장' where id = u;
  assert (select granted = 17 from public.leave_balances('2027-01-01') where employee_id = u), '직급 변경';

  -- 기한이 끝난 연차 정리: 이월은 올해로 옮기고, 수당은 하루 금액으로 계산하며, 두 번 정리할 수 없다.
  update public.employees set hired_on = '2025-02-15', is_admin = true, can_edit = true where id = u;
  delete from public.leave_requests where employee_id = u;
  assert (select remaining = 15 from public.expired_leaves() where employee_id = u), '지난 연차 15일';
  perform public.close_expired(u, 'carry');
  assert not exists (select 1 from public.expired_leaves() where employee_id = u), '정리됨';
  assert (select added = 15 and remaining = 30 from public.leave_balances() where employee_id = u), '이월';
  begin
    perform public.close_expired(u, 'expire');
    raise exception 'accepted';
  exception when others then assert sqlerrm like '이미 정리%', sqlerrm;
  end;
  delete from public.leave_adjustments where employee_id = u;
  begin
    perform public.close_expired(u, 'pay');
    raise exception 'accepted';
  exception when others then assert sqlerrm like '직원 화면에서%', sqlerrm;
  end;
  insert into public.employee_wages values (u, 3000000);
  perform public.close_expired(u, 'pay');
  assert (select amount = 114832 * 15 and days = 15 from public.leave_payouts where employee_id = u), '수당';
  assert (select paid = 0 and remaining = 15 from public.leave_balances() where employee_id = u), '올해 연차는 그대로';
  -- 입사 첫해에는 지난 연차가 없다.
  update public.employees set hired_on = (t - interval '3 months')::date where id = u;
  assert not exists (select 1 from public.expired_leaves() where employee_id = u), '첫해';
  delete from public.leave_payouts where employee_id = u;

  -- 1년 미만: 먼 날짜를 먼저 써도 이른 날짜를 신청할 수 있고, 누적이 넘치면 거부한다.
  delete from public.leave_requests where employee_id = u;
  update public.employees set hired_on = (m - interval '2 months')::date - 1 where id = u;
  x := m + 98;
  perform public.request_leave('full', x, x + 3); -- 발생 5, 사용 4
  perform public.request_leave('full', m, m);     -- 발생 2, 사용 1
  begin
    perform public.request_leave('full', m + 1, m + 1);
    raise exception 'accepted';
  exception when others then assert sqlerrm = '남은 연차가 부족합니다.', sqlerrm;
  end;
end $$;
rollback;
