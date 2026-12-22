import { createClient } from '@supabase/supabase-js'
import { Offline, Rejected, type Backend, type Query } from './types'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_KEY as string | undefined
if (!url || !key) throw new Error('VITE_SUPABASE_URL / VITE_SUPABASE_KEY غير مضبوطين، راجع docs/DEPLOY.md')
const sb = createClient(url, key)

function fail(e: { code?: string; message: string }): never {
  if (!e.code) throw new Offline()
  if (e.code === 'P0001' || e.code === '42501') throw new Rejected(e.message)
  if (e.code === 'PGRST301' || e.code === 'PGRST303') throw new Rejected('انتهت الجلسة، سجّل الدخول من جديد')
  console.error(e)
  throw new Rejected('تعذّر تنفيذ الطلب، راجع البيانات وحاول مرة أخرى')
}
const AUTH: Record<string, string> = {
  invalid_credentials: 'البريد أو الهاتف أو كلمة المرور غير صحيحة', email_not_confirmed: 'أكّد بريدك من الرسالة المرسلة إليك ثم سجّل الدخول',
  user_already_exists: 'يوجد حساب بهذه البيانات، سجّل الدخول', weak_password: 'كلمة المرور ضعيفة، 8 أحرف على الأقل', over_request_rate_limit: 'محاولات كثيرة، انتظر قليلًا'
}
const authFail = (e: { code?: string; status?: number }): never => { if (!e.status) throw new Offline(); throw new Rejected(AUTH[e.code ?? ''] ?? 'تعذّر تسجيل الدخول') }

/** People sign in with whichever they have: an email address or an Egyptian mobile number. */
const identity = (login: string) => {
  const v = login.trim().replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
  return v.includes('@') ? { email: v } : { phone: `+20${v.replace(/\D/g, '').replace(/^(0020|20)?0?/, '')}` }
}

async function one(table: string, q: Query, from: number, size: number): Promise<unknown[]> {
  let r = sb.from(table).select(q.columns ?? '*')
  for (const [k, v] of Object.entries(q.eq ?? {})) r = v === null ? r.is(k, null) : r.eq(k, v)
  for (const [k, v] of Object.entries(q.gte ?? {})) r = r.gte(k, v)
  for (const [k, v] of Object.entries(q.lte ?? {})) r = r.lte(k, v)
  for (const [k, v] of Object.entries(q.in ?? {})) r = r.in(k, v as string[])
  let o = r.range(from, from + size - 1)
  for (const s of [q.order ?? []].flat()) { const [c, d] = s.split('.'); o = o.order(c!, { ascending: d !== 'desc' }) }
  const { data, error } = await o
  if (error) fail(error)
  return data as unknown[]
}

export const backend: Backend = {
  kind: 'supabase',
  async read(table, q = {}) {
    // The API caps one answer at 1000 rows; longer lists are read page by page.
    const PAGE = 1000, limit = q.limit ?? 20_000, rows: unknown[] = []
    for (;;) {
      const want = Math.min(PAGE, limit - rows.length), page = await one(table, q, rows.length, want)
      rows.push(...page)
      if (page.length < want || rows.length >= limit) return rows as never
    }
  },
  async call(fn, args) {
    const { data, error } = await sb.rpc(fn, args)
    if (error) fail(error)
    return data as never
  },
  async session() {
    const { data, error } = await sb.auth.getSession()
    if (error && !error.status) throw new Offline()       // the token could not be renewed for lack of a connection; not a sign-out
    return data.session?.user.id ?? null
  },
  onSessionChange(cb) {
    // SIGNED_IN also fires whenever the tab regains focus: only a different person counts.
    // The callback runs outside the client's lock, or it would wait for itself.
    let who: string | null | undefined
    const { data } = sb.auth.onAuthStateChange((_, s) => { const id = s?.user.id ?? null; if (who !== undefined && who !== id) setTimeout(cb, 0); who = id })
    return () => data.subscription.unsubscribe()
  },
  async signIn(login, password) { const { error } = await sb.auth.signInWithPassword({ ...identity(login), password }); if (error) authFail(error) },
  async signUp(login, password) { const { data, error } = await sb.auth.signUp({ ...identity(login), password }); if (error) authFail(error); return !!data.session },
  async signOut() { await sb.auth.signOut({ scope: 'local' }) },
  async upload(file) {
    if (file.size > 5 * 1024 * 1024) throw new Rejected('حجم الملف أكبر من 5 ميجابايت')
    const uid = await this.session()
    const path = `${uid}/${crypto.randomUUID()}.${file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin'}`
    const { error } = await sb.storage.from('attachments').upload(path, file)
    if (error) throw new Rejected('تعذّر رفع الملف، المسموح صور أو PDF')
    return path
  },
  async fileUrl(path) {
    const { data, error } = await sb.storage.from('attachments').createSignedUrl(path, 300)
    if (error) throw new Rejected('تعذّر فتح المرفق')
    return data.signedUrl
  }
}
