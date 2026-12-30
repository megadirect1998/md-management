import type { Session } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { Employees, Inbox } from './Admin'
import { Payouts, Settings, Status } from './Manage'
import { Dashboard } from './Dashboard'
import { Icon, Scene } from './decor'
import logo from './logo.png'
import { db, fullNo, get, loginEmail, useData, type Employee } from './lib'
import { MyLeave } from './MyLeave'
import { Dialog, EmployeeNo, Form, Problem } from './ui'

const PAGES = {
  dashboard: '대시보드', my: '내 연차', status: '연차 현황', inbox: '승인함',
  employees: '직원', payouts: '연차수당', settings: '설정',
}
type Page = keyof typeof PAGES
const pageFromUrl = () => location.hash.slice(1) as Page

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
        const { error } = await db.auth.signInWithPassword({ email: loginEmail(fullNo(employee_no)), password })
        if (error) {
          throw new Error(error.code === 'invalid_credentials'
            ? '사번이나 비밀번호가 맞지 않습니다.' : '로그인하지 못했습니다. 잠시 후 다시 시도하세요.')
        }
      }}>
        <EmployeeNo autoComplete="username" required />
        <label>비밀번호<input name="password" type="password" autoComplete="current-password" required /></label>
      </Form>
      <p className="hint">비밀번호를 잊었다면 관리자에게 재발급을 요청하세요.</p>
    </main>
  )
}

function PasswordForm({ done, onCancel }: { done: () => void; onCancel?: () => void }) {
  return (
    <Form label="비밀번호 저장" onCancel={onCancel} submit={async ({ password, again }) => {
      if (password !== again) throw new Error('두 비밀번호가 다릅니다.')
      const { error } = await db.auth.updateUser({ password })
      if (error) {
        throw new Error(error.code === 'same_password' ? '지금과 다른 비밀번호를 입력하세요.'
          : error.code === 'weak_password' ? '더 길거나 복잡한 비밀번호를 입력하세요.'
            : '저장하지 못했습니다. 잠시 후 다시 시도하세요.')
      }
      await get(db.rpc('password_changed'))
      done()
    }}>
      <label>새 비밀번호(8자 이상)<input name="password" type="password" minLength={8} autoComplete="new-password" required /></label>
      <label>한 번 더 입력<input name="again" type="password" minLength={8} autoComplete="new-password" required /></label>
    </Form>
  )
}

function Home({ id }: { id: string }) {
  const [page, setPage] = useState(pageFromUrl)
  const [changing, setChanging] = useState(false)
  const me = useData(() => get<Employee | null>(db.from('employees').select('*').eq('id', id).maybeSingle()))
  useEffect(() => {
    const change = () => setPage(pageFromUrl())
    addEventListener('hashchange', change)
    return () => removeEventListener('hashchange', change)
  }, [])

  // 휴대폰에서는 메뉴가 옆으로 길어 지금 메뉴가 보이도록 옮긴다.
  useEffect(() => { document.querySelector('nav [aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' }) }, [page, me.data])

  const signOut = <button className="menu" onClick={() => db.auth.signOut({ scope: 'local' })}><Icon name="logout" />로그아웃</button>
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
  if (me.data.must_change_password) {
    return (
      <main className="entry">
        <Logo />
        <h1>새 비밀번호 설정</h1>
        <p>임시 비밀번호로 로그인했습니다. 앞으로 사용할 비밀번호를 정하세요.</p>
        <PasswordForm done={me.reload} />
      </main>
    )
  }

  const edit = me.data.can_edit
  const pages = (Object.keys(PAGES) as Page[]).filter((p) => p === 'my' || me.data!.is_admin)
  const current = pages.includes(page) ? page : pages[0]
  return (
    <div className="layout">
      <header>
        <div className="brand"><Logo /><span>{me.data.name} {me.data.job_title}</span></div>
        <nav aria-label="메뉴">
          {pages.map((p) => <a key={p} href={`#${p}`} aria-current={p === current ? 'page' : undefined}><Icon name={p} />{PAGES[p]}</a>)}
        </nav>
        <div className="who">
          <button className="menu" onClick={() => setChanging(true)}><Icon name="password" />비밀번호 변경</button>
          {signOut}
        </div>
      </header>
      <main className={current === 'my' ? 'summer' : undefined}>
        <div className="banner">{current !== 'my' && <Scene />}<p>{PAGES[current]}</p></div>
        <div className={['dashboard', 'my', 'payouts', 'settings'].includes(current) ? 'content' : 'content card'}>
          {current === 'dashboard' && <Dashboard edit={edit} />}
          {current === 'my' && <MyLeave id={id} name={me.data.name} />}
          {current === 'inbox' && <Inbox edit={edit} />}
          {current === 'employees' && <Employees me={id} edit={edit} />}
          {current === 'status' && <Status edit={edit} />}
          {current === 'payouts' && <Payouts edit={edit} />}
          {current === 'settings' && <Settings edit={edit} />}
        </div>
      </main>
      {changing && (
        <Dialog title="비밀번호 변경" onClose={() => setChanging(false)}>
          <PasswordForm onCancel={() => setChanging(false)} done={() => { setChanging(false); alert('비밀번호를 바꿨습니다.') }} />
        </Dialog>
      )}
    </div>
  )
}
