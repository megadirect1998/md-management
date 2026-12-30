# 연차관리 구현 계획

**목표:** 직원이 연차를 신청하고 관리자가 승인하는 홈페이지
**구조:** 규칙과 권한은 Postgres 함수·RLS가 강제한다. 계정 생성만 Edge Function이 맡고, React 화면은 표시와 입력만 한다.
**기술:** React, TypeScript, Vite, Supabase
**설계:** `docs/superpowers/specs/2026-12-30-annual-leave-design.md`

## 놓치기 쉬운 것 (테스트로 고정)
- 1년 미만 직원이 앞날 연차를 먼저 신청한 뒤 더 이른 날짜를 신청: 두 시점 모두 발생분 안이면 허용
- 31일·2월 29일 입사: 해당 날짜가 없는 달은 다음 달 1일에 발생
- 동시에 두 번 신청: 하나만 접수
- 마지막 관리자가 자신의 권한을 해제: 거부
- 퇴사 처리된 직원의 남아 있는 로그인: 자료 조회와 신청 불가

## 작업
- [x] 1. 데이터베이스: `supabase/migrations/*_leave.sql`, 테스트 `supabase/tests/leave.sql`
  - `granted_days(hired, on)`, `leave_days(kind, start, end)`, `leave_balances(on)`, `request_leave(kind, start, end, reason)`, `set_leave_status(id, status, note)`, `password_changed()`
- [x] 2. 계정: `supabase/functions/admin-users` (`create`, `reset`), 테스트 `supabase/tests/api.test.js` (권한과 동시성 포함)
- [x] 3. 화면: `src/` (로그인, 비밀번호 변경, 내 연차, 승인함, 직원, 달력, 공휴일)
- [x] 4. 브라우저 확인, README
- [x] 5. Supabase 새 프로젝트에 데이터베이스와 계정 함수 적용
- [ ] 6. 공개 회원가입 끄기, 첫 관리자 등록, 홈페이지 배포
