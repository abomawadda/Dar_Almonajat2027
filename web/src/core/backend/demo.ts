// Demo: the production database, in the browser tab. Nothing is mocked — same migrations, same
// row-level security — so what a role can or cannot do here is what it can or cannot do live.
import shim from './shim.sql?raw'
import { PgRunner } from './pg'
import { seedDemo } from './demo-seed'
import { Rejected, type Backend } from './types'

const files = import.meta.glob<string>('../../../../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true })
const KEY = 'demo-user'
const listeners = new Set<() => void>()
const blobs = new Map<string, string>()
let accounts: Record<string, string> = {}

const ready = (async () => {
  const pg = await PgRunner.create(shim, Object.keys(files).sort().map((k) => files[k]!))
  accounts = await seedDemo(pg)
  return pg
})()
const uid = () => accounts[sessionStorage.getItem(KEY) ?? ''] ?? null
const become = (who: string | null) => { if (who) sessionStorage.setItem(KEY, who); else sessionStorage.removeItem(KEY); listeners.forEach((l) => l()) }

export const backend: Backend = {
  kind: 'demo',
  async read(t, q) { return (await ready).read(uid(), t, q) },
  async call(fn, args) { return (await ready).call(uid(), fn, args) },
  async session() { await ready; return uid() },
  onSessionChange(cb) { listeners.add(cb); return () => listeners.delete(cb) },
  async signIn(who) { await ready; if (!accounts[who]) throw new Rejected('اختر حسابًا تجريبيًا من القائمة'); become(who) },
  async signUp(login) {
    const pg = await ready
    const { rows } = await pg.db.query<{ id: string }>('insert into auth.users (email) values ($1) returning id', [login])
    accounts[login] = rows[0]!.id; become(login); return true
  },
  async signOut() { become(null) },
  async upload(file) { const path = `${uid()}/${crypto.randomUUID()}`; blobs.set(path, URL.createObjectURL(file)); return path },
  async fileUrl(path) { const u = blobs.get(path); if (!u) throw new Rejected('المرفق غير متاح في النسخة التجريبية'); return u }
}
