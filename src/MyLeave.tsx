import { useState } from 'react'
import { db, get, LEAVE_COLUMNS, longDate, period, today, useData, type Balance, type Kind, type Leave } from './lib'
import { CAMERA, Sticker } from './stickers'
import { Badge, Dialog, Form, Problem } from './ui'

const balanceOn = (id: string, on: string) =>
  get<Balance>(db.rpc('leave_balances', { p_on: on }).eq('employee_id', id).single())

export function MyLeave({ id, name }: { id: string; name: string }) {
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState('')
  const { data, error: loadError, reload } = useData(async () => {
    const [balance, leaves, kinds] = await Promise.all([
      balanceOn(id, today()),
      get<Leave[]>(db.from('leave_requests').select(LEAVE_COLUMNS).eq('employee_id', id).order('start_date', { ascending: false })),
      get<Kind[]>(db.from('leave_kinds').select('*').eq('active', true).order('created_at')),
    ])
    return { balance, leaves, kinds }
  })
  if (loadError) return <Problem text={loadError} />
  if (!data) return null

  return (
    <>
      <Diary name={name} b={data.balance} ask={() => setAsking(true)} />
      <section className="paper">
        <i className="tape green" /><Sticker n={CAMERA} className="corner" />
        <h2>신청 내역</h2>
        <Problem text={error} />
        {data.leaves.length === 0 && <p className="empty">아직 신청한 연차가 없습니다.</p>}
        <ul className="rows">
          {data.leaves.map((l) => (
            <li key={l.id}>
              <Badge status={l.status} />
              <div>
                <b>{period(l)}</b> {l.type.name} {l.days}일{!l.deducts && ' (연차에서 빼지 않음)'}
                {l.reason && <p>{l.reason}</p>}
                {l.decision_note && <p>처리 사유: {l.decision_note}</p>}
              </div>
              {l.status === 'pending' && (
                <button onClick={async () => {
                  if (!confirm(`${period(l)} 신청을 취소할까요?`)) return
                  setError('')
                  await get(db.rpc('set_leave_status', { p_id: l.id, p_status: 'cancelled' })).catch((e) => setError(e.message))
                  reload()
                }}>신청 취소</button>
              )}
            </li>
          ))}
        </ul>
      </section>
      {asking && <Ask id={id} kinds={data.kinds} close={() => setAsking(false)} done={() => { setAsking(false); reload() }} />}
    </>
  )
}

/** 하루가 스티커 한 장이다. 쓴 날에는 도장을 찍고, 하루가 안 되는 나머지는 작게 그린다. */
function Diary({ name, b, ask }: { name: string; b: Balance; ask: () => void }) {
  const total = b.granted + b.adjusted - b.paid
  const part = (sum: number, i: number) => Math.min(Math.max(sum - i, 0), 1)
  return (
    <section className="paper">
      <i className="tape" /><i className="tape dots" />
      <div className="top">
        <div>
          <h1>{name} 님의 <span>남은 연차 <b>{b.remaining}일</b></span></h1>
          <p>{longDate(b.year_end)}까지 사용할 수 있습니다.</p>
        </div>
        <button className="go" onClick={ask}>연차 신청</button>
      </div>
      <ul className="stickers" aria-hidden="true">
        {Array.from({ length: Math.max(Math.ceil(total), 0) }, (_, i) => {
          const size = part(total, i)
          const used = part(b.approved, i)
          const [state, stamp] = used >= size ? ['spent', '쉼'] : part(b.approved + b.pending, i) > used ? ['waiting', '대기'] : used > 0 ? ['waiting', '일부'] : []
          return (
            <li key={i} style={{ transform: `rotate(${[-6, 4, -2, 7, -4, 3, -7, 5][i % 8]}deg) scale(${size < 1 ? 0.7 : 1})` }}>
              <Sticker n={i} className={state} />{stamp && <em className={state}>{stamp}</em>}
            </li>
          )
        })}
      </ul>
      <dl>
        <div><dt>발생</dt><dd>{b.granted}일</dd></div>
        {b.adjusted !== 0 && <div><dt>조정</dt><dd>{b.adjusted > 0 && '+'}{b.adjusted}일</dd></div>}
        {b.paid > 0 && <div><dt>수당 지급</dt><dd>{b.paid}일</dd></div>}
        <div><dt>사용</dt><dd>{b.approved}일</dd></div>
        <div><dt>승인 대기</dt><dd>{b.pending}일</dd></div>
      </dl>
      {b.remaining < 0 && <p>앞으로 발생할 연차를 미리 신청해 음수로 표시됩니다.</p>}
    </section>
  )
}

function Ask({ id, kinds, close, done }: { id: string; kinds: Kind[]; close: () => void; done: () => void }) {
  const [kind, setKind] = useState(kinds[0])
  const [start, setStart] = useState(today())
  const [end, setEnd] = useState(today())
  const whole = kind.days === 1
  const last = whole ? end : start
  const valid = start >= today() && last >= start
  const preview = useData(async () => {
    if (!valid) return null
    const [days, balance] = await Promise.all([
      get<number>(db.rpc('leave_days', { p_kind: kind.id, p_start: start, p_end: last })), balanceOn(id, start),
    ])
    return { days, left: balance.remaining - days }
  }, `${kind.id} ${start} ${last}`)

  return (
    <Dialog title="연차 신청" onClose={close}>
      <Form label="신청하기" onCancel={close} submit={async ({ reason }) => {
        await get(db.rpc('request_leave', { p_kind: kind.id, p_start: start, p_end: last, p_reason: reason }))
        done()
      }}>
        <fieldset className="chips">
          <legend>종류</legend>
          {kinds.map((k) => (
            <label key={k.id}><input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />{k.name}</label>
          ))}
        </fieldset>
        <div className="pair">
          <label>{whole ? '시작일' : '날짜'}
            <input type="date" required min={today()} value={start} onChange={(e) => {
              setStart(e.target.value)
              if (e.target.value > end) setEnd(e.target.value)
            }} />
          </label>
          {whole && (
            <label>종료일<input type="date" required min={start} value={end} onChange={(e) => setEnd(e.target.value)} /></label>
          )}
        </div>
        <label>사유(선택)<input name="reason" maxLength={500} /></label>
        <p className="preview" aria-live="polite">
          {preview.data ? preview.data.days === 0 ? '선택한 기간은 모두 휴일입니다.'
            : !kind.deducts ? `${preview.data.days}일을 쉽니다. 연차에서는 빼지 않습니다.`
              : `${preview.data.days}일이 차감되고 ${preview.data.left}일이 남습니다.` : preview.error ?? '\u00a0'}
        </p>
      </Form>
    </Dialog>
  )
}
