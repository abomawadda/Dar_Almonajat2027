import { readFileSync, readdirSync } from 'node:fs'
import { PgRunner } from '../src/core/backend/pg'
import type { Query } from '../src/core/backend/types'

const dir = new URL('../../supabase/migrations/', import.meta.url)
const shim = readFileSync(new URL('../src/core/backend/shim.sql', import.meta.url), 'utf8')
export const migrations = readdirSync(dir).sort().map((f) => readFileSync(new URL(f, dir), 'utf8'))
export const freshDb = () => PgRunner.create(shim, migrations)

/** A small academy: two teachers with a circle each, three students, and one account per role. */
export async function world() {
  const pg = await freshDb()
  const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const id = {
    admin: u(1), supervisor: u(2), accountant: u(3), secretary: u(4), t1: u(11), t2: u(12), examiner: u(13),
    p1: u(21), p2: u(22), s1: u(31), nobody: u(99)
  }
  await pg.db.query(`insert into auth.users (id) select unnest($1::uuid[])`, [Object.values(id)])
  const sql = async (q: string, p: unknown[] = []) => Object.values((await pg.db.query<Record<string, unknown>>(q, p)).rows[0] ?? {})[0]
  const claim = (uid: string, code: unknown) => pg.call(uid, 'claim_invite', { p_code: code })
  await claim(id.admin, await sql(`select app.first_admin_invite('المدير')`))
  const as = (uid: string | null) => ({
    call: <T = any>(fn: string, args?: Record<string, unknown>) => pg.call<T>(uid, fn, args),
    read: <T = any>(t: string, q?: Query) => pg.read<T>(uid, t, q)
  })
  const admin = as(id.admin)
  for (const r of ['supervisor', 'accountant', 'secretary'] as const) await claim(id[r], await admin.call('create_invite', { p_role: r, p_name: r }))
  const teacher = (n: string) => admin.call<string>('save_teacher', { p_id: null, p_name: n, p_phone: null, p_specialization: null })
  const T1 = await teacher('الشيخ سعد'), T2 = await teacher('الشيخ علي'), TX = await teacher('ممتحن خارجي')
  await claim(id.t1, await admin.call('create_invite', { p_role: 'teacher', p_link: T1 }))
  await claim(id.t2, await admin.call('create_invite', { p_role: 'teacher', p_link: T2 }))
  await claim(id.examiner, await admin.call('create_invite', { p_role: 'examiner', p_link: TX }))
  const circle = (n: string, t: string, cap = 15) =>
    admin.call<string>('save_circle', { p_id: null, p_name: n, p_level: 'مبتدئ', p_teacher: t, p_capacity: cap })
  const C1 = await circle('حلقة أ', T1), C2 = await circle('حلقة ب', T2, 1)
  const student = (n: string, g: string, ph: string, c: string, juz = 0) =>
    admin.call<string>('add_student', { p_name: n, p_birth: '2015-01-01', p_gender: 'male', p_guardian_name: g, p_guardian_phone: ph, p_circle: c, p_juz: juz })
  const S1 = await student('محمد طارق', 'طارق علي', '01012345678', C1)
  const S2 = await student('زياد ناصر', 'ناصر عمر', '01112345678', C2, 2)
  const S3 = await student('عمر طارق', 'طارق علي', '+20 101 234 5678', C1, 1)
  const guardianOf = async (s: string) => (await admin.read('students', { eq: { id: s } }))[0].guardian_id as string
  const G1 = await guardianOf(S1), G2 = await guardianOf(S2)
  await claim(id.p1, await admin.call('create_invite', { p_role: 'parent', p_link: G1 }))
  await claim(id.p2, await admin.call('create_invite', { p_role: 'parent', p_link: G2 }))
  await claim(id.s1, await admin.call('create_invite', { p_role: 'student', p_link: S1 }))
  const today = (await sql(`select app.today()::text`)) as string
  const day = (n: number) => new Date(Date.parse(today) + n * 864e5).toISOString().slice(0, 10)
  return { pg, sql, id, as, anon: as(null), admin, T1, T2, TX, C1, C2, S1, S2, S3, G1, G2, today, day }
}
export type World = Awaited<ReturnType<typeof world>>
