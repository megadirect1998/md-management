// 로컬 Supabase(npx supabase start)에서만 실행한다. 테스트 계정을 만들고 지운다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { after, before, test } from 'node:test'
import { createClient } from '@supabase/supabase-js'

const env = JSON.parse(execFileSync('npx', ['supabase', 'status', '-o', 'json'], { stdio: ['ignore', 'pipe', 'ignore'] }))
const url = process.env.SUPABASE_URL ?? env.API_URL
const options = { auth: { persistSession: false, autoRefreshToken: false } }
const service = createClient(url, env.SERVICE_ROLE_KEY, options)
const run = Date.now()
const no = (n) => `${n}-${run}`
const mail = (n) => `${n}-${run}@example.com`
const noMail = (n) => `${no(n)}@employee.invalid`
const sql = (q) => execFileSync('psql', [env.DB_URL, '-v', 'ON_ERROR_STOP=1', '-qAtc', q])

async function login(email, password) {
  const c = createClient(url, env.ANON_KEY, options)
  const { data, error } = await c.auth.signInWithPassword({ email, password })
  assert.ifError(error)
  c.id = data.user.id
  return c
}
const create = (c, name) => c.functions.invoke('admin-users', {
  body: { action: 'create', name, employee_no: no(name), department: '', job_title: '대리', hired_on: '2020-01-01' },
})
const reject = async (query) => assert.ok((await query).error, '거부되어야 한다')

let admin, kim, lee, leePassword
const monday = new Date(Date.now() + 9 * 3600e3)
monday.setUTCDate(monday.getUTCDate() + 8 - (monday.getUTCDay() || 7))
const day = (n) => new Date(+monday + n * 864e5).toISOString().slice(0, 10)

before(async () => {
  const { data, error } = await service.auth.admin.createUser({ email: mail('admin'), password: 'admin-pass-1', email_confirm: true })
  assert.ifError(error)
  await service.from('employees').insert({ id: data.user.id, name: '관리자', email: mail('admin'), hired_on: '2020-01-01', is_admin: true, can_edit: true })
  admin = await login(mail('admin'), 'admin-pass-1')
  const made = await Promise.all(['kim', 'lee'].map((n) => create(admin, n)))
  made.forEach((m) => assert.ifError(m.error))
  leePassword = made[1].data.password
  ;[kim, lee] = await Promise.all(['kim', 'lee'].map((n, i) => login(noMail(n), made[i].data.password)))
})
after(() => {
  const ids = `select id from auth.users where email like '%-${run}@%'`
  sql(`${['leave_notices', 'leave_payouts', 'employee_wages', 'leave_requests'].map((t) => `delete from ${t} where employee_id in (${ids});`).join(' ')} delete from leave_adjustments where employee_id in (${ids});
    delete from employees where id in (${ids}); delete from auth.users where email like '%-${run}@%'`)
})

test('공개 회원가입은 막혀 있다', async () => {
  await reject(createClient(url, env.ANON_KEY, options).auth.signUp({ email: mail('x'), password: 'whatever-1' }))
})

test('직원은 자신의 자료만 보고 권한을 바꾸거나 직접 쓸 수 없다', async () => {
  const { data: id, error } = await lee.rpc('request_leave', { p_kind: 'am', p_start: day(0), p_end: day(0) })
  assert.ifError(error)
  assert.deepEqual((await kim.from('employees').select('id')).data, [{ id: kim.id }])
  assert.deepEqual((await kim.from('leave_requests').select('id')).data, [])
  assert.equal((await kim.rpc('leave_balances')).data.length, 1)
  await reject(lee.rpc('set_leave_status', { p_id: id, p_status: 'approved' }))
  await reject(kim.rpc('set_leave_status', { p_id: id, p_status: 'cancelled' }))
  await reject(kim.from('leave_requests').insert({ employee_id: kim.id, kind: 'am', start_date: day(0), end_date: day(0), days: 0.5, status: 'approved' }))
  await reject(kim.from('leave_adjustments').insert({ employee_id: kim.id, applies_on: day(0), days: 5, reason: 'x' }))
  await reject(kim.from('holidays').insert({ day: day(0), name: 'x' }))
  await kim.from('employees').update({ is_admin: true }).eq('id', kim.id)
  assert.equal((await service.from('employees').select('is_admin').eq('id', kim.id).single()).data.is_admin, false)
  assert.equal((await create(kim, 'evil')).error.context.status, 403)
  await reject(createClient(url, env.ANON_KEY, options).from('employees').select('id'))
})

test('급여, 촉진 기록, 목록은 관리자만 보고 수당은 본인 것만 본다', async () => {
  assert.ifError((await admin.from('employee_wages').upsert({ employee_id: kim.id, monthly: 3000000 })).error)
  assert.ifError((await admin.from('employee_wages').upsert({ employee_id: kim.id, monthly: 3100000 })).error)
  assert.ifError((await admin.from('leave_notices').insert({ employee_id: kim.id, year_end: day(0), step: 'urge' })).error)
  const pay = { applies_on: day(0), paid_on: day(0), days: 0.5, amount: 50000 }
  assert.ifError((await admin.from('leave_payouts').insert([kim, lee].map((c) => ({ employee_id: c.id, ...pay })))).error)
  for (const table of ['employee_wages', 'leave_notices', 'choices']) assert.deepEqual((await kim.from(table).select('*')).data, [], table)
  assert.deepEqual((await kim.from('leave_payouts').select('employee_id')).data, [{ employee_id: kim.id }])
  assert.equal((await admin.from('employee_wages').select('monthly').eq('employee_id', kim.id).single()).data.monthly, 3100000)
  await reject(kim.from('employee_wages').insert({ employee_id: lee.id, monthly: 1 }))
  await reject(kim.from('leave_payouts').insert({ employee_id: kim.id, ...pay }))
  await reject(kim.from('leave_kinds').insert({ name: 'x', days: 1, deducts: false }))
  await reject(kim.rpc('close_expired', { p_employee: kim.id, p_action: 'carry' }))
  await kim.from('leave_kinds').update({ deducts: false }).eq('id', 'full')
  await kim.from('leave_payouts').delete().eq('employee_id', kim.id)
  assert.equal((await admin.from('leave_kinds').select('deducts').eq('id', 'full').single()).data.deducts, true)
  assert.equal((await kim.from('leave_payouts').select('id')).data.length, 1)
  assert.ifError((await admin.from('leave_payouts').delete().in('employee_id', [kim.id, lee.id])).error)
})

test('등록한 직급이 저장되고 관리자가 바꿀 수 있다', async () => {
  const title = async () => (await kim.from('employees').select('job_title').single()).data.job_title
  assert.equal(await title(), '대리')
  assert.ifError((await admin.from('employees').update({ job_title: '과장' }).eq('id', kim.id)).error)
  assert.equal(await title(), '과장')
})

test('동시에 같은 날을 신청하면 하나만 접수된다', async () => {
  const all = await Promise.all(Array.from({ length: 5 }, () =>
    kim.rpc('request_leave', { p_kind: 'full', p_start: day(7), p_end: day(7) })))
  assert.equal(all.filter((r) => !r.error).length, 1)
})

test('관리자는 승인, 사유 있는 반려, 승인 취소, 조정을 한다', async () => {
  const ask = async (n) => {
    const r = await kim.rpc('request_leave', { p_kind: 'am', p_start: day(n), p_end: day(n) })
    assert.ifError(r.error)
    return r.data
  }
  const set = (p_id, p_status, p_note = '') => admin.rpc('set_leave_status', { p_id, p_status, p_note })
  const [a, b] = [await ask(14), await ask(15)]
  assert.ifError((await set(a, 'approved')).error)
  await reject(set(a, 'approved'))
  await reject(kim.rpc('set_leave_status', { p_id: a, p_status: 'cancelled' }))
  await reject(set(b, 'rejected'))
  assert.ifError((await set(b, 'rejected', '업무 일정')).error)
  assert.ifError((await set(a, 'cancelled')).error)
  assert.ifError((await admin.from('leave_adjustments').insert({ employee_id: kim.id, applies_on: day(0), days: -1.5, reason: '도입 전 사용' })).error)
  const { data } = await kim.rpc('leave_balances', { p_on: day(0) })
  assert.equal(data[0].adjusted, -1.5)
})

test('자신의 관리자 권한은 해제할 수 없다', async () => {
  await reject(admin.from('employees').update({ is_admin: false, can_edit: false }).eq('id', admin.id))
  await reject(admin.from('employees').update({ can_edit: false }).eq('id', admin.id))
})

test('관리자는 모두 보지만 아무것도 바꾸지 못한다', async () => {
  const asked = await kim.rpc('request_leave', { p_kind: 'am', p_start: day(16), p_end: day(16) })
  assert.ifError(asked.error)
  await reject(admin.from('employees').update({ can_edit: true }).eq('id', lee.id))
  assert.ifError((await admin.from('employees').update({ is_admin: true }).eq('id', lee.id)).error)
  assert.ifError((await admin.from('employee_wages').upsert({ employee_id: kim.id, monthly: 3100000 })).error)
  try {
    for (const table of ['employees', 'leave_requests', 'employee_wages', 'choices', 'holidays']) {
      const [a, b] = await Promise.all([admin, lee].map((c) => c.from(table).select('*', { count: 'exact', head: true })))
      assert.ok(a.count > 0 && a.count === b.count, table)
    }
    await reject(lee.rpc('set_leave_status', { p_id: asked.data, p_status: 'approved' }))
    await reject(lee.rpc('set_leave_status', { p_id: asked.data, p_status: 'rejected', p_note: 'x' }))
    await reject(lee.rpc('close_expired', { p_employee: kim.id, p_action: 'carry' }))
    await reject(lee.from('employee_wages').insert({ employee_id: lee.id, monthly: 1 }))
    await reject(lee.from('leave_adjustments').insert({ employee_id: lee.id, applies_on: day(0), days: 5, reason: 'x' }))
    await reject(lee.from('leave_payouts').insert({ employee_id: kim.id, applies_on: day(0), paid_on: day(0), days: 0.5, amount: 1 }))
    await reject(lee.from('leave_notices').insert({ employee_id: kim.id, year_end: day(1), step: 'urge' }))
    await reject(lee.from('holidays').insert({ day: day(0), name: 'x' }))
    await reject(lee.from('events').insert({ title: 'x', start_date: day(0), end_date: day(0) }))
    await reject(lee.from('leave_kinds').insert({ name: 'x', days: 1, deducts: false }))
    await reject(lee.from('choices').insert({ kind: 'department', name: 'x' }))
    // 수정과 삭제는 오류 없이 0건이 되므로 바뀐 행이 없는지 본다.
    for (const q of [lee.from('employees').update({ can_edit: true }).eq('id', lee.id), lee.from('employees').update({ name: 'x' }).eq('id', kim.id),
      lee.from('employee_wages').update({ monthly: 1 }).eq('employee_id', kim.id), lee.from('employee_wages').delete().eq('employee_id', kim.id),
      lee.from('leave_kinds').update({ active: false }).eq('id', 'am'), lee.from('choices').delete().eq('kind', 'department'),
      lee.from('holidays').delete().gte('day', '2000-01-01')]) assert.deepEqual((await q.select()).data, [])
    for (const body of [{ action: 'reset', id: kim.id }, { action: 'set_no', id: kim.id, employee_no: no('x') }]) {
      assert.equal((await lee.functions.invoke('admin-users', { body })).error.context.status, 403)
    }
    assert.equal((await create(lee, 'evil')).error.context.status, 403)
    const own = await lee.rpc('request_leave', { p_kind: 'am', p_start: day(16), p_end: day(16) })
    assert.ifError(own.error)
    assert.ifError((await lee.rpc('set_leave_status', { p_id: own.data, p_status: 'cancelled' })).error)
  } finally {
    await admin.from('employees').update({ is_admin: false }).eq('id', lee.id)
  }
})

test('회사 행사는 최고관리자가 넣고 고치고 지우며, 관리자는 보기만, 직원은 보지 못한다', async () => {
  await reject(admin.from('events').insert({ title: '거꾸로', start_date: day(1), end_date: day(0) }))
  assert.ifError((await admin.from('events').insert({ title: `워크숍-${run}`, start_date: day(0), end_date: day(1) })).error)
  const { data: [made] } = await admin.from('events').select('*').eq('title', `워크숍-${run}`)
  try {
    const find = async (c) => (await c.from('events').select('id').eq('id', made.id)).data.length
    assert.equal(await find(kim), 0)
    await admin.from('employees').update({ is_admin: true }).eq('id', lee.id)
    assert.equal(await find(lee), 1)
    assert.deepEqual((await lee.from('events').update({ title: 'x' }).eq('id', made.id).select()).data, [])
    assert.deepEqual((await lee.from('events').delete().eq('id', made.id).select()).data, [])
    assert.equal((await admin.from('events').update({ title: `수련회-${run}` }).eq('id', made.id).select()).data.length, 1)
  } finally {
    await admin.from('employees').update({ is_admin: false }).eq('id', lee.id)
    assert.equal((await admin.from('events').delete().eq('id', made.id).select()).data.length, 1)
  }
})

test('중복 사번은 알리고, 비밀번호를 재발급하면 이전 것은 쓸 수 없다', async () => {
  assert.equal((await create(admin, 'kim')).error.context.status, 409)
  const { data, error } = await admin.functions.invoke('admin-users', { body: { action: 'reset', id: lee.id } })
  assert.ifError(error)
  await login(noMail('lee'), data.password)
  await assert.rejects(login(noMail('lee'), leePassword))
})

test('사번을 넣으면 이메일 대신 사번으로 로그인하고, 쓰는 사번은 넣을 수 없다', async () => {
  const set = (c, employee_no) => c.functions.invoke('admin-users', { body: { action: 'set_no', id: admin.id, employee_no } })
  assert.equal((await set(admin, no('KIM'))).error.context.status, 409)
  assert.equal((await set(admin, 'a@b')).error.context.status, 400)
  assert.equal((await set(kim, no('boss'))).error.context.status, 403)
  await reject(admin.from('employees').update({ employee_no: no('boss') }).eq('id', admin.id))
  assert.ifError((await set(admin, no('Boss'))).error)
  await login(noMail('boss'), 'admin-pass-1')
  await assert.rejects(login(mail('admin'), 'admin-pass-1'))
})

test('퇴사 처리하면 남아 있는 로그인으로 조회와 신청을 할 수 없다', async () => {
  assert.ifError((await admin.from('employees').update({ active: false }).eq('id', lee.id)).error)
  assert.deepEqual((await lee.from('leave_requests').select('id')).data, [])
  await reject(lee.rpc('request_leave', { p_kind: 'full', p_start: day(21), p_end: day(21) }))
})
