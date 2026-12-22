// Who can read and do what. These run the shipped migrations with row-level security on.
import { beforeAll, describe, expect, test } from 'vitest'
import { world, type World } from './db'

let w: World
beforeAll(async () => { w = await world() }, 60_000)

describe('the database is closed by default', () => {
  test('every table has RLS, and no client role can write any of them', async () => {
    const { rows } = await w.pg.db.query<{ t: string; rls: boolean; writable: boolean; anon: boolean }>(`
      select c.relname t, c.relrowsecurity rls,
        has_any_column_privilege('authenticated', c.oid, 'insert,update') or has_table_privilege('authenticated', c.oid, 'delete,truncate') writable,
        has_any_column_privilege('anon', c.oid, 'select,insert,update') or has_table_privilege('anon', c.oid, 'delete,truncate') anon
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'`)
    expect(rows.length).toBeGreaterThan(40)
    expect(rows.filter((r) => !r.rls || r.writable || r.anon)).toEqual([])
  })
  test('every table has a read policy (a table nobody can read is a bug)', async () => {
    const { rows } = await w.pg.db.query(`select relname from pg_class c where relnamespace = 'public'::regnamespace and relkind = 'r' and not exists (select 1 from pg_policy where polrelid = c.oid)`)
    expect(rows).toEqual([])
  })
  test('SECURITY DEFINER functions pin their search_path; views run as the caller', async () => {
    const f = await w.pg.db.query(`select proname from pg_proc where pronamespace in ('public'::regnamespace, 'app'::regnamespace) and prosecdef and not coalesce(proconfig::text like '%search_path=%', false)`)
    expect(f.rows).toEqual([])
    const v = await w.pg.db.query(`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'v' and not coalesce(reloptions::text like '%security_invoker=true%', false)`)
    expect(v.rows).toEqual([])
  })
  test('anonymous visitors can call only the public functions', async () => {
    const { rows } = await w.pg.db.query<{ n: string }>(`select proname n from pg_proc where pronamespace = 'public'::regnamespace and has_function_privilege('anon', oid, 'execute') order by 1`)
    expect(rows.map((r) => r.n)).toEqual(['book_visit', 'send_inquiry', 'site_info', 'submit_application', 'track_application', 'track_inquiry', 'verify_certificate'])
  })
  test('internal functions are out of reach', async () => {
    const { rows } = await w.pg.db.query<{ n: string }>(`select proname n from pg_proc where pronamespace = 'app'::regnamespace and has_function_privilege('authenticated', oid, 'execute') order by 1`)
    expect(rows.map((r) => r.n)).toEqual(['can', 'examined_students', 'gradable_exams', 'in_audience', 'my_conversations', 'my_guardian', 'my_role', 'my_student', 'my_teacher', 'today', 'visible_students'])
  })
})

describe('row visibility', () => {
  const names = async (uid: string) => (await w.as(uid).read('students', { order: 'full_name' })).map((s) => s.id).sort()
  test('each role sees exactly its students', async () => {
    expect(await names(w.id.admin)).toHaveLength(3)
    expect(await names(w.id.accountant)).toHaveLength(3)
    expect(await names(w.id.t1)).toEqual([w.S1, w.S3].sort())
    expect(await names(w.id.t2)).toEqual([w.S2])
    expect(await names(w.id.p1)).toEqual([w.S1, w.S3].sort())
    expect(await names(w.id.p2)).toEqual([w.S2])
    expect(await names(w.id.s1)).toEqual([w.S1])
    expect(await names(w.id.examiner)).toEqual([])
    expect(await names(w.id.nobody)).toEqual([])
  })
  test('an account without a profile reads nothing', async () => {
    for (const t of ['students', 'circle_overview', 'news', 'settings', 'invoices', 'notifications', 'profiles']) expect(await w.as(w.id.nobody).read(t)).toEqual([])
    expect(await w.as(w.id.nobody).call('me')).toBeNull()
  })
  test('teachers cannot see hardship discounts, salaries or the treasury', async () => {
    await w.as(w.id.accountant).call('set_billing', { p_student: w.S1, p_plan: null, p_discount: 50, p_reason: 'يتيم' })
    await w.as(w.id.accountant).call('set_salary', { p_teacher: w.T1, p_amount: 3000 })
    for (const t of ['student_billing', 'salaries', 'cash_entries', 'invoices']) expect(await w.as(w.id.t1).read(t)).toEqual([])
    expect(await w.as(w.id.accountant).read('student_billing')).toHaveLength(1)
  })
  test("teachers' phone numbers are not readable by families", async () => {
    await expect(w.as(w.id.p1).read('teachers', { columns: 'id, phone' })).rejects.toThrow(/permission denied/)
    await expect(w.as(w.id.p1).call('staff_directory')).rejects.toThrow('صلاحية')
  })
})

describe('write authorisation', () => {
  test.each([
    ['t1', 'record_payment', { p_invoice: null, p_amount: 1 }],
    ['p1', 'save_attendance', { p_date: '2026-01-01', p_marks: {} }],
    ['p1', 'add_behavior', { p_student: null, p_kind: 'positive', p_category: 'x', p_description: 'x' }],
    ['s1', 'grant_points', { p_student: null, p_delta: 5, p_reason: 'x' }],
    ['secretary', 'approve_application', { p_id: null, p_circle: null }],
    ['secretary', 'create_invite', { p_role: 'admin', p_name: 'x' }],
    ['supervisor', 'save_setting', { p_key: 'points', p_value: {} }],
    ['supervisor', 'close_day', { p_date: '2026-01-01', p_counted: 0 }],
    ['accountant', 'publish_news', { p_title: 'x', p_body: 'x' }],
    ['nobody', 'publish_news', { p_title: 'x', p_body: 'x' }]
  ] as const)('%s may not %s', async (who, fn, args) => {
    await expect(w.as(w.id[who]).call(fn, args)).rejects.toThrow('ليست لديك صلاحية')
  })
  test("a teacher cannot act on another teacher's student", async () => {
    const t = w.as(w.id.t2)
    await expect(t.call('grant_points', { p_student: w.S1, p_delta: 5, p_reason: 'x' })).rejects.toThrow('نطاقك')
    await expect(t.call('save_attendance', { p_date: w.today, p_marks: { [w.S1]: 'present' } })).rejects.toThrow('نطاقك')
    await expect(t.call('record_session', { p_session: w.id.nobody, p_student: w.S1, p_parts: [{ track: 'new', from: 1, to: 7, mastery: 'good' }] })).rejects.toThrow('نطاقك')
  })
})

describe('accounts', () => {
  test('an invitation works once', async () => {
    const code = await w.admin.call('create_invite', { p_role: 'supervisor', p_name: 'مشرف جديد' })
    const a = '00000000-0000-4000-8000-000000000071', b = '00000000-0000-4000-8000-000000000072'
    await w.pg.db.query(`insert into auth.users (id) values ($1), ($2)`, [a, b])
    expect(await w.as(a).call('claim_invite', { p_code: ` ${String(code).toLowerCase()} ` })).toMatchObject({ role: 'supervisor' })
    await expect(w.as(b).call('claim_invite', { p_code: code })).rejects.toThrow('رمز الدعوة')
    await expect(w.as(a).call('claim_invite', { p_code: code })).rejects.toThrow('مفعّل بالفعل')
  })
  test('deactivating an account cuts access immediately', async () => {
    await w.admin.call('set_profile_active', { p_id: w.id.supervisor, p_active: false })
    expect(await w.as(w.id.supervisor).read('students')).toEqual([])
    await expect(w.as(w.id.supervisor).call('publish_news', { p_title: 'x', p_body: 'x' })).rejects.toThrow('صلاحية')
    await w.admin.call('set_profile_active', { p_id: w.id.supervisor, p_active: true })
    await expect(w.admin.call('set_profile_active', { p_id: w.id.admin, p_active: false })).rejects.toThrow('حسابك')
  })
})
