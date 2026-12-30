import { useEffect, useRef, useState, type InputEvent, type ReactNode } from 'react'
import { STATUS, type Status } from './lib'

export const Badge = ({ status }: { status: Status }) => <span className={`badge ${status}`}>{STATUS[status]}</span>

export const Problem = ({ text }: { text?: string }) => (text ? <p className="problem" role="alert">{text}</p> : null)

// 이메일에는 쉼표를 쓸 수 없으므로 점을 잘못 누른 것으로 본다.
export const commaToDot = ({ currentTarget: input }: InputEvent<HTMLInputElement>) => {
  if (input.value.includes(',')) input.value = input.value.replaceAll(',', '.')
}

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
