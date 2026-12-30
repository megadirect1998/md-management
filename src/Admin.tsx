import { useState } from 'react'
import {
  byEmployeeNo, db, get, KIND, LEAVE_COLUMNS, longDate, period, today, useData,
  type Balance, type Employee, type Holiday, type Leave,
} from './lib'
import { Badge, Dialog, Form, Problem } from './ui'

export function Inbox() {
  const [target, setTarget] = useState<{ leave: Leave; status: 'rejected' | 'cancelled' }>()
  const [error, setError] = useState('')
  const { data, error: loadError, reload } = useData(async () => {
    const requests = () => db.from('leave_requests').select(LEAVE_COLUMNS)
    const [pending, decided] = await Promise.all([
      get<Leave[]>(requests().eq('status', 'pending').order('start_date')),
      // shortcut: 최근 100건만 보여준다. 더 오래된 기록을 찾아야 하면 검색과 페이지를 추가한다.
      get<Leave[]>(requests().in('status', ['approved', 'rejected']).order('start_date', { ascending: false }).limit(100)),
    ])
    return { pending, decided }
  })
  if (loadError) return <Problem text={loadError} />
  if (!data) return null

  const row = (l: Leave, buttons: React.ReactNode) => (
    <li key={l.id}>
      <Badge status={l.status} />
      <div>
        <b>{l.employee.name} {l.employee.job_title}</b> {l.employee.department}
        <p>{period(l)} {KIND[l.kind]} {l.days}일</p>
        {l.reason && <p>사유: {l.reason}</p>}
        {l.decision_note && <p>처리 사유: {l.decision_note}</p>}
      </div>
      {buttons}
    </li>
  )
  return (
    <>
      <h1>승인 대기 {data.pending.length}건</h1>
      <Problem text={error} />
      {data.pending.length === 0 && <p className="empty">처리할 신청이 없습니다.</p>}
      <ul className="rows">
        {data.pending.map((l) => row(l, (
          <div className="actions">
            <button className="primary" onClick={async () => {
              setError('')
              await get(db.rpc('set_leave_status', { p_id: l.id, p_status: 'approved' })).catch((e) => setError(e.message))
              reload()
            }}>승인</button>
            <button onClick={() => setTarget({ leave: l, status: 'rejected' })}>반려</button>
          </div>
        )))}
      </ul>
      <h2>처리한 신청</h2>
      {data.decided.length === 0 && <p className="empty">아직 처리한 신청이 없습니다.</p>}
      <ul className="rows">
        {data.decided.map((l) => row(l, l.status === 'approved' &&
          <button onClick={() => setTarget({ leave: l, status: 'cancelled' })}>승인 취소</button>))}
      </ul>
      {target && (
        <Dialog title={target.status === 'rejected' ? '신청 반려' : '승인 취소'} onClose={() => setTarget(undefined)}>
          <p>{target.leave.employee.name}, {period(target.leave)}</p>
          <Form danger label={target.status === 'rejected' ? '반려하기' : '승인 취소하기'} onCancel={() => setTarget(undefined)}
            submit={async ({ note }) => {
              await get(db.rpc('set_leave_status', { p_id: target.leave.id, p_status: target.status, p_note: note }))
              setTarget(undefined)
              reload()
            }}>
            <label>사유{target.status === 'cancelled' && '(선택)'}
              <input name="note" maxLength={500} required={target.status === 'rejected'} />
            </label>
          </Form>
        </Dialog>
      )}
    </>
  )
}

export function Employees({ me }: { me: string }) {
  const [editing, setEditing] = useState<Employee | 'new'>()
  const [adjusting, setAdjusting] = useState<Employee>()
  const [issued, setIssued] = useState<{ who: string; password: string }>()
  const [error, setError] = useState('')
  const { data, error: loadError, reload } = useData(async () => {
    const [employees, balances] = await Promise.all([
      get<Employee[]>(db.from('employees').select('*')),
      get<Balance[]>(db.rpc('leave_balances')),
    ])
    return employees.sort((a, b) => Number(b.active) - Number(a.active) || byEmployeeNo(a, b)).map((e) => ({ e, b: balances.find((b) => b.employee_id === e.id)! }))
  })
  if (loadError) return <Problem text={loadError} />
  if (!data) return null

  const account = (body: object) => get<{ password: string }>(db.functions.invoke('admin-users', { body }))
  return (
    <>
      <div className="title">
        <h1>직원 {data.filter(({ e }) => e.active).length}명</h1>
        <button className="primary" onClick={() => setEditing('new')}>직원 등록</button>
      </div>
      <Problem text={error} />
      <div className="scroll" tabIndex={0} role="region" aria-label="직원별 연차 현황">
        <table>
          <thead>
            <tr><th>사번</th><th>이름</th><th>부서</th><th>직급</th><th>입사일</th><th className="n">발생</th><th className="n">조정</th>
              <th className="n">사용</th><th className="n">대기</th><th className="n">잔여</th><th>사용 기한</th><th><span className="sr">관리</span></th></tr>
          </thead>
          <tbody>
            {data.map(({ e, b }) => (
              <tr key={e.id} className={e.active ? '' : 'left'}>
                <td data-label="사번">{e.employee_no ?? '미지정'}</td>
                <th scope="row">{e.name}{!e.active && ' (퇴사)'}{e.active && e.is_admin && ' (관리자)'}</th>
                <td data-label="부서">{e.department}</td><td data-label="직급">{e.job_title}</td><td data-label="입사일">{e.hired_on}</td>
                <td className="n" data-label="발생">{b.granted}</td><td className="n" data-label="조정">{b.adjusted}</td><td className="n" data-label="사용">{b.approved}</td>
                <td className="n" data-label="대기">{b.pending}</td><td className="n" data-label="잔여"><b>{b.remaining}</b></td><td data-label="사용 기한">{b.year_end}</td>
                <td className="actions">
                  <button onClick={() => setEditing(e)}>수정</button>
                  <button onClick={() => setAdjusting(e)}>일수 조정</button>
                  <button onClick={async () => {
                    if (!confirm(`${e.name}의 비밀번호를 재발급할까요? 지금 비밀번호는 쓸 수 없게 됩니다.`)) return
                    setError('')
                    try {
                      setIssued({ who: e.name, ...(await account({ action: 'reset', id: e.id })) })
                    } catch (err) {
                      setError((err as Error).message)
                    }
                  }}>비밀번호 재발급</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <Dialog title={editing === 'new' ? '직원 등록' : '직원 정보 수정'} onClose={() => setEditing(undefined)}>
          <EmployeeForm employee={editing === 'new' ? undefined : editing} self={editing !== 'new' && editing.id === me}
            close={() => setEditing(undefined)} save={async (values, employee_no) => {
              if (editing === 'new') {
                setIssued({ who: `${values.name}(사번 ${employee_no})`, ...(await account({ action: 'create', employee_no, ...values })) })
              } else {
                if (employee_no !== (editing.employee_no ?? '')) await account({ action: 'set_no', id: editing.id, employee_no })
                await get(db.from('employees').update(values).eq('id', editing.id))
              }
              setEditing(undefined)
              reload()
            }} />
        </Dialog>
      )}
      {adjusting && <Adjust employee={adjusting} close={() => setAdjusting(undefined)} done={reload} />}
      {issued && (
        <Dialog title="임시 비밀번호" onClose={() => setIssued(undefined)}>
          <p>{issued.who} 직원의 임시 비밀번호입니다. 닫으면 다시 볼 수 없으니 지금 직원에게 전달하세요.</p>
          <p className="password">{issued.password}</p>
          <div className="actions"><button className="primary" onClick={() => setIssued(undefined)}>닫기</button></div>
        </Dialog>
      )}
    </>
  )
}

const DEPARTMENTS = ['홍보팀', '경영지원팀', '영업지원팀']

function EmployeeForm({ employee: e, self, close, save }: {
  employee?: Employee; self: boolean; close: () => void
  save: (values: Partial<Employee>, employee_no: string) => Promise<void>
}) {
  return (
    <Form label={e ? '저장' : '등록'} onCancel={close} submit={({ name, department, job_title, hired_on, employee_no, is_admin, left }) =>
      save({ name: name.trim(), department, job_title: job_title.trim(), hired_on,
        ...(!self && { is_admin: !!is_admin }), ...(e && !self && { active: !left }) }, employee_no.trim())}>
      <label>사번<input name="employee_no" defaultValue={e?.employee_no ?? ''} pattern="[A-Za-z0-9\-]{1,20}" title="영문, 숫자, 하이픈(-)으로 20자까지"
        required={!e || !!e.employee_no} /></label>
      <label>이름<input name="name" defaultValue={e?.name} pattern=".*\S.*" required /></label>
      <fieldset className="chips">
        <legend>부서</legend>
        {DEPARTMENTS.map((d) => (
          <label key={d}><input type="radio" name="department" value={d} defaultChecked={d === e?.department} />{d}</label>
        ))}
      </fieldset>
      <label>직급<input name="job_title" defaultValue={e?.job_title} /></label>
      <label>입사일<input name="hired_on" type="date" defaultValue={e?.hired_on} required /></label>
      {!self && <label className="check"><input name="is_admin" type="checkbox" defaultChecked={e?.is_admin} />관리자 권한</label>}
      {e && !self && <label className="check"><input name="left" type="checkbox" defaultChecked={!e.active} />퇴사(로그인 차단)</label>}
    </Form>
  )
}

const REASONS = {
  더하기: ['이월', '포상', '장기근속', '보상휴가', '경력 인정', '기타'],
  빼기: ['도입 전 사용', '회사 공동휴무', '수당 지급', '미개근', '초과 사용', '기타'],
}

function Adjust({ employee, close, done }: { employee: Employee; close: () => void; done: () => void }) {
  const { data, error, reload } = useData(() => get<{ id: string; applies_on: string; days: number; reason: string }[]>(
    db.from('leave_adjustments').select('id, applies_on, days, reason').eq('employee_id', employee.id).order('applies_on', { ascending: false })))
  return (
    <Dialog title={`${employee.name} 일수 조정`} onClose={close}>
      <p>사유를 고르면 더하기와 빼기가 정해집니다. 적용일이 속한 근속연도에 반영됩니다.</p>
      <Problem text={error} />
      <ul className="plain">
        {data?.map((a) => <li key={a.id}>{a.applies_on} <b>{a.days > 0 && '+'}{a.days}일</b> {a.reason}</li>)}
      </ul>
      <Form key={data?.length} label="조정 추가" onCancel={close} submit={async ({ applies_on, days, choice, memo }) => {
        const [sign, label] = choice.split(':')
        const note = memo.trim()
        if (label === '기타' && !note) throw new Error('기타를 고르면 메모에 사유를 적어주세요.')
        const reason = label === '기타' ? note : note ? `${label} (${note})` : label
        await get(db.from('leave_adjustments').insert({ employee_id: employee.id, applies_on, days: sign === '빼기' ? -Number(days) : Number(days), reason }))
        reload()
        done()
      }}>
        {Object.entries(REASONS).map(([sign, labels]) => (
          <fieldset key={sign} className="chips">
            <legend>{sign}</legend>
            {labels.map((label) => (
              <label key={label}><input type="radio" name="choice" value={`${sign}:${label}`} required />{label}</label>
            ))}
          </fieldset>
        ))}
        <div className="pair">
          <label>적용일<input name="applies_on" type="date" defaultValue={today()} required /></label>
          <label>일수<input name="days" type="number" step="0.5" min="0.5" max="100" required placeholder="예: 3.5" /></label>
        </div>
        <label>메모(선택)<input name="memo" /></label>
      </Form>
    </Dialog>
  )
}

export function Calendar() {
  const [month, setMonth] = useState(today().slice(0, 7))
  const [y, m] = month.split('-').map(Number)
  const iso = (d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10)
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const offset = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
  const { data, error } = useData(async () => {
    const [leaves, holidays] = await Promise.all([
      get<Leave[]>(db.from('leave_requests').select(LEAVE_COLUMNS).in('status', ['approved', 'pending'])
        .lte('start_date', iso(count)).gte('end_date', iso(1)).order('created_at')),
      get<Holiday[]>(db.from('holidays').select('*').gte('day', iso(1)).lte('day', iso(count))),
    ])
    return { leaves, holidays }
  }, month)
  const move = (n: number) => setMonth(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7))

  return (
    <>
      <div className="title">
        <h1>{y}년 {m}월</h1>
        <div className="actions">
          <button onClick={() => move(-1)}>이전 달</button>
          <button onClick={() => setMonth(today().slice(0, 7))}>이번 달</button>
          <button onClick={() => move(1)}>다음 달</button>
        </div>
      </div>
      <Problem text={error} />
      <div className="week" aria-hidden="true">{[...'일월화수목금토'].map((d) => <span key={d}>{d}</span>)}</div>
      <ol className="month">
        {Array.from({ length: count }, (_, i) => {
          const day = iso(i + 1)
          const weekday = (offset + i) % 7
          const holiday = data?.holidays.find((h) => h.day === day)
          const off = holiday || weekday === 0 || weekday === 6
          return (
            <li key={day} style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
              className={`${holiday ? 'holiday' : ''} ${holiday || weekday === 0 ? 'red' : weekday === 6 ? 'blue' : ''} ${day === today() ? 'today' : ''}`}>
              <time dateTime={day}>{i + 1}</time>
              {holiday && <small>{holiday.name}</small>}
              {!off && data?.leaves.filter((l) => l.start_date <= day && day <= l.end_date).map((l) => (
                <span key={l.id} className={`off ${l.status}`}>
                  {l.employee.name}{l.kind !== 'full' && ` ${KIND[l.kind].slice(0, 2)}`}
                  {l.status === 'pending' && <span className="sr"> 승인 대기</span>}
                </span>
              ))}
            </li>
          )
        })}
      </ol>
      <p className="hint">남색은 승인, 노란색은 승인 대기, 빨간색은 공휴일입니다.</p>
    </>
  )
}

export function Holidays() {
  const [error, setError] = useState('')
  const { data, error: loadError, reload } = useData(() => get<Holiday[]>(db.from('holidays').select('*').order('day', { ascending: false })))
  if (loadError) return <Problem text={loadError} />
  if (!data) return null
  return (
    <>
      <h1>공휴일</h1>
      <p>등록한 날은 연차에서 차감하지 않습니다. 이미 접수된 신청의 일수는 바뀌지 않습니다.</p>
      <Form key={data.length} label="공휴일 추가" submit={async ({ day, name }) => {
        await get(db.from('holidays').insert({ day, name: name.trim() }))
        reload()
      }}>
        <div className="pair">
          <label>날짜<input name="day" type="date" required /></label>
          <label>이름<input name="name" pattern=".*\S.*" required /></label>
        </div>
      </Form>
      <Problem text={error} />
      <ul className="rows">
        {data.map((h) => (
          <li key={h.day}>
            <div><b>{longDate(h.day)}</b> {h.name}</div>
            <button aria-label={`${h.name} 삭제`} onClick={async () => {
              if (!confirm(`${longDate(h.day)} ${h.name}을(를) 삭제할까요?`)) return
              setError('')
              await get(db.from('holidays').delete().eq('day', h.day)).catch((e) => setError(e.message))
              reload()
            }}>삭제</button>
          </li>
        ))}
      </ul>
    </>
  )
}
