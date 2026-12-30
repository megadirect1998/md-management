import { Calendar } from './Admin'
import { db, get, LEAVE_COLUMNS, period, today, useData, type Leave } from './lib'
import { Badge, Problem } from './ui'

export function Dashboard({ edit }: { edit: boolean }) {
  const now = today()
  const { data, error } = useData(async () => {
    const leaves = () => db.from('leave_requests').select(LEAVE_COLUMNS)
    const [workday, off, pending, upcoming] = await Promise.all([
      get<number>(db.rpc('leave_days', { p_kind: 'full', p_start: now, p_end: now })),
      get<Leave[]>(leaves().eq('status', 'approved').lte('start_date', now).gte('end_date', now)),
      get<{ id: string }[]>(db.from('leave_requests').select('id').eq('status', 'pending')),
      get<Leave[]>(leaves().in('status', ['approved', 'pending']).gte('end_date', now).order('start_date').limit(5)),
    ])
    return { off: workday ? off : [], workday: !!workday, pending: pending.length, upcoming }
  })
  if (error) return <Problem text={error} />
  if (!data) return null

  const { off } = data
  return (
    <div className="dash">
      <section className="night"><h2>승인 대기</h2><strong>{data.pending}건</strong><p><a href="#inbox">승인함 열기</a></p></section>
      <section className="card">
        <h2>오늘</h2>
        <ul className="rows">
          <li><div><b>휴가 {off.length}명</b><p>{!data.workday ? '오늘은 휴일입니다' : off.length
            ? off.map((l) => `${l.employee.name}(${l.type.name})`).join(', ') : '휴가자가 없습니다'}</p></div></li>
        </ul>
      </section>
      <section className="card upcoming">
        <h2>다가오는 휴가</h2>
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
      <section className="card full"><Calendar edit={edit} /></section>
    </div>
  )
}
