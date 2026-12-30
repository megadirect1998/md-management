-- npm test 로 실행한다. 모든 변경은 마지막에 되돌린다.
begin;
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
    ('2026-01-15', '2026-12-15', 11), ('2026-01-15', '2027-01-14', 11), ('2026-01-15', '2027-01-15', 15),
    ('2020-03-02', '2022-03-02', 15), ('2020-03-02', '2023-03-01', 15), ('2020-03-02', '2023-03-02', 16),
    ('2020-03-02', '2025-03-02', 17), ('2000-03-02', '2021-03-02', 25), ('2000-03-02', '2030-03-02', 25),
    ('2026-01-31', '2026-02-28', 0), ('2026-01-31', '2026-03-01', 1), ('2026-01-31', '2026-03-31', 2),
    ('2024-02-29', '2025-02-28', 11), ('2024-02-29', '2025-03-01', 15), ('2024-02-29', '2028-02-28', 16),
    ('2027-05-01', '2027-04-01', 0)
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
    values (u, '테스트', 'sqltest@example.com', (t - interval '2 years 1 month')::date);
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true);
  m := t + 8 - extract(isodow from t)::int; -- 다음 월요일

  perform public.request_leave('full', m, m + 6);
  assert (select approved + pending = 5 and remaining = 10 from public.leave_balances(m) where employee_id = u), '잔여';
  perform public.request_leave('am', m + 7, m + 7);
  perform public.request_leave('pm', m + 7, m + 7);

  for c in select * from (values
    ('full', m + 4, m + 8, '이미 신청한 날짜와 겹칩니다.'),
    ('am', m + 7, m + 7, '이미 신청한 날짜와 겹칩니다.'),
    ('am', m + 14, m + 15, '반차는 하루만 선택하세요.'),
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
