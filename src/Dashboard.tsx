import { db, get, LEAVE_COLUMNS, period, sum, today, useData, won, type Leave } from './lib'
import { leftPay, loadStaff } from './Manage'
import { Badge, Problem } from './ui'

export function Dashboard() {
  const now = today()
  const year = now.slice(0, 4)
  const { data, error } = useData(async () => {
    const leaves = () => db.from('leave_requests').select(LEAVE_COLUMNS)
    const [staff, workday, off, pending, upcoming, taken, payouts] = await Promise.all([
      loadStaff(),
      get<number>(db.rpc('leave_days', { p_kind: 'full', p_start: now, p_end: now })),
      get<Leave[]>(leaves().eq('status', 'approved').lte('start_date', now).gte('end_date', now)),
      get<{ id: string }[]>(db.from('leave_requests').select('id').eq('status', 'pending')),
      get<Leave[]>(leaves().in('status', ['approved', 'pending']).gte('end_date', now).order('start_date').limit(5)),
      // shortcut: 한 해 승인 1,000건까지만 집계된다(API 조회 한도). 더 많아지면 데이터베이스에서 월별로 합산한다.
      get<{ employee_id: string; start_date: string; days: number }[]>(db.from('leave_requests').select('employee_id, start_date, days')
        .eq('status', 'approved').eq('deducts', true).gte('start_date', `${year}-01-01`).lte('start_date', `${year}-12-31`)),
      get<{ amount: number }[]>(db.from('leave_payouts').select('amount').gte('paid_on', `${year}-01-01`)),
    ])
    const current = taken.filter((t) => staff.some((r) => r.e.id === t.employee_id))
    const months = Array.from({ length: 12 }, (_, i) =>
      sum(current.filter((t) => Number(t.start_date.slice(5, 7)) <= i + 1).map((t) => t.days)))
    return { staff, off: workday ? off : [], workday: !!workday, pending: pending.length, upcoming, months, paid: sum(payouts.map((p) => p.amount)) }
  })
  if (error) return <Problem text={error} />
  if (!data) return null

  const { staff, off, months, paid } = data
  const total = sum(staff.map((r) => r.total))
  const used = sum(staff.map((r) => r.b.approved))
  const left = sum(staff.map((r) => r.b.remaining))
  const due = staff.filter((r) => r.task?.due).length
  const pool = Math.max(months[11] + left, 1)
  const rest = sum(staff.map(leftPay))
  const rate = paid + rest > 0 ? Math.round((paid / (paid + rest)) * 100) : 0
  const noWage = staff.filter((r) => !r.daily).length

  return (
    <div className="dash">
      <section className="night q"><h2>올해 쓸 수 있는 연차</h2><strong>{total}일</strong><p>직원 {staff.length}명, 입사일 기준</p></section>
      <section className="night q"><h2>사용한 연차</h2><strong>{used}일</strong><p>전체의 {total > 0 ? Math.round((used / total) * 100) : 0}%</p></section>
      <section className="night q"><h2>남은 연차</h2><strong>{left}일</strong><p><a href="#status">연차 현황 열기</a></p></section>
      <section className="night q"><h2>지금 보낼 서류</h2><strong>{due}건</strong><p><a href="#notices">사용 촉진 열기</a></p></section>

      <section className="card h">
        <h2>{year}년 월별 연차 사용 <small>1월부터 쌓인 일수</small></h2>
        <p className="key"><i />사용 <i className="rest" />남음</p>
        <ol className="stack">
          {months.map((days, i) => (
            <li key={i} title={`${i + 1}월까지 ${days}일 사용, ${pool - days}일 남음`}>
              <b>{Math.round(days * 10) / 10}</b><div><i style={{ height: `${(days / pool) * 100}%` }} /></div><span>{i + 1}<span className="unit">월</span></span>
            </li>
          ))}
        </ol>
      </section>
      <section className="card h">
        <div className="between"><h2>연차수당 현황</h2><a href="#payouts">연차수당 열기</a></div>
        <div className="ringrow">
          <svg className="ring" viewBox="0 0 120 120" role="img" aria-label={`지급 비율 ${rate}%`}>
            <circle cx="60" cy="60" r="50" />
            {rate > 0 && <circle className="on" cx="60" cy="60" r="50" pathLength={100} strokeDasharray={`${rate} 100`} />}
            <text x="60" y="67">{rate}%</text>
          </svg>
          <dl className="figs key">
            <dt><i />{year}년에 지급한 수당</dt><dd>{won(paid)}</dd>
            <dt><i className="rest" />남은 연차를 수당으로 주면</dt><dd>{won(rest)}</dd>
          </dl>
        </div>
        {noWage > 0 && <p className="hint">월 통상임금이 없는 직원 {noWage}명은 빠진 금액입니다.</p>}
      </section>

      <section className="card h">
        <h2>오늘</h2>
        <ul className="rows">
          <li><div><b>휴가 {off.length}명</b><p>{!data.workday ? '오늘은 휴일입니다' : off.length
            ? off.map((l) => `${l.employee.name}(${l.type.name})`).join(', ') : '휴가자가 없습니다'}</p></div></li>
          <li><div><b>승인 대기 {data.pending}건</b><p><a href="#inbox">승인함 열기</a></p></div></li>
        </ul>
      </section>
      <section className="card h">
        <div className="between"><h2>다가오는 휴가</h2><a href="#calendar">달력 열기</a></div>
        {data.upcoming.length === 0 && <p className="empty">예정된 휴가가 없습니다.</p>}
        <ul className="rows">
          {data.upcoming.map((l) => (
            <li key={l.id}>
              <div><b>{l.employee.name} {l.employee.job_title}</b><p>{period(l)} {l.type.name} {l.days}일</p></div>
              <Badge status={l.status} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
