import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-region',
}
// 로그인 서버는 이메일만 받으므로 사번을 내부용 주소로 바꾼다. src/lib.ts의 loginEmail과 같아야 한다.
const loginEmail = (no: string) => `${no.toLowerCase()}@employee.invalid`
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors })

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
})

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  try {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '')
    const { data: { user } } = await db.auth.getUser(token)
    if (!user) return json({ error: '다시 로그인하세요.' }, 401)
    const { data: caller } = await db.from('employees').select('can_edit, active').eq('id', user.id).maybeSingle()
    if (!caller?.can_edit || !caller.active) return json({ error: '최고관리자만 할 수 있습니다.' }, 403)

    const body = await req.json()
    const password = crypto.randomUUID().replaceAll('-', '').slice(0, 12)

    if (body.action === 'reset') {
      const { data, error } = await db.from('employees').update({ must_change_password: true })
        .eq('id', body.id).select('id').maybeSingle()
      if (error || !data) return json({ error: '직원을 찾을 수 없습니다.' }, 404)
      const reset = await db.auth.admin.updateUserById(data.id, { password })
      if (reset.error) throw reset.error
      return json({ password })
    }

    const employee_no = String(body.employee_no ?? '').trim()
    if (!/^[A-Za-z0-9-]{1,20}$/.test(employee_no)) {
      return json({ error: '사번은 영문, 숫자, 하이픈(-)으로 20자까지 입력하세요.' }, 400)
    }
    const taken = () => json({ error: '이미 등록된 사번입니다.' }, 409)

    if (body.action === 'set_no') {
      const { data: before } = await db.from('employees').select('employee_no').eq('id', body.id).maybeSingle()
      if (!before) return json({ error: '직원을 찾을 수 없습니다.' }, 404)
      const { error } = await db.from('employees').update({ employee_no }).eq('id', body.id)
      if (error?.code === '23505') return taken()
      if (error) throw error
      const changed = await db.auth.admin.updateUserById(body.id, { email: loginEmail(employee_no), email_confirm: true })
      if (changed.error) {
        await db.from('employees').update(before).eq('id', body.id)
        throw changed.error
      }
      return json({})
    }

    if (body.action === 'create') {
      const { name, department, job_title, hired_on, is_admin, can_edit } = body
      if (!String(name ?? '').trim() || !hired_on) {
        return json({ error: '이름, 사번, 입사일을 입력하세요.' }, 400)
      }
      const created = await db.auth.admin.createUser({ email: loginEmail(employee_no), password, email_confirm: true })
      if (created.error) {
        if (created.error.code === 'email_exists') return taken()
        throw created.error
      }
      const { error } = await db.from('employees').insert({
        id: created.data.user.id, name: name.trim(), employee_no, department: department ?? '',
        job_title: job_title ?? '', hired_on, is_admin: !!is_admin, can_edit: !!can_edit,
      })
      if (error) {
        await db.auth.admin.deleteUser(created.data.user.id)
        throw error
      }
      return json({ password })
    }
    return json({ error: '알 수 없는 요청입니다.' }, 400)
  } catch (e) {
    console.error(e)
    return json({ error: '처리하지 못했습니다. 잠시 후 다시 시도하세요.' }, 500)
  }
})
