import { byEmployeeNo, db, get, KIND, LEAVE_COLUMNS, longDate, period, today, useData, type Balance, type Employee, type Leave } from './lib'
import { Badge, Problem } from './ui'

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

const Bar = ({ used, total }: { used: number; total: number }) => (
  <div className="bar"><i style={{ width: `${total > 0 ? Math.min((used / total) * 100, 100) : 0}%` }} /></div>
)

export function Dashboard() {
  const now = today()
  const year = now.slice(0, 4)
  const { data, error } = useData(async () => {
    const leaves = () => db.from('leave_requests').select(LEAVE_COLUMNS)
    const [employees, balances, workday, off, pending, upcoming, taken] = await Promise.all([
      get<Employee[]>(db.from('employees').select('*').eq('active', true)),
      get<Balance[]>(db.rpc('leave_balances')),
      get<number>(db.rpc('leave_days', { p_kind: 'full', p_start: now, p_end: now })),
      get<Leave[]>(leaves().eq('status', 'approved').lte('start_date', now).gte('end_date', now)),
      get<{ id: string }[]>(db.from('leave_requests').select('id').eq('status', 'pending')),
      get<Leave[]>(leaves().in('status', ['approved', 'pending']).gte('end_date', now).order('start_date').limit(5)),
      // shortcut: 한 해 승인 1,000건까지만 집계된다(API 조회 한도). 더 많아지면 데이터베이스에서 월별로 합산한다.
      get<{ start_date: string; days: number }[]>(db.from('leave_requests').select('start_date, days')
        .eq('status', 'approved').gte('start_date', `${year}-01-01`).lte('start_date', `${year}-12-31`)),
    ])
    const staff = employees.sort(byEmployeeNo).map((e) => {
      const b = balances.find((x) => x.employee_id === e.id)!
      return { e, b, total: b.granted + b.adjusted }
    })
    const months = Array.from({ length: 12 }, (_, i) =>
      sum(taken.filter((t) => Number(t.start_date.slice(5, 7)) === i + 1).map((t) => t.days)))
    return { staff, off: workday ? off : [], workday: !!workday, pending: pending.length, upcoming, months }
  })
  if (error) return <Problem text={error} />
  if (!data) return null

  const { staff, off, months } = data
  const total = sum(staff.map((s) => s.total))
  const used = sum(staff.map((s) => s.b.approved))
  const held = sum(staff.map((s) => s.b.pending))
  const soon = new Date(Date.parse(now) + 90 * 864e5).toISOString().slice(0, 10)
  const expiring = staff.filter(({ b }) => b.remaining > 0 && b.year_end <= soon)
    .sort((a, b) => a.b.year_end.localeCompare(b.b.year_end))
  const peak = Math.max(...months, 1)

  return (
    <div className="dash">
      <section className="night q">
        <h2>재직 직원</h2><strong>{staff.length}명</strong>
        <p>관리자 {staff.filter(({ e }) => e.is_admin).length}명 포함</p>
      </section>
      <section className="night q">
        <h2>오늘 휴가</h2><strong>{off.length}명</strong>
        <p>{!data.workday ? '오늘은 휴일입니다' : off.length
          ? off.map((l) => l.employee.name + (l.kind === 'full' ? '' : `(${KIND[l.kind]})`)).join(', ') : '휴가자가 없습니다'}</p>
      </section>
      <section className="night q">
        <h2>승인 대기</h2><strong>{data.pending}건</strong>
        <p><a href="#inbox">승인함 열기</a></p>
      </section>
      <section className="night q">
        <h2>남은 연차 합계</h2><strong>{total - used - held}일</strong>
        <p>직원 {staff.length}명의 현재 근속연도 기준</p>
      </section>

      <section className="night h">
        <h2>전체 연차 사용</h2><strong>{used}일</strong>
        <div className="glass">
          <div className="between"><span>발생한 연차(조정 포함)</span><b>{total}일</b></div>
          <Bar used={used} total={total} />
          <div className="between"><span>사용 <b>{used}일</b></span><span>승인 대기 <b>{held}일</b></span><span>잔여 <b>{total - used - held}일</b></span></div>
        </div>
      </section>
      <section className="night h">
        <h2>90일 안에 소멸하는 연차</h2><strong>{sum(expiring.map(({ b }) => b.remaining))}일</strong>
        <ul className="glass">
          {expiring.length === 0 && <li>곧 소멸하는 연차가 없습니다.</li>}
          {expiring.map(({ e, b }) => (
            <li key={e.id} className="between"><span>{e.name} {e.job_title}</span><span>{longDate(b.year_end)}까지 <b>{b.remaining}일</b></span></li>
          ))}
        </ul>
      </section>

      <section className="card h">
        <h2>{year}년 월별 사용 연차 <small>단위: 일, 시작일 기준</small></h2>
        <ol className="columns">
          {months.map((days, i) => (
            <li key={i} title={`${i + 1}월 ${days}일`}>
              <b>{days}</b><i style={{ height: `${(days / peak) * 9}rem` }} /><span>{i + 1}<span className="unit">월</span></span>
            </li>
          ))}
        </ol>
      </section>
      <section className="card h">
        <div className="between"><h2>다가오는 휴가</h2><a href="#calendar">달력 열기</a></div>
        {data.upcoming.length === 0 && <p className="empty">예정된 휴가가 없습니다.</p>}
        <ul className="rows">
          {data.upcoming.map((l) => (
            <li key={l.id}>
              <div><b>{l.employee.name} {l.employee.job_title}</b><p>{period(l)} {KIND[l.kind]} {l.days}일</p></div>
              <Badge status={l.status} />
            </li>
          ))}
        </ul>
      </section>

      <section className="card w">
        <div className="between"><h2>직원별 연차 현황</h2><a href="#employees">직원 열기</a></div>
        <ul className="people">
          {staff.map(({ e, b, total }) => (
            <li key={e.id}>
              <div className="between">
                <span><b>{e.name}</b> {e.job_title} {e.department}</span>
                <span>{total}일 중 {b.approved}일 사용, <b>잔여 {b.remaining}일</b></span>
              </div>
              <Bar used={b.approved} total={total} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
