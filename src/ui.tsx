import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NO_PREFIX, STATUS, type Status } from './lib'

export const Badge = ({ status }: { status: Status }) => <span className={`badge ${status}`}>{STATUS[status]}</span>

export const Problem = ({ text }: { text?: string }) => (text ? <p className="problem" role="alert">{text}</p> : null)

/** 제출 중 중복 클릭을 막고, 실패하면 이유를 양식 안에 보여준다. */
export function Form({ submit, label, children, onCancel, danger }: {
  submit: (values: Record<string, string>) => Promise<unknown>
  label: string; children: ReactNode; onCancel?: () => void; danger?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <form onSubmit={async (e) => {
      e.preventDefault()
      const values = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
      setBusy(true)
      setError('')
      try {
        await submit(values)
      } catch (err) {
        setError((err as Error).message)
      } finally {
        setBusy(false)
      }
    }}>
      {children}
      <Problem text={error} />
      <div className="actions">
        <button className={danger ? 'danger' : 'primary'} disabled={busy}>{label}</button>
        {onCancel && <button type="button" onClick={onCancel}>닫기</button>}
      </div>
    </form>
  )
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (!ref.current!.open) ref.current!.showModal() }, [])
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title}>
      <h2>{title}</h2>
      {children}
    </dialog>
  )
}

export const EmployeeNo = ({ value, required, autoComplete }: { value?: string; required: boolean; autoComplete?: string }) => (
  <label>사번
    <span className="prefixed">
      <b>{NO_PREFIX}</b>
      <input name="employee_no" defaultValue={value?.replace(NO_PREFIX, '')} inputMode="numeric" pattern="\s*([Mm]44)?[0-9]{4}\s*"
        title={`${NO_PREFIX} 뒤의 숫자 4자리`} placeholder="숫자 4자리" autoComplete={autoComplete} required={required} />
    </span>
  </label>
)

/** 쉼표를 넣어 보여주는 금액 칸. 저장할 때는 amountOf로 숫자만 읽는다. */
export const Money = ({ name, value, label }: { name: string; value?: number; label: string }) => (
  <label>{label}
    <input name={name} defaultValue={value?.toLocaleString('ko-KR')} inputMode="numeric" pattern="[0-9,]*" maxLength={13}
      title="숫자만 입력하세요." placeholder="예: 3,000,000" autoComplete="off"
      onBlur={(e) => { if (/^[0-9,]+$/.test(e.target.value)) e.target.value = amountOf(e.target.value).toLocaleString('ko-KR') }} />
  </label>
)
export const amountOf = (typed: string) => Number(typed.replaceAll(',', ''))
