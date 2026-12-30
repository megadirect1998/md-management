import { createClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useState } from 'react'

export const db = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY)

export type Employee = {
  id: string; name: string; employee_no: string | null; department: string; job_title: string; hired_on: string
  is_admin: boolean; active: boolean; must_change_password: boolean
}
// 로그인 서버는 이메일만 받으므로 사번을 내부용 주소로 바꾼다. admin-users 함수와 같아야 한다.
export const loginEmail = (employeeNo: string) => `${employeeNo}@employee.invalid`.toLowerCase()

export const NO_PREFIX = 'M44'
/** 뒤 4자리만 받아 사번을 만든다. 브라우저가 저장해 둔 전체 사번(M440001)이 들어와도 같은 값이 된다. */
export const fullNo = (typed: string) => NO_PREFIX + typed.trim().replace(/^M44/i, '')

// 사번은 글자라서 숫자 크기로 비교한다(2 < 10). 사번이 없으면 맨 뒤로 보낸다.
export const byEmployeeNo = (a: Pick<Employee, 'employee_no'>, b: Pick<Employee, 'employee_no'>) =>
  (a.employee_no ?? '\uffff').localeCompare(b.employee_no ?? '\uffff', 'en', { numeric: true })

export type Kind = { id: string; name: string; days: number; deducts: boolean; active: boolean }
export type Status = 'pending' | 'approved' | 'rejected' | 'cancelled'
export type Leave = {
  id: string; employee_id: string; kind: string; type: { name: string }; start_date: string; end_date: string; days: number
  deducts: boolean; reason: string; status: Status; decision_note: string; employee: { name: string; department: string; job_title: string }
}
export type Balance = {
  employee_id: string; year_start: string; year_end: string
  granted: number; added: number; adjusted: number; approved: number; pending: number; paid: number
  urge_from: string; assign_by: string; remaining: number
}
export type Holiday = { day: string; name: string }

export const LEAVE_COLUMNS =
  'id, employee_id, kind, start_date, end_date, days, deducts, reason, status, decision_note, type:leave_kinds(name), employee:employees!employee_id(name, department, job_title)'
export const STATUS: Record<Status, string> = { pending: '대기', approved: '승인', rejected: '반려', cancelled: '취소' }

export const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })
const format = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Date(iso).toLocaleDateString('ko-KR', { timeZone: 'UTC', ...options })
export const longDate = (iso: string) => format(iso, { year: 'numeric', month: 'long', day: 'numeric' })
const shortDate = (iso: string) => format(iso, { year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short' })
export const period = (l: Leave) =>
  l.start_date === l.end_date ? shortDate(l.start_date) : `${shortDate(l.start_date)} ~ ${shortDate(l.end_date)}`

export const won = (n: number) => `${n.toLocaleString('ko-KR')}원`
export const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

type Failure = { message: string; code?: string; context?: unknown }

// P0001은 데이터베이스 함수가 사용자에게 보여주려고 낸 한국어 메시지다.
export async function messageOf(error: Failure): Promise<string> {
  if (error.context instanceof Response) {
    const body = await error.context.json().catch(() => null)
    if (body?.error) return body.error
  }
  if (error.code === 'P0001') return error.message
  if (error.code === '23505') return '이미 등록되어 있습니다.'
  console.error(error)
  return '처리하지 못했습니다. 연결 상태를 확인하고 다시 시도하세요.'
}

export async function get<T>(query: PromiseLike<{ data: unknown; error: Failure | null }>): Promise<T> {
  const { data, error } = await query
  if (error) throw new Error(await messageOf(error))
  return data as T
}

export function useData<T>(load: () => Promise<T>, key = '') {
  const [state, setState] = useState<{ key: string; data?: T; error?: string }>({ key })
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let current = true
    load().then(
      (data) => current && setState({ key, data }),
      (e: Error) => current && setState({ key, error: e.message }),
    )
    return () => { current = false }
  }, [key, version])
  const reload = useCallback(() => setVersion((v) => v + 1), [])
  return { data: state.key === key ? state.data : undefined, error: state.key === key ? state.error : undefined, reload }
}
