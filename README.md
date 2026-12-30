# 인사관리

직원이 연차를 신청하고 관리자가 승인하는 홈페이지. 규칙은 [설계 문서](docs/superpowers/specs/2026-12-30-annual-leave-design.md)에 있다.

## 처음 설치 (Supabase 프로젝트 `md-management`, 서울)
1. 완료: 데이터베이스 구조(`supabase/migrations`)를 적용했다.
2. 완료: Edge Function `admin-users`를 배포했다.
3. Authentication 설정에서 새 사용자 가입 허용을 끄고, 비밀번호 최소 길이를 8로 바꾼다.
4. Authentication > Users에서 첫 관리자의 이메일과 비밀번호로 사용자를 만든다.
5. SQL Editor에서 이름, 부서, 입사일, 이메일을 바꿔 실행한다.
   ```sql
   insert into employees (id, name, email, department, hired_on, is_admin, can_edit, must_change_password)
   select id, '이름', email, '부서', '2020-01-01', true, true, false
   from auth.users where email = '이메일';
   ```
   로그인은 사번으로만 하므로 계정 이메일은 `m440001@employee.invalid`처럼 만들고 `employee_no`에 `M440001`을 넣는다.
6. Vercel Pro 팀에 이 저장소를 연결한다. 프레임워크 Vite, 빌드 명령 `npm run build`, 출력 폴더 `dist`, 환경 변수 없음. 이후 푸시하면 자동으로 배포된다.

이후 직원은 홈페이지의 직원 화면에서 등록한다. 공휴일은 2027년까지 들어 있으므로 매년 설정 화면에서 추가한다.

## 개발
Docker와 `psql`이 필요하다. `npx supabase start`로 로컬 서버를 띄우고, 출력된 주소와 키를 `.env.development.local`에 넣는다.

```
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_PUBLISHABLE_KEY=...
```

- `npm run dev`: 개발 서버
- `npm test`: 연차 규칙, 권한, 동시 신청 테스트(로컬 Supabase에서만 실행)
