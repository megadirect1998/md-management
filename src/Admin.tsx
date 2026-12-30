import { useState } from 'react'
import {
  byEmployeeNo, db, fullNo, get, LEAVE_COLUMNS, period, today, useData, won,
  type Employee, type Holiday, type Leave,
} from './lib'
import { amountOf, Badge, Dialog, EmployeeNo, Form, Money, Problem } from './ui'

export function Inbox({ edit }: { edit: boolean }) {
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
        <p>{period(l)} {l.type.name} {l.days}일</p>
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
        {data.pending.map((l) => row(l, edit && (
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
        {data.decided.map((l) => row(l, edit && l.status === 'approved' &&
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

export function Employees({ me, edit }: { me: string; edit: boolean }) {
  const [editing, setEditing] = useState<Employee | 'new'>()
  const [adjusting, setAdjusting] = useState<Employee>()
  const [issued, setIssued] = useState<{ who: string; password: string }>()
  const [error, setError] = useState('')
  const { data, error: loadError, reload } = useData(async () => {
    const [employees, wages, choices] = await Promise.all([
      get<Employee[]>(db.from('employees').select('*')),
      get<{ employee_id: string; monthly: number }[]>(db.from('employee_wages').select('employee_id, monthly')),
      get<Choice[]>(db.from('choices').select('kind, name').order('created_at')),
    ])
    return {
      employees: employees.sort((a, b) => Number(b.active) - Number(a.active) || byEmployeeNo(a, b)),
      wages: new Map(wages.map((w) => [w.employee_id, w.monthly])), choices,
    }
  })
  if (loadError) return <Problem text={loadError} />
  if (!data) return null

  const account = (body: object) => get<{ password: string }>(db.functions.invoke('admin-users', { body }))
  return (
    <>
      <div className="title">
        <h1>직원 {data.employees.filter((e) => e.active).length}명</h1>
        {edit && <button className="primary" onClick={() => setEditing('new')}>직원 등록</button>}
      </div>
      <Problem text={error} />
      <div className="scroll" tabIndex={0} role="region" aria-label="직원 목록">
        <table>
          <thead>
            <tr><th>사번</th><th>이름</th><th>부서</th><th>직급</th><th>입사일</th><th className="n">월 통상임금</th><th><span className="sr">관리</span></th></tr>
          </thead>
          <tbody>
            {data.employees.map((e) => (
              <tr key={e.id} className={e.active ? '' : 'left'}>
                <td data-label="사번">{e.employee_no ?? '미지정'}</td>
                <th scope="row">{e.name}{!e.active && ' (퇴사)'}{e.active && e.is_admin && ` (${e.can_edit ? '최고관리자' : '관리자'})`}</th>
                <td data-label="부서">{e.department}</td><td data-label="직급">{e.job_title}</td><td data-label="입사일">{e.hired_on}</td>
                <td className="n wide" data-label="월 통상임금">{data.wages.has(e.id) ? won(data.wages.get(e.id)!) : '미입력'}</td>
                <td className="actions">
                  {edit && <button onClick={() => setEditing(e)}>수정</button>}
                  <button onClick={() => setAdjusting(e)}>{edit ? '일수 조정' : '조정 내역'}</button>
                  {edit && <button onClick={async () => {
                    if (!confirm(`${e.name}의 비밀번호를 재발급할까요? 지금 비밀번호는 쓸 수 없게 됩니다.`)) return
                    setError('')
                    try {
                      setIssued({ who: e.name, ...(await account({ action: 'reset', id: e.id })) })
                    } catch (err) {
                      setError((err as Error).message)
                    }
                  }}>비밀번호 재발급</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <Dialog title={editing === 'new' ? '직원 등록' : '직원 정보 수정'} onClose={() => setEditing(undefined)}>
          <EmployeeForm employee={editing === 'new' ? undefined : editing} self={editing !== 'new' && editing.id === me}
            choices={data.choices} wage={editing === 'new' ? undefined : data.wages.get(editing.id)}
            close={() => setEditing(undefined)} save={async (values, employee_no, wage) => {
              const saveWage = (id: string) => get(wage ? db.from('employee_wages').upsert({ employee_id: id, monthly: wage })
                : db.from('employee_wages').delete().eq('employee_id', id))
              setError('')
              if (editing === 'new') {
                setIssued({ who: `${values.name}(사번 ${employee_no})`, ...(await account({ action: 'create', employee_no, ...values })) })
                // 임시 비밀번호는 다시 볼 수 없으므로 급여 저장이 실패해도 등록은 끝난 것으로 처리한다.
                if (wage) {
                  await get<{ id: string }>(db.from('employees').select('id').eq('employee_no', employee_no).single())
                    .then(({ id }) => saveWage(id)).catch(() => setError('직원은 등록했지만 월 통상임금은 저장하지 못했습니다. 수정에서 다시 입력하세요.'))
                }
              } else {
                if (employee_no !== (editing.employee_no ?? '')) await account({ action: 'set_no', id: editing.id, employee_no })
                await get(db.from('employees').update(values).eq('id', editing.id))
                await saveWage(editing.id)
              }
              setEditing(undefined)
              reload()
            }} />
        </Dialog>
      )}
      {adjusting && <Adjust edit={edit} employee={adjusting} close={() => setAdjusting(undefined)} done={reload} />}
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

export type Choice = { kind: 'department' | 'job_title'; name: string }

const ROLES = { staff: '일반 직원', admin: '관리자(보기만)', editor: '최고관리자' }

function EmployeeForm({ employee: e, self, choices, wage, close, save }: {
  employee?: Employee; self: boolean; choices: Choice[]; wage?: number; close: () => void
  save: (values: Partial<Employee>, employee_no: string, wage: number) => Promise<void>
}) {
  // 목록에서 지운 부서나 직급이라도 이 직원이 쓰고 있으면 보여준다.
  const chips = (kind: Choice['kind'], label: string) => (
    <fieldset className="chips">
      <legend>{label}</legend>
      {[...new Set([...choices.filter((c) => c.kind === kind).map((c) => c.name), ...(e?.[kind] ? [e[kind]] : [])])].map((name) => (
        <label key={name}><input type="radio" name={kind} value={name} defaultChecked={name === e?.[kind]} />{name}</label>
      ))}
    </fieldset>
  )
  return (
    <Form label={e ? '저장' : '등록'} onCancel={close} submit={({ name, department, job_title, hired_on, employee_no, monthly, role, left }) =>
      save({ name: name.trim(), department, job_title, hired_on,
        ...(!self && { is_admin: role !== 'staff', can_edit: role === 'editor' }), ...(e && !self && { active: !left }) }, employee_no && fullNo(employee_no), amountOf(monthly))}>
      <EmployeeNo value={e?.employee_no ?? undefined} required={!e || !!e.employee_no} />
      <label>이름<input name="name" defaultValue={e?.name} pattern=".*\S.*" required /></label>
      {chips('department', '부서')}
      {chips('job_title', '직급')}
      <label>입사일<input name="hired_on" type="date" defaultValue={e?.hired_on} required /></label>
      <Money name="monthly" label="월 통상임금(원, 관리자만 봄)" value={wage} />
      {!self && (
        <fieldset className="chips">
          <legend>권한</legend>
          {Object.entries(ROLES).map(([value, label]) => (
            <label key={value}><input type="radio" name="role" value={value} defaultChecked={value === (e?.can_edit ? 'editor' : e?.is_admin ? 'admin' : 'staff')} />{label}</label>
          ))}
        </fieldset>
      )}
      {e && !self && <label className="check"><input name="left" type="checkbox" defaultChecked={!e.active} />퇴사(로그인 차단)</label>}
    </Form>
  )
}

const REASONS = {
  더하기: ['이월', '포상', '장기근속', '보상휴가', '경력 인정', '기타'],
  빼기: ['도입 전 사용', '회사 공동휴무', '미개근', '초과 사용', '기타'],
}

function Adjust({ edit, employee, close, done }: { edit: boolean; employee: Employee; close: () => void; done: () => void }) {
  const { data, error, reload } = useData(() => get<{ id: string; applies_on: string; days: number; reason: string }[]>(
    db.from('leave_adjustments').select('id, applies_on, days, reason').eq('employee_id', employee.id).order('applies_on', { ascending: false })))
  return (
    <Dialog title={`${employee.name} ${edit ? '일수 조정' : '조정 내역'}`} onClose={close}>
      {edit && <p>사유를 고르면 더하기와 빼기가 정해집니다. 적용일이 속한 근속연도에 반영됩니다.</p>}
      <Problem text={error} />
      <ul className="plain">
        {data?.map((a) => <li key={a.id}>{a.applies_on} <b>{a.days > 0 && '+'}{a.days}일</b> {a.reason}</li>)}
      </ul>
      {!edit && data?.length === 0 && <p className="empty">조정한 내역이 없습니다.</p>}
      {!edit && <div className="actions"><button onClick={close}>닫기</button></div>}
      {edit && data && (
        <Form key={data.length} label="조정 추가" onCancel={close} submit={async ({ applies_on, days, choice, memo }) => {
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
            <label>일수<input name="days" type="number" step="0.125" min="0.125" max="100" required placeholder="예: 3.5" /></label>
          </div>
          <label>메모(선택)<input name="memo" /></label>
        </Form>
      )}
    </Dialog>
  )
}

type Event = { id: string; title: string; start_date: string; end_date: string }

export function Calendar({ edit }: { edit: boolean }) {
  const [target, setTarget] = useState<Event | 'new'>()
  const [month, setMonth] = useState(today().slice(0, 7))
  const [y, m] = month.split('-').map(Number)
  const iso = (d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10)
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const offset = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
  const { data, error, reload } = useData(async () => {
    const [leaves, holidays, events] = await Promise.all([
      get<Leave[]>(db.from('leave_requests').select(LEAVE_COLUMNS).in('status', ['approved', 'pending'])
        .lte('start_date', iso(count)).gte('end_date', iso(1)).order('created_at')),
      get<Holiday[]>(db.from('holidays').select('*').gte('day', iso(1)).lte('day', iso(count))),
      get<Event[]>(db.from('events').select('id, title, start_date, end_date')
        .lte('start_date', iso(count)).gte('end_date', iso(1)).order('start_date').order('title')),
    ])
    return { leaves, holidays, events }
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
          {edit && <button className="primary" onClick={() => setTarget('new')}>행사 추가</button>}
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
              className={`${holiday || weekday === 0 ? 'holiday' : weekday === 6 ? 'saturday' : ''} ${day === today() ? 'today' : ''}`}>
              <time dateTime={day}>{i + 1}</time>
              {holiday && <small>{holiday.name}</small>}
              {data?.events.filter((v) => v.start_date <= day && day <= v.end_date).map((v) => (edit
                ? <button key={v.id} className="off event" onClick={() => setTarget(v)}>{v.title}</button>
                : <span key={v.id} className="off event">{v.title}</span>))}
              {!off && data?.leaves.filter((l) => l.start_date <= day && day <= l.end_date).map((l) => (
                <span key={l.id} className={`off ${l.status}`}>
                  {l.employee.name}{l.kind !== 'full' && ` ${l.type.name.slice(0, 2)}`}
                  {l.status === 'pending' && <span className="sr"> 승인 대기</span>}
                </span>
              ))}
            </li>
          )
        })}
      </ol>
      <p className="hint">남색은 승인, 노란색은 승인 대기, 빨간색은 일요일과 공휴일, 파란색은 토요일, 초록색은 회사 행사입니다.{edit && ' 행사를 누르면 고치거나 지울 수 있습니다.'}</p>
      {target && (
        <EventDialog event={target === 'new' ? undefined : target} day={month === today().slice(0, 7) ? today() : iso(1)}
          close={() => setTarget(undefined)} done={() => { setTarget(undefined); reload() }} />
      )}
    </>
  )
}

function EventDialog({ event, day, close, done }: { event?: Event; day: string; close: () => void; done: () => void }) {
  const [error, setError] = useState('')
  return (
    <Dialog title={event ? '회사 행사 수정' : '회사 행사 추가'} onClose={close}>
      <p>달력에만 보이고 연차 일수에는 영향이 없습니다. 회사가 쉬는 날은 설정의 공휴일에 넣으세요.</p>
      <Form label="저장" onCancel={close} submit={async ({ title, start_date, end_date }) => {
        const values = { title: title.trim(), start_date, end_date: end_date || start_date }
        if (values.end_date < start_date) throw new Error('끝나는 날이 시작하는 날보다 빠릅니다.')
        await get(event ? db.from('events').update(values).eq('id', event.id) : db.from('events').insert(values))
        done()
      }}>
        <label>행사 이름<input name="title" defaultValue={event?.title} pattern=".*\S.*" maxLength={50} required placeholder="예: 창립기념 행사" /></label>
        <div className="pair">
          <label>시작하는 날<input name="start_date" type="date" defaultValue={event?.start_date ?? day} required /></label>
          <label>끝나는 날(하루면 비워두기)<input name="end_date" type="date" defaultValue={event && event.end_date !== event.start_date ? event.end_date : ''} /></label>
        </div>
      </Form>
      {event && (
        <>
          <Problem text={error} />
          <button onClick={async () => {
            if (!confirm(`${event.title} 행사를 지울까요?`)) return
            await get(db.from('events').delete().eq('id', event.id)).then(done, (e) => setError(e.message))
          }}>행사 지우기</button>
        </>
      )}
    </Dialog>
  )
}
