export type Step = 'urge' | 'plan' | 'assign'
export type Task = { label: string; note: string; step: Step; due: boolean }

const plus = (iso: string, days: number) => new Date(Date.parse(iso) + days * 864e5).toISOString().slice(0, 10)

/** 연차 사용 촉진(근로기준법 제61조)에서 오늘 할 일. 촉구는 시작일부터 10일 안, 직원의 계획 제출도 10일 안. */
export function noticeTask(b: { remaining: number; urge_from: string; assign_by: string },
  done: Partial<Record<Step, string>>, now: string): Task | null {
  if (done.assign) return { label: '지정통보 완료', note: `통보 ${done.assign}`, step: 'assign', due: false }
  if (b.remaining <= 0 || (!done.urge && now < b.urge_from)) return null
  if (done.plan) return { label: '계획서 받음', note: `제출 ${done.plan}`, step: 'plan', due: false }
  if (!done.urge) {
    const by = plus(b.urge_from, 9)
    return now <= by ? { label: '촉구서 보낼 차례', note: `${by}까지`, step: 'urge', due: true }
      : { label: '촉구 기한 지남', note: `기한 ${by}`, step: 'urge', due: false }
  }
  const wait = plus(done.urge, 10)
  if (now <= wait) return { label: '계획서 기다리는 중', note: `${wait}까지`, step: 'plan', due: false }
  return now <= b.assign_by ? { label: '지정통보서 보낼 차례', note: `${b.assign_by}까지`, step: 'assign', due: true }
    : { label: '지정 기한 지남', note: `기한 ${b.assign_by}`, step: 'assign', due: false }
}

/** 하루 통상임금. 데이터베이스의 daily_wage와 같아야 한다. */
export const dailyWage = (monthly: number) => Math.trunc((monthly / 209) * 8)
