import type { Session } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { Calendar, Employees, Holidays, Inbox } from './Admin'
import logo from './logo.png'
import { db, get, loginEmail, useData, type Employee } from './lib'
import { MyLeave } from './MyLeave'
import { Form, Problem } from './ui'

const PAGES = { my: '내 연차', inbox: '승인함', employees: '직원', calendar: '달력', holidays: '공휴일' }
type Page = keyof typeof PAGES
const pageFromUrl = () => (location.hash.slice(1) in PAGES ? location.hash.slice(1) : 'my') as Page

export function App() {
  const [session, setSession] = useState<Session | null>()
  useEffect(() => {
    const { data } = db.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])
  if (session === undefined) return null
  return session ? <Home key={session.user.id} id={session.user.id} /> : <Login />
}

const Logo = () => <img className="logo" src={logo} alt="MEGA 다이렉트" width={824} height={165} />

function Login() {
  return (
    <main className="entry">
      <Logo />
      <h1>인사관리</h1>
      <Form label="로그인" submit={async ({ employee_no, password }) => {
        const { error } = await db.auth.signInWithPassword({ email: loginEmail(employee_no), password })
        if (error) {
          throw new Error(error.code === 'invalid_credentials'
            ? '사번이나 비밀번호가 맞지 않습니다.' : '로그인하지 못했습니다. 잠시 후 다시 시도하세요.')
        }
      }}>
        <label>사번<input name="employee_no" autoComplete="username" autoCapitalize="none" required /></label>
        <label>비밀번호<input name="password" type="password" autoComplete="current-password" required /></label>
      </Form>
      <p className="hint">비밀번호를 잊었다면 관리자에게 재발급을 요청하세요.</p>
    </main>
  )
}

function NewPassword({ done }: { done: () => void }) {
  return (
    <main className="entry">
      <h1>새 비밀번호 설정</h1>
      <p>임시 비밀번호로 로그인했습니다. 앞으로 사용할 비밀번호를 정하세요.</p>
      <Form label="비밀번호 저장" submit={async ({ password, again }) => {
        if (password !== again) throw new Error('두 비밀번호가 다릅니다.')
        const { error } = await db.auth.updateUser({ password })
        if (error) {
          throw new Error(error.code === 'same_password' ? '임시 비밀번호와 다른 비밀번호를 입력하세요.'
            : error.code === 'weak_password' ? '더 길거나 복잡한 비밀번호를 입력하세요.'
              : '저장하지 못했습니다. 잠시 후 다시 시도하세요.')
        }
        await get(db.rpc('password_changed'))
        done()
      }}>
        <label>새 비밀번호(8자 이상)<input name="password" type="password" minLength={8} autoComplete="new-password" required /></label>
        <label>한 번 더 입력<input name="again" type="password" minLength={8} autoComplete="new-password" required /></label>
      </Form>
    </main>
  )
}

function Home({ id }: { id: string }) {
  const [page, setPage] = useState(pageFromUrl)
  const me = useData(() => get<Employee | null>(db.from('employees').select('*').eq('id', id).maybeSingle()))
  useEffect(() => {
    const change = () => setPage(pageFromUrl())
    addEventListener('hashchange', change)
    return () => removeEventListener('hashchange', change)
  }, [])

  const signOut = <button className="quiet" onClick={() => db.auth.signOut({ scope: 'local' })}>로그아웃</button>
  if (me.error) return <main className="entry"><Problem text={me.error} /><button onClick={me.reload}>다시 시도</button>{signOut}</main>
  if (me.data === undefined) return null
  if (!me.data?.active) {
    return (
      <main className="entry">
        <h1>사용할 수 없는 계정</h1>
        <p>직원으로 등록되지 않았거나 퇴사 처리된 계정입니다. 관리자에게 문의하세요.</p>
        {signOut}
      </main>
    )
  }
  if (me.data.must_change_password) return <NewPassword done={me.reload} />

  const pages = (Object.keys(PAGES) as Page[]).filter((p) => p === 'my' || me.data!.is_admin)
  const current = pages.includes(page) ? page : 'my'
  return (
    <div className="layout">
      <header>
        <Logo />
        <nav aria-label="메뉴">
          {pages.map((p) => <a key={p} href={`#${p}`} aria-current={p === current ? 'page' : undefined}>{PAGES[p]}</a>)}
        </nav>
        <span className="who">{me.data.name} {signOut}</span>
      </header>
      <main>
        {current === 'my' && <MyLeave id={id} />}
        {current === 'inbox' && <Inbox />}
        {current === 'employees' && <Employees me={id} />}
        {current === 'calendar' && <Calendar />}
        {current === 'holidays' && <Holidays />}
      </main>
    </div>
  )
}
