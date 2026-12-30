-- 로그인 계정과 함께 바뀌어야 하므로 화면에서 직접 수정할 권한은 주지 않는다(admin-users 함수가 처리).
alter table public.employees
  add column employee_no text check (employee_no ~ '^[A-Za-z0-9-]{1,20}$'),
  alter column email drop not null;
create unique index on public.employees (lower(employee_no));
