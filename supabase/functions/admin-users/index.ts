import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-region',
}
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
    const { data: caller } = await db.from('employees').select('is_admin, active').eq('id', user.id).maybeSingle()
    if (!caller?.is_admin || !caller.active) return json({ error: '관리자만 할 수 있습니다.' }, 403)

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

    if (body.action === 'create') {
      const { name, department, job_title, hired_on, is_admin } = body
      const email = String(body.email ?? '').trim().toLowerCase()
      if (!String(name ?? '').trim() || !email || !hired_on) {
        return json({ error: '이름, 이메일, 입사일을 입력하세요.' }, 400)
      }
      const created = await db.auth.admin.createUser({ email, password, email_confirm: true })
      if (created.error) {
        if (created.error.code === 'email_exists') return json({ error: '이미 등록된 이메일입니다.' }, 409)
        if (created.error.code === 'validation_failed') return json({ error: '이메일 형식을 확인하세요.' }, 400)
        throw created.error
      }
      const { error } = await db.from('employees').insert({
        id: created.data.user.id, name: name.trim(), email, department: department ?? '',
        job_title: job_title ?? '', hired_on, is_admin: !!is_admin,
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
