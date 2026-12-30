import { useState } from 'react'
import type { Choice } from './Admin'
import { byEmployeeNo, db, get, longDate, sum, today, useData, won, type Balance, type Employee, type Holiday, type Kind } from './lib'
import { dailyWage, noticeTask, type Step } from './rules'
import { amountOf, Dialog, Form, Money, Problem } from './ui'

type Notice = { employee_id: string; year_end: string; step: Step; done_on: string; dates: string[] }

/** 재직 직원의 이번 근속연도 연차, 하루 금액, 촉진 단계를 한 줄로 묶는다. */
export async function loadStaff() {
  const [employees, balances, wages, notices] = await Promise.all([
    get<Employee[]>(db.from('employees').select('*').eq('active', true)),
    get<Balance[]>(db.rpc('leave_balances')),
    get<{ employee_id: string; monthly: number }[]>(db.from('employee_wages').select('employee_id, monthly')),
    get<Notice[]>(db.from('leave_notices').select('employee_id, year_end, step, done_on, dates').gte('year_end', today())),
  ])
  return employees.sort(byEmployeeNo).map((e) => {
    const b = balances.find((x) => x.employee_id === e.id)!
    const monthly = wages.find((w) => w.employee_id === e.id)?.monthly
    const sent = notices.filter((n) => n.employee_id === e.id && n.year_end === b.year_end)
    return {
      e, b, sent, monthly, total: b.granted + b.adjusted, daily: monthly && dailyWage(monthly),
      task: noticeTask(b, Object.fromEntries(sent.map((n) => [n.step, n.done_on])), today()),
    }
  })
}
type Row = Awaited<ReturnType<typeof loadStaff>>[number]
/** 남은 연차를 수당으로 줄 때의 금액. 급여가 없으면 계산하지 않는다. */
export const leftPay = (r: Row) => (r.daily && r.b.remaining > 0 ? Math.trunc(r.daily * r.b.remaining) : 0)

const Task = ({ task }: { task: Row['task'] }) => task && (task.due ? <b className="due">{task.label}</b> : <>{task.label}</>)

export function Status() {
  const [closing, setClosing] = useState(false)
  const { data, error, reload } = useData(loadStaff)
  if (error) return <Problem text={error} />
  if (!data) return null

  const columns: [string, (r: Row) => number][] = [
    ['발생', (r) => r.b.granted], ['더함', (r) => r.b.added], ['뺌', (r) => r.b.added - r.b.adjusted], ['올해 연차', (r) => r.total],
    ['사용', (r) => r.b.approved], ['대기', (r) => r.b.pending], ['수당 지급', (r) => r.b.paid], ['잔여', (r) => r.b.remaining],
  ]
  const download = () => {
    const lines = [['사번', '이름', '부서', '직급', '입사일', ...columns.map(([name]) => name), '사용 기한', '사용 촉진'],
      ...data.map((r) => [r.e.employee_no ?? '', r.e.name, r.e.department, r.e.job_title, r.e.hired_on,
        ...columns.map(([, value]) => value(r)), r.b.year_end, r.task?.label ?? ''])]
    // 맨 앞의 BOM이 있어야 엑셀이 한글을 바르게 연다.
    const csv = '\ufeff' + lines.map((l) => l.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\r\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    a.download = `연차현황_${today()}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
  }
  return (
    <>
      <div className="title">
        <h1>연차 현황</h1>
        <div className="actions">
          <button onClick={() => setClosing(true)}>지난 연차 정리</button>
          <button className="primary" onClick={download}>엑셀로 받기</button>
        </div>
      </div>
      <div className="scroll" tabIndex={0} role="region" aria-label="직원별 연차 현황">
        <table>
          <thead>
            <tr><th>사번</th><th>이름</th><th>부서</th><th>입사일</th>{columns.map(([name]) => <th key={name} className="n">{name}</th>)}<th>사용 기한</th><th>사용 촉진</th></tr>
          </thead>
          <tbody>
            <tr className="sum">
              <td></td><th scope="row">합계</th><td></td><td></td>
              {columns.map(([name, value]) => <td key={name} className="n" data-label={name}>{sum(data.map(value))}</td>)}<td></td><td></td>
            </tr>
            {data.map((r) => (
              <tr key={r.e.id}>
                <td data-label="사번">{r.e.employee_no ?? '미지정'}</td><th scope="row">{r.e.name} {r.e.job_title}</th>
                <td data-label="부서">{r.e.department}</td><td data-label="입사일">{r.e.hired_on}</td>
                {columns.map(([name, value]) => <td key={name} className={name === '잔여' ? 'n rest' : 'n'} data-label={name}>{value(r)}</td>)}
                <td data-label="사용 기한">{r.b.year_end}</td><td><Task task={r.task} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">발생 + 더함 - 뺌 = 올해 연차입니다. 여기서 사용, 대기, 수당 지급을 빼면 잔여입니다. 올해는 직원마다 입사일부터 1년씩 셉니다.</p>
      {closing && <Closing staff={data} close={() => { setClosing(false); reload() }} />}
    </>
  )
}

const ACTIONS = { '': '그대로 두기', carry: '다음 해로 넘기기', pay: '수당으로 주기', expire: '없애기' }

function Closing({ staff, close }: { staff: Row[]; close: () => void }) {
  const { data, error, reload } = useData(() =>
    get<{ employee_id: string; year_end: string; remaining: number }[]>(db.rpc('expired_leaves')))
  return (
    <Dialog title="지난 연차 정리" onClose={close}>
      <p>사용 기한이 끝났는데 남아 있는 연차입니다. 이 홈페이지를 쓰기 전에 사용한 연차를 입력하지 않았다면 실제보다 많이 나옵니다.
        그때는 <b>직원 &gt; 일수 조정 &gt; 도입 전 사용</b>에서 적용일을 기한 안쪽 날짜로 넣어 먼저 빼주세요.</p>
      <p>촉구서와 지정통보서를 제때 보내지 않은 연차는 없애지 말고 수당으로 줘야 합니다.</p>
      <Problem text={error} />
      {data?.length === 0 && <p className="empty">정리할 연차가 없습니다.</p>}
      {data && data.length > 0 && (
        <Form key={data.length} label="정리하기" onCancel={close} submit={async (values) => {
          const chosen = data.filter((x) => values[x.employee_id])
          if (chosen.length === 0) throw new Error('정리할 직원의 방법을 고르세요.')
          if (!confirm(`${chosen.length}명의 지난 연차를 정리할까요?`)) return
          try {
            for (const x of chosen) await get(db.rpc('close_expired', { p_employee: x.employee_id, p_action: values[x.employee_id] }))
          } finally {
            reload()
          }
        }}>
          {data.map((x) => {
            const r = staff.find((s) => s.e.id === x.employee_id)!
            return (
              <fieldset key={x.employee_id} className="chips">
                <legend>{r.e.name} {x.remaining}일 (기한 {x.year_end}{r.daily ? `, 수당 ${won(Math.trunc(r.daily * x.remaining))}` : ''})</legend>
                {Object.entries(ACTIONS).map(([value, label]) => (
                  <label key={value}><input type="radio" name={x.employee_id} value={value} defaultChecked={!value} />{label}</label>
                ))}
              </fieldset>
            )
          })}
        </Form>
      )}
    </Dialog>
  )
}

const PAPERS: Record<Step, { tab: string; title: string; done: string }> = {
  urge: { tab: '사용촉구서', title: '미사용 연차 사용촉구서', done: '직원에게 보냈음' },
  plan: { tab: '사용계획서', title: '미사용 연차 사용계획서', done: '직원에게 받았음' },
  assign: { tab: '지정통보서', title: '미사용 연차 사용시기 지정통보서', done: '직원에게 통보했음' },
}

export function Notices() {
  const [open, setOpen] = useState<{ id: string; step: Step }>()
  const { data, error, reload } = useData(loadStaff)
  if (error) return <Problem text={error} />
  if (!data) return null
  const tasks = data.filter((r) => r.task)
  const row = data.find((r) => r.e.id === open?.id)
  return (
    <>
      <section className="card noprint">
        <h1>사용 촉진</h1>
        <p>남은 연차를 쓰도록 알리는 절차입니다. 직원마다 보낼 때가 되면 여기에 나타납니다.</p>
        {tasks.length === 0 && <p className="empty">지금 할 일이 없습니다.</p>}
        <ul className="rows tasks">
          {tasks.map((r) => (
            <li key={r.e.id}>
              <div><b>{r.e.name} {r.e.job_title}</b> 잔여 {r.b.remaining}일<p>사용 기한 {longDate(r.b.year_end)}</p></div>
              <div><Task task={r.task} /><p>{r.task!.note}</p></div>
              <button onClick={() => setOpen({ id: r.e.id, step: r.task!.step })}>서류 보기</button>
            </li>
          ))}
        </ul>
        <p className="hint">1년 이상 직원은 기한 6개월 전부터 10일 안에 촉구서를, 2개월 전까지 지정통보서를 보냅니다. 1년 미만 직원은 3개월 전과 1개월 전입니다. 서면으로 전달해야 효력이 있습니다.</p>
      </section>
      {row && open && <Paper key={row.e.id + open.step} r={row} step={open.step} show={(step) => setOpen({ id: row.e.id, step })} reload={reload} />}
    </>
  )
}

function Paper({ r, step, show, reload }: { r: Row; step: Step; show: (step: Step) => void; reload: () => void }) {
  const [error, setError] = useState('')
  const { e, b } = r
  const record = r.sent.find((n) => n.step === step)
  const [dates, setDates] = useState(() => record?.dates ?? Array<string>(Math.max(Math.ceil(b.remaining), 0)).fill(''))
  const paper = PAPERS[step]
  const save = async () => {
    setError('')
    try {
      if (record) {
        if (!confirm('이 기록을 취소할까요?')) return
        await get(db.from('leave_notices').delete().match({ employee_id: e.id, year_end: b.year_end, step }))
      } else {
        if (step === 'assign') {
          if (dates.some((d) => d < today() || d > b.year_end) || new Set(dates).size < dates.length) {
            throw new Error('사용 날짜를 오늘부터 사용 기한 사이에서 겹치지 않게 모두 정하세요.')
          }
          const holidays = await get<Holiday[]>(db.from('holidays').select('*').in('day', dates))
          const closed = dates.filter((d) => [0, 6].includes(new Date(d).getUTCDay()) || holidays.some((h) => h.day === d))
          if (closed.length > 0) throw new Error(`쉬는 날은 정할 수 없습니다: ${closed.map(longDate).join(', ')}`)
        }
        await get(db.from('leave_notices').insert({ employee_id: e.id, year_end: b.year_end, step, dates: step === 'assign' ? dates : [] }))
      }
      reload()
    } catch (err) {
      setError((err as Error).message)
    }
  }
  return (
    <section className="card paper">
      <div className="between noprint">
        <div className="actions">
          {(Object.keys(PAPERS) as Step[]).map((s) => <button key={s} className={s === step ? 'primary' : ''} aria-pressed={s === step} onClick={() => show(s)}>{PAPERS[s].tab}</button>)}
        </div>
        <div className="actions">
          <button onClick={() => print()}>인쇄</button>
          <button className={record ? '' : 'primary'} onClick={save}>{record ? `${record.done_on} 기록 취소` : `${paper.done}으로 기록`}</button>
        </div>
      </div>
      <Problem text={error} />
      <article>
        <h2>{paper.title}</h2>
        <h3>직원 정보</h3>
        <dl className="info">
          <dt>이름</dt><dd>{e.name}</dd><dt>사번</dt><dd>{e.employee_no}</dd><dt>부서</dt><dd>{e.department}</dd>
          <dt>직급</dt><dd>{e.job_title}</dd><dt>입사일</dt><dd>{e.hired_on}</dd><dt>사용 기한</dt><dd>{b.year_end}</dd>
        </dl>
        <h3>연차 내역</h3>
        <dl className="info">
          <dt>올해 연차</dt><dd>{r.total}일</dd><dt>사용과 신청</dt><dd>{b.approved + b.pending}일</dd>
          <dt>수당 지급</dt><dd>{b.paid}일</dd><dt>잔여</dt><dd><b>{b.remaining}일</b></dd>
        </dl>
        <p>{{
          urge: `근로기준법 제61조에 따라 알려드립니다. 남은 연차 ${b.remaining}일의 사용 날짜를 정해, 이 문서를 받은 날부터 10일 안에 회사에 서면으로 알려주시기 바랍니다. 기한까지 사용하지 않은 연차는 없어지며 수당으로 지급되지 않습니다.`,
          plan: `남은 연차 ${b.remaining}일을 아래 날짜에 사용하겠습니다.`,
          assign: `사용 날짜를 알려주지 않으셔서, 근로기준법 제61조에 따라 회사가 남은 연차 ${b.remaining}일의 사용 날짜를 아래와 같이 정해 알려드립니다.`,
        }[step]}</p>
        {step !== 'urge' && (
          <>
            <h3>사용 날짜</h3>
            <ol className="dates">
              {dates.map((d, i) => (
                <li key={i}>{step === 'plan' ? '월 일'.split(' ').map((u) => <span key={u}>{u}</span>)
                  : record ? longDate(d)
                    : <input type="date" aria-label={`사용 날짜 ${i + 1}`} min={today()} max={b.year_end} value={d}
                        onChange={(ev) => setDates(dates.map((x, k) => (k === i ? ev.target.value : x)))} />}</li>
              ))}
            </ol>
          </>
        )}
        <p className="sign">{step === 'plan' ? <>년 &emsp; 월 &emsp; 일<br />{e.name} (서명)</> : <>{longDate(record?.done_on ?? today())}<br />메가다이렉트</>}</p>
      </article>
    </section>
  )
}

export function Payouts() {
  const [paying, setPaying] = useState(false)
  const [waging, setWaging] = useState(false)
  const [error, setError] = useState('')
  const year = today().slice(0, 4)
  const { data, error: loadError, reload } = useData(async () => {
    const [staff, payouts] = await Promise.all([
      loadStaff(),
      get<{ id: string; employee_id: string; paid_on: string; applies_on: string; days: number; amount: number; employee: { name: string } }[]>(
        db.from('leave_payouts').select('id, employee_id, paid_on, applies_on, days, amount, employee:employees!employee_id(name)')
          .gte('paid_on', `${year}-01-01`).order('paid_on', { ascending: false })),
    ])
    return { staff, payouts }
  })
  if (loadError) return <Problem text={loadError} />
  if (!data) return null
  const { staff, payouts } = data
  const paid = (id: string) => payouts.filter((p) => p.employee_id === id)
  const cells = (left: number, pay: string, days: number, amount: number) => (
    <><td className="n" data-label="잔여">{left}일</td><td className="n wide" data-label="남은 연차 수당"><b>{pay}</b></td>
      <td className="n" data-label="지급 일수">{days}일</td><td className="n wide" data-label="지급 금액">{won(amount)}</td></>
  )
  return (
    <>
      <section className="card">
        <div className="title"><h1>연차수당</h1>
          <div className="actions">
            <button className="primary" onClick={() => setWaging(true)}>월 통상임금 입력</button>
            <button onClick={() => setPaying(true)}>수당 지급 입력</button>
          </div>
        </div>
        <p>남은 연차를 돈으로 줄 때의 금액입니다. 하루 금액 = 월 통상임금 ÷ 209시간 × 8시간</p>
        <div className="scroll" tabIndex={0} role="region" aria-label="직원별 연차수당">
          <table>
            <thead><tr><th>이름</th><th className="n">월 통상임금</th><th className="n">하루 금액</th><th className="n">잔여</th>
              <th className="n">남은 연차 수당</th><th className="n">올해 지급 일수</th><th className="n">올해 지급 금액</th></tr></thead>
            <tbody>
              <tr className="sum"><th scope="row">합계</th><td></td><td></td>
                {cells(sum(staff.map((r) => r.b.remaining)), won(sum(staff.map(leftPay))), sum(payouts.map((p) => p.days)), sum(payouts.map((p) => p.amount)))}</tr>
              {staff.map((r) => (
                <tr key={r.e.id}>
                  <th scope="row">{r.e.name} {r.e.job_title}</th>
                  <td className="n wide" data-label="월 통상임금">{r.monthly ? won(r.monthly) : '미입력'}</td>
                  <td className="n wide" data-label="하루 금액">{r.daily ? won(r.daily) : '-'}</td>
                  {cells(r.b.remaining, r.daily ? won(leftPay(r)) : '-', sum(paid(r.e.id).map((p) => p.days)), sum(paid(r.e.id).map((p) => p.amount)))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint">하루 8시간, 주 40시간 근무 기준이라 근무시간이 다른 직원은 금액을 직접 고쳐 입력하세요.</p>
      </section>
      <section className="card">
        <h2>{year}년 지급 내역</h2>
        <Problem text={error} />
        {payouts.length === 0 && <p className="empty">아직 지급한 수당이 없습니다.</p>}
        <ul className="rows">
          {payouts.map((p) => (
            <li key={p.id}>
              <div><b>{p.employee.name}</b> {p.days}일 {won(p.amount)}<p>{longDate(p.paid_on)} 지급</p></div>
              <button aria-label={`${p.employee.name} 지급 내역 삭제`} onClick={async () => {
                if (!confirm(`${p.employee.name} ${p.days}일 지급 내역을 삭제할까요? 연차가 다시 늘어납니다.`)) return
                setError('')
                await get(db.from('leave_payouts').delete().eq('id', p.id)).catch((err) => setError(err.message))
                reload()
              }}>삭제</button>
            </li>
          ))}
        </ul>
      </section>
      {waging && <Wages staff={staff} close={() => setWaging(false)} done={() => { setWaging(false); reload() }} />}
      {paying && <Pay staff={staff.filter((r) => r.b.remaining > 0)} close={() => setPaying(false)} done={() => { setPaying(false); reload() }} />}
    </>
  )
}

function Wages({ staff, close, done }: { staff: Row[]; close: () => void; done: () => void }) {
  return (
    <Dialog title="월 통상임금 입력" onClose={close}>
      <p>매달 정해진 대로 주는 기본급과 고정 수당을 더한 금액입니다. 관리자만 볼 수 있습니다.</p>
      <Form label="저장" onCancel={close} submit={async (values) => {
        const typed = staff.map((r) => ({ employee_id: r.e.id, monthly: amountOf(values[r.e.id]), before: r.monthly ?? 0 }))
          .filter((x) => x.monthly !== x.before)
        const filled = typed.filter((x) => x.monthly > 0).map(({ employee_id, monthly }) => ({ employee_id, monthly }))
        const cleared = typed.filter((x) => x.monthly === 0).map((x) => x.employee_id)
        if (filled.length > 0) await get(db.from('employee_wages').upsert(filled))
        if (cleared.length > 0) await get(db.from('employee_wages').delete().in('employee_id', cleared))
        done()
      }}>
        {staff.map((r) => <Money key={r.e.id} name={r.e.id} label={`${r.e.name} ${r.e.job_title}`} value={r.monthly} />)}
      </Form>
    </Dialog>
  )
}

function Pay({ staff, close, done }: { staff: Row[]; close: () => void; done: () => void }) {
  const [r, setR] = useState<Row>()
  const [days, setDays] = useState('')
  return (
    <Dialog title="수당 지급 입력" onClose={close}>
      <p>이번 근속연도의 남은 연차에서 뺍니다. 기한이 끝난 연차는 연차 현황의 지난 연차 정리에서 처리하세요.</p>
      <Form label="지급 저장" onCancel={close} submit={async ({ paid_on, amount }) => {
        await get(db.from('leave_payouts').insert({ employee_id: r!.e.id, applies_on: today(), paid_on, days: Number(days), amount: Number(amount) }))
        done()
      }}>
        <fieldset className="chips">
          <legend>직원</legend>
          {staff.map((s) => <label key={s.e.id}><input type="radio" name="employee" required onChange={() => { setR(s); setDays(String(s.b.remaining)) }} />{s.e.name}</label>)}
        </fieldset>
        <div className="pair">
          <label>일수<input type="number" min="0.125" step="0.125" max={r?.b.remaining} required value={days} onChange={(ev) => setDays(ev.target.value)} /></label>
          <label>금액(원)<input key={`${r?.e.id} ${days}`} name="amount" type="number" min="0" step="1" required
            defaultValue={r?.daily ? Math.trunc(r.daily * Number(days)) : ''} /></label>
        </div>
        <label>지급일<input name="paid_on" type="date" required defaultValue={today()} /></label>
      </Form>
    </Dialog>
  )
}

export function Settings() {
  const [adding, setAdding] = useState<'kind' | 'holiday' | Choice['kind']>()
  const [error, setError] = useState('')
  const { data, error: loadError, reload } = useData(async () => {
    const [kinds, holidays, choices] = await Promise.all([
      get<Kind[]>(db.from('leave_kinds').select('*').order('created_at')),
      get<Holiday[]>(db.from('holidays').select('*').gte('day', `${today().slice(0, 4)}-01-01`).order('day')),
      get<Choice[]>(db.from('choices').select('kind, name').order('created_at')),
    ])
    return { kinds, holidays, choices }
  })
  if (loadError) return <Problem text={loadError} />
  if (!data) return null

  const run = async (query: PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
    setError('')
    await get(query).catch((e) => setError(e.message))
    reload()
  }
  const head = (title: string, target: NonNullable<typeof adding>) => (
    <div className="between"><h2>{title}</h2><button aria-label={`${title} 추가`} onClick={() => setAdding(target)}>추가</button></div>
  )
  const list = (title: string, kind: Choice['kind']) => (
    <section className="card h">
      {head(title, kind)}
      <ul className="rows">
        {data.choices.filter((c) => c.kind === kind).map((c) => (
          <li key={c.name}><div>{c.name}</div>
            <button aria-label={`${c.name} 삭제`} onClick={() => confirm(`${c.name}을(를) 목록에서 지울까요? 이미 쓰는 직원은 그대로입니다.`)
              && run(db.from('choices').delete().match({ kind, name: c.name }))}>삭제</button></li>
        ))}
      </ul>
    </section>
  )
  return (
    <>
      <Problem text={error} />
      <div className="dash">
        <section className="card h">
          {head('휴가 종류', 'kind')}
          <ul className="rows">
            {data.kinds.map((k) => (
              <li key={k.id}>
                <div><b>{k.name}</b> {k.days}일</div>
                <label className="check"><input type="checkbox" aria-label={`${k.name} 연차에서 빼기`} checked={k.deducts}
                  onChange={() => run(db.from('leave_kinds').update({ deducts: !k.deducts }).eq('id', k.id))} />연차에서 빼기</label>
                <label className="check"><input type="checkbox" aria-label={`${k.name} 신청 받기`} checked={k.active}
                  onChange={() => run(db.from('leave_kinds').update({ active: !k.active }).eq('id', k.id))} />신청 받기</label>
              </li>
            ))}
          </ul>
          <p className="hint">바꾼 내용은 새로 신청하는 휴가부터 적용됩니다.</p>
        </section>
        <section className="card h">
          {head('공휴일', 'holiday')}
          <ul className="rows tall">
            {data.holidays.map((h) => (
              <li key={h.day}><div><b>{longDate(h.day)}</b> {h.name}</div>
                <button aria-label={`${h.name} 삭제`} onClick={() => confirm(`${longDate(h.day)} ${h.name}을(를) 삭제할까요?`)
                  && run(db.from('holidays').delete().eq('day', h.day))}>삭제</button></li>
            ))}
          </ul>
          <p className="hint">등록한 날은 연차에서 차감하지 않습니다. 이미 접수된 신청의 일수는 바뀌지 않습니다.</p>
        </section>
        {list('부서', 'department')}
        {list('직급', 'job_title')}
      </div>
      {adding && (
        <Dialog title={{ kind: '휴가 종류', holiday: '공휴일', department: '부서', job_title: '직급' }[adding] + ' 추가'} onClose={() => setAdding(undefined)}>
          <Form label="저장" onCancel={() => setAdding(undefined)} submit={async ({ name: typed, day, days, deducts }) => {
            const name = typed.trim()
            await get(adding === 'kind' ? db.from('leave_kinds').insert({ name, days: Number(days), deducts: !!deducts })
              : adding === 'holiday' ? db.from('holidays').insert({ day, name })
                : db.from('choices').insert({ kind: adding, name }))
            setAdding(undefined)
            reload()
          }}>
            {adding === 'holiday' && <label>날짜<input name="day" type="date" required /></label>}
            <label>이름<input name="name" pattern=".*\S.*" maxLength={30} required /></label>
            {adding === 'kind' && (
              <>
                <fieldset className="chips">
                  <legend>한 번 쓸 때 일수</legend>
                  {[1, 0.5, 0.25, 0.125].map((d) => <label key={d}><input type="radio" name="days" value={d} defaultChecked={d === 1} />{d}일{d < 1 && ` (${d * 8}시간)`}</label>)}
                </fieldset>
                <label className="check"><input name="deducts" type="checkbox" defaultChecked />연차에서 빼기</label>
              </>
            )}
          </Form>
        </Dialog>
      )}
    </>
  )
}
