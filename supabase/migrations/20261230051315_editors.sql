-- 관리자는 읽기만, 최고관리자(can_edit)는 등록과 수정까지 한다.
alter table public.employees add column can_edit boolean not null default false;
update public.employees set can_edit = is_admin;
alter table public.employees add check (is_admin or not can_edit);
grant update (can_edit) on public.employees to authenticated;

create function public.can_edit() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.employees where id = auth.uid() and active and can_edit) $$;
revoke execute on function public.can_edit() from public, anon;
grant execute on function public.can_edit() to authenticated;

create or replace function public.keep_own_admin() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.id = auth.uid() and old.can_edit and not (new.can_edit and new.active) then
    raise exception '자신의 최고관리자 권한이나 재직 상태는 해제할 수 없습니다.';
  end if;
  return new;
end $$;

create or replace function public.set_leave_status(p_id uuid, p_status text, p_note text default '')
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
    or (public.can_edit() and r.status = 'pending' and p_status in ('approved', 'rejected'))
    or (public.can_edit() and r.status = 'approved' and p_status = 'cancelled')) then
    raise exception '이미 처리됐거나 권한이 없는 신청입니다. 새로고침해 확인하세요.';
  end if;
  if p_status = 'rejected' and v_note = '' then raise exception '반려 사유를 입력하세요.'; end if;
  update public.leave_requests
  set status = p_status, decision_note = v_note, decided_by = auth.uid(), decided_at = now()
  where id = p_id;
end $$;

create or replace function public.close_expired(p_employee uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  x record;
  v_monthly numeric;
begin
  if not public.can_edit() then raise exception '최고관리자만 할 수 있습니다.'; end if;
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

alter policy "관리자 수정" on public.employees using ((select public.can_edit())) with check ((select public.can_edit()));
alter policy "관리자 입력" on public.leave_adjustments with check ((select public.can_edit()) and created_by = (select auth.uid()));
alter policy "관리자 추가" on public.holidays with check ((select public.can_edit()));
alter policy "관리자 삭제" on public.holidays using ((select public.can_edit()));
alter policy "관리자 추가" on public.leave_kinds with check ((select public.can_edit()));
alter policy "관리자 수정" on public.leave_kinds using ((select public.can_edit())) with check ((select public.can_edit()));
alter policy "관리자 입력" on public.leave_payouts with check ((select public.can_edit()) and created_by = (select auth.uid()));
alter policy "관리자 삭제" on public.leave_payouts using ((select public.can_edit()));
alter policy "관리자 전용" on public.choices using ((select public.can_edit())) with check ((select public.can_edit()));
alter policy "관리자 전용" on public.employee_wages using ((select public.can_edit())) with check ((select public.can_edit()));
alter policy "관리자 전용" on public.leave_notices using ((select public.can_edit()))
  with check ((select public.can_edit()) and created_by = (select auth.uid()));
create policy "관리자 조회" on public.choices for select to authenticated using ((select public.is_admin()));
create policy "관리자 조회" on public.employee_wages for select to authenticated using ((select public.is_admin()));
create policy "관리자 조회" on public.leave_notices for select to authenticated using ((select public.is_admin()));
