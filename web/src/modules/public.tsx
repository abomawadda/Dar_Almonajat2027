// What people see before they have an account.
import { useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
import { backend } from '@/core/backend'
import { useAuth, useCommand, useFn } from '@/core/data'
import { addDays, date, dateTime, today, whatsapp } from '@/core/format'
import { APPLICATION, INQUIRY, LEVELS } from '@/core/models'
import { JUZ } from '@/domain/quran'
import { FieldInput, Khatma, StatusTag, Tabs, Tag, clean, initial, toast, useTab, type FieldSpec, type Values } from '@/ui'
import { INQUIRY_TYPES, PURPOSES } from './office'

interface Site { name: string; tagline: string; about: string; programs: { name: string; time: string }[]; address: string; phone: string; whatsapp: string; hours: string }
function Shell({ title, sub, children }: { title?: string; sub?: ReactNode; children: ReactNode }) {
  const { state } = useAuth()
  useEffect(() => { document.title = title ? `${title} | دار المناجاة` : 'دار المناجاة لتحفيظ القرآن الكريم' }, [title])
  return <div className="flex min-h-dvh flex-col"><header className="bg-cover text-white"><div className="mx-auto flex max-w-5xl items-center gap-5 px-5 py-3"><Link to="/welcome" className="font-head text-lg font-semibold">دار المناجاة</Link><nav className="ms-auto flex items-center gap-4 text-sm font-semibold"><Link className="hidden hover:underline sm:inline" to="/track">متابعة طلب</Link><Link className="hidden hover:underline sm:inline" to="/contact">تواصل معنا</Link><Link className="rounded-md border border-white/40 px-3 py-1.5 hover:bg-cover-2" to={state === 'in' ? '/' : '/login'}>{state === 'in' ? 'لوحتي' : 'دخول'}</Link></nav></div></header>
    <main className="flex-1">{title ? <div className="mx-auto max-w-2xl px-5 py-8"><h1>{title}</h1>{sub && <p className="mb-5 mt-1 text-soft">{sub}</p>}<div className="mt-5">{children}</div></div> : children}</main>
    <footer className="mx-auto flex w-full max-w-5xl flex-wrap gap-x-5 gap-y-1 px-5 py-6 text-sm text-soft"><Link to="/apply">طلب التحاق</Link><Link to="/visit">حجز زيارة</Link><Link to="/track">متابعة طلب</Link><Link to="/contact">تواصل معنا</Link><Link to="/verify">التحقق من شهادة</Link></footer></div>
}

export function Welcome() {
  const { data: s } = useFn<Site>('site_info')
  return <Shell>
    <section className="bg-cover text-white"><div className="mx-auto max-w-5xl px-5 pb-12 pt-10 sm:pt-16">
      <p className="font-quran text-3xl leading-loose text-[#cfe3db] sm:text-4xl">وَلَقَدْ يَسَّرْنَا الْقُرْآنَ لِلذِّكْرِ</p>
      <h1 className="mt-4 max-w-2xl text-3xl font-semibold leading-snug sm:text-5xl sm:leading-snug">{s?.tagline || 'حفظٌ متقن، ومراجعةٌ لا تنقطع'}</h1><p className="mt-4 max-w-xl text-lg text-[#cfe3db]">{s?.about}</p>
      <div className="mt-7 flex flex-wrap gap-3"><Link to="/apply" className="btn bg-saffron px-6 text-ink hover:bg-[#f0b330]">قدّم طلب التحاق</Link><Link to="/visit" className="btn border-white/40 hover:bg-cover-2">احجز زيارة</Link></div>
      <KhatmaStory /></div></section>
    <section className="mx-auto grid max-w-5xl gap-10 px-5 py-12 md:grid-cols-2"><div><h2 className="mb-3 text-xl">كيف يسير الطالب</h2><dl className="space-y-4">{[['الجديد', 'مقدار يومي يناسب الطالب، ولا يُقبل إلا متقنًا.'], ['الماضي القريب', 'ما حُفظ في الأسابيع الأخيرة يُسمَّع في كل حصة حتى يثبت.'], ['الماضي البعيد', 'الأجزاء القديمة تعود بالدور، والأضعف أولًا.']].map(([a, b]) => <div key={a}><dt className="font-head font-semibold">{a}</dt><dd className="text-soft">{b}</dd></div>)}</dl></div>
      <div>{!!s?.programs?.length && <><h2 className="mb-3 text-xl">البرامج والمواعيد</h2><div className="sheet">{s.programs.map((p) => <div key={p.name} className="row justify-between"><b className="font-semibold">{p.name}</b><span className="text-sm text-soft">{p.time}</span></div>)}</div></>}
        <div className="mt-5 space-y-1 text-soft">{s?.address && <p>{s.address}</p>}{s?.hours && <p>{s.hours}</p>}{s?.phone && <p><a className="text-leaf underline" dir="ltr" href={`tel:${s.phone}`}>{s.phone}</a></p>}{s?.whatsapp && <p><a className="text-leaf underline" target="_blank" rel="noreferrer" href={whatsapp(s.whatsapp, 'السلام عليكم')}>راسلنا على واتساب</a></p>}</div></div></section>
  </Shell>
}
/** The strip fills from juz 30 backwards, the way most children memorise. Drag to see what each stage means. */
function KhatmaStory() {
  const [n, setN] = useState(6)
  const f = n ? JUZ[30 - n]!.from : 0
  return <div className="mt-12"><div className="[--color-leaf:var(--color-saffron)]"><Khatma memorized={n ? `{[${f},6237)}` : '{}'} height="4rem" title={`${n} من 30 جزءًا`} /></div><label className="mt-4 flex flex-wrap items-center gap-4"><span className="font-head">{n === 30 ? 'ختم القرآن الكريم' : n === 0 ? 'البداية' : `${n} من ثلاثين جزءًا`}</span><input type="range" min={0} max={30} value={n} onChange={(e) => setN(+e.target.value)} className="min-w-52 flex-1 accent-saffron" aria-label="عدد الأجزاء المحفوظة" /></label></div>
}

/** A public form: fields → function → what to show afterwards. */
function PublicForm({ fields, submit, fn, args, children }: { fields: FieldSpec[]; submit: string; fn: string; args: (v: Values) => Record<string, unknown>; children: (r: any) => ReactNode }) {
  const { run, busy } = useCommand(), [v, setV] = useState(() => initial(fields)), [r, setR] = useState<{ value: any } | null>(null)
  if (r) return <div className="sheet p-6 text-center" role="status">{children(r.value)}</div>
  return <form className="sheet space-y-4 p-5" onSubmit={async (e) => { e.preventDefault(); const x = await run(fn, args(clean(fields, v)), 'تم الإرسال'); if (x) setR(x) }}>{fields.map((f) => <FieldInput key={f.name} f={f} v={v[f.name]} set={(x) => setV((o) => ({ ...o, [f.name]: x }))} />)}<button className="btn btn-main w-full" disabled={busy}>{busy ? 'جارٍ الإرسال…' : submit}</button></form>
}
const Code = ({ code, note }: { code: string; note: string }) => <><h2>وصلنا طلبك</h2><p className="mt-3 text-soft">رمز المتابعة</p><p className="num my-2 font-head text-3xl font-semibold tracking-widest" dir="ltr">{code}</p><p className="text-soft">{note}</p><Link className="btn btn-line mt-4" to="/track">متابعة الطلب</Link></>
const phone: FieldSpec = { name: 'phone', label: 'رقم الهاتف', type: 'tel', required: true, placeholder: '01012345678' }

export const Apply = () => <Shell title="طلب التحاق" sub="يستغرق دقيقتين. نراجع الطلب ونتواصل معك لتحديد مقابلة."><PublicForm submit="إرسال الطلب" fn="submit_application" args={(p) => ({ p })} fields={[
  { name: 'full_name', label: 'اسم الطالب ثلاثيًا على الأقل', required: true }, { name: 'birth_date', label: 'تاريخ الميلاد', type: 'date', required: true, max: addDays(today(), -365 * 3) }, { name: 'gender', label: 'النوع', type: 'select', required: true, options: [['male', 'ذكر'], ['female', 'أنثى']] }, { name: 'national_id', label: 'الرقم القومي' }, { name: 'school_stage', label: 'المرحلة الدراسية', type: 'select', placeholder: 'غير محددة', options: ['قبل المدرسة', 'الابتدائية', 'الإعدادية', 'الثانوية', 'جامعي أو أكبر'] },
  { name: 'enroll_type', label: 'البرنامج', type: 'select', required: true, value: 'quran', options: [['quran', 'تحفيظ قرآن'], ['nursery', 'حضانة'], ['both', 'تحفيظ وحضانة']] }, { name: 'level', label: 'المستوى', type: 'select', required: true, options: LEVELS, value: LEVELS[0] }, { name: 'juz_count', label: 'عدد الأجزاء المحفوظة', type: 'number', min: 0, max: 30, value: 0, required: true },
  { name: 'guardian_name', label: 'اسم ولي الأمر', required: true }, { name: 'relation', label: 'صلة القرابة', type: 'select', required: true, value: 'الأب', options: ['الأب', 'الأم', 'الجد', 'العم', 'الخال', 'الطالب نفسه', 'أخرى'] }, phone, { name: 'email', label: 'البريد الإلكتروني', type: 'email' }, { name: 'notes', label: 'ملاحظات أو أوقات مفضلة', type: 'textarea' }]}>{(code) => <Code code={code} note="احتفظ به مع رقم هاتفك لمتابعة حالة الطلب." />}</PublicForm></Shell>

export const Visit = () => <Shell title="حجز زيارة" sub="نؤكد الموعد باتصال هاتفي."><PublicForm submit="حجز الزيارة" fn="book_visit" args={(v) => ({ p_name: v.name, p_phone: v.phone, p_purpose: v.purpose, p_date: v.date, p_slot: v.slot, p_note: v.note })} fields={[{ name: 'name', label: 'الاسم', required: true }, phone, { name: 'purpose', label: 'الغرض', type: 'select', required: true, options: PURPOSES }, { name: 'date', label: 'اليوم', type: 'date', required: true, min: today(), max: addDays(today(), 90) }, { name: 'slot', label: 'الوقت', type: 'select', required: true, options: ['9:00 – 11:00 صباحًا', '11:00 – 1:00 ظهرًا', '4:00 – 6:00 مساءً', '6:00 – 8:00 مساءً'] }, { name: 'note', label: 'ملاحظة' }]}>{() => <><h2>وصلنا طلب الزيارة</h2><p className="mt-2 text-soft">سنتصل بك لتأكيد الموعد.</p></>}</PublicForm></Shell>

export const Contact = () => <Shell title="تواصل معنا" sub="استفسار أو شكوى أو اقتراح، ونرد عليك برمز المتابعة."><PublicForm submit="إرسال" fn="send_inquiry" args={(v) => ({ p_type: v.type, p_name: v.name, p_phone: v.phone, p_message: v.message })} fields={[{ name: 'type', label: 'النوع', type: 'select', required: true, value: 'inquiry', options: Object.entries(INQUIRY_TYPES) }, { name: 'name', label: 'الاسم', required: true }, phone, { name: 'message', label: 'الرسالة', type: 'textarea', required: true }]}>{(code) => <Code code={code} note="تجد ردّنا في صفحة المتابعة بهذا الرمز ورقم هاتفك." />}</PublicForm></Shell>

export function Track() {
  const [tab] = useTab<'application' | 'inquiry'>('application'), [code, setCode] = useState(''), [last, setLast] = useState(''), [r, setR] = useState<any>(undefined), [busy, setBusy] = useState(false), app = tab === 'application'
  useEffect(() => setR(undefined), [tab])
  const go = async () => { setBusy(true); try { setR(await backend.call(app ? 'track_application' : 'track_inquiry', { [app ? 'p_code' : 'p_ref']: code, p_last4: last })) } catch (e) { toast((e as Error).message, 'bad') } finally { setBusy(false) } }
  return <Shell title="متابعة طلب"><Tabs first="application" items={[['application', 'طلب التحاق'], ['inquiry', 'استفسار أو شكوى']]} />
    <form className="sheet mt-4 grid gap-4 p-5 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void go() }}><label className="field"><span>رمز المتابعة</span><input className="input" dir="ltr" required value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} /></label><label className="field"><span>آخر 4 أرقام من الهاتف</span><input className="input" dir="ltr" inputMode="numeric" required maxLength={4} value={last} onChange={(e) => setLast(e.target.value)} /></label><button className="btn btn-main sm:col-span-2" disabled={busy}>عرض الحالة</button></form>
    {r === null && <p className="mt-4 text-rose" role="alert">لا يوجد طلب بهذه البيانات. راجع الرمز وآخر أربعة أرقام من الهاتف المسجّل.</p>}
    {r && <div className="sheet mt-4 space-y-2 p-5" role="status"><div className="flex justify-between"><b className="font-semibold">{app ? `طلب ${r.name}` : INQUIRY_TYPES[r.type]}</b><StatusTag of={app ? APPLICATION : INQUIRY} value={r.status} /></div><p className="text-sm text-soft">أُرسل {date(r.created_at)}</p>{r.status === 'interview' && r.interview_at && <p>موعد المقابلة: <b>{dateTime(r.interview_at)}</b></p>}{r.reason && <p>{r.reason}</p>}{r.replies?.map((x: { text: string; at: string }, i: number) => <p key={i} className="border-s-4 border-leaf ps-3">{x.text}<span className="block text-sm text-soft">{dateTime(x.at)}</span></p>)}</div>}</Shell>
}

export function Verify() {
  const { code } = useParams(), go = useNavigate(), [v, setV] = useState(code ?? ''), q = useFn<{ serial: string; student: string; type: string; grade: string | null; issued_on: string; valid: boolean }>('verify_certificate', { p_code: code ?? '' }, { enabled: !!code }), c = q.data
  return <Shell title="التحقق من شهادة"><form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (v.trim()) go(`/verify/${encodeURIComponent(v.trim().toUpperCase())}`) }}><input className="input" dir="ltr" placeholder="رمز التحقق" aria-label="رمز التحقق" value={v} onChange={(e) => setV(e.target.value)} /><button className="btn btn-main">تحقق</button></form>
    {q.loading && <p className="mt-5 text-soft">جارٍ التحقق…</p>}{q.error && <p className="mt-5 text-rose">{q.error}</p>}{code && !q.loading && !q.error && !c && <p className="mt-5 text-rose" role="alert">لا توجد شهادة بهذا الرمز.</p>}
    {c && <div className="sheet mt-5 p-6 text-center" role="status"><Tag tone={c.valid ? 'leaf' : 'rose'}>{c.valid ? 'شهادة صحيحة' : 'شهادة ملغاة'}</Tag><p className="mt-3 font-quran text-3xl font-bold leading-relaxed">{c.student}</p><p className="mt-1">{c.type}{c.grade && `، بتقدير ${c.grade}`}</p><p className="mt-2 text-sm text-soft">{date(c.issued_on)}، <bdi>{c.serial}</bdi></p></div>}</Shell>
}

// ── Sign in / join ──────────────────────────────────────────────────────────
const DEMO: [string, string, string][] = [['admin', 'مدير الدار', 'كل شيء'], ['supervisor', 'مشرف تعليمي', 'الحلقات والاختبارات'], ['teacher', 'محفّظ', 'حلقة الإتقان'], ['parent', 'ولي أمر', 'محمد وعبد الرحمن'], ['student', 'طالب', 'محمد طارق'], ['accountant', 'محاسب', 'المالية'], ['secretary', 'سكرتارية', 'القبول والاستقبال'], ['examiner', 'لجنة اختبار', 'رصد الدرجات']]
function Credentials({ submit, onSubmit, busy, fresh }: { submit: string; onSubmit: (l: string, p: string) => void; busy: boolean; fresh?: boolean }) {
  const [l, setL] = useState(''), [p, setP] = useState('')
  return <form className="sheet space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); onSubmit(l, p) }}><label className="field"><span>البريد الإلكتروني أو رقم الهاتف</span><input className="input" dir="ltr" autoComplete="username" required value={l} onChange={(e) => setL(e.target.value)} /></label><label className="field"><span>كلمة المرور</span><input className="input" dir="ltr" type="password" autoComplete={fresh ? 'new-password' : 'current-password'} minLength={fresh ? 8 : undefined} required value={p} onChange={(e) => setP(e.target.value)} />{fresh && <small>8 أحرف على الأقل.</small>}</label><button className="btn btn-main w-full" disabled={busy}>{busy ? 'لحظة…' : submit}</button></form>
}
export function Login() {
  const a = useAuth(), [busy, setBusy] = useState(false)
  if (a.state === 'in') return <Navigate to="/" replace />
  if (a.state === 'unlinked') return <Navigate to="/join" replace />
  const go = async (l: string, p: string) => { setBusy(true); try { await backend.signIn(l, p) } catch (e) { toast((e as Error).message, 'bad') } finally { setBusy(false) } }
  return <Shell title="تسجيل الدخول" sub={backend.kind === 'demo' ? 'نسخة تجريبية ببيانات غير حقيقية. اختر الدور الذي تريد رؤيته، وتعود البيانات لأصلها عند إعادة فتح الصفحة.' : undefined}>
    {backend.kind === 'demo' ? <div className="grid gap-2 sm:grid-cols-2">{DEMO.map(([k, t, d]) => <button key={k} className="sheet p-4 text-start hover:border-leaf" disabled={busy} onClick={() => go(k, '')}><b className="font-head font-semibold">{t}</b><span className="block text-sm text-soft">{d}</span></button>)}</div> : <Credentials submit="دخول" busy={busy} onSubmit={go} />}
    <p className="mt-4 text-soft">لديك رمز دعوة من الدار؟ <Link className="font-semibold text-leaf underline" to="/join">فعّل حسابك</Link></p></Shell>
}
/** Invitation → account → profile. Survives a detour through e-mail confirmation. */
export function Join() {
  const a = useAuth(), [params] = useSearchParams(), [code, setCode] = useState(params.get('code') ?? localStorage.getItem('invite') ?? ''), [busy, setBusy] = useState(false), [mail, setMail] = useState(false)
  useEffect(() => { if (code) localStorage.setItem('invite', code) }, [code])
  if (a.state === 'in' && !busy) return <Navigate to="/" replace />
  const claim = async () => { await backend.call('claim_invite', { p_code: code }); localStorage.removeItem('invite'); a.reload(); toast('فُعّل حسابك') }
  const guard = async (f: () => Promise<void>) => { setBusy(true); try { await f() } catch (e) { toast((e as Error).message, 'bad') } finally { setBusy(false) } }
  const field = <label className="field mb-4"><span>رمز الدعوة</span><input className="input text-center font-head text-xl tracking-widest" dir="ltr" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().trim())} /></label>
  if (mail) return <Shell title="أكّد بريدك"><p>أرسلنا رسالة تأكيد إلى بريدك. افتح الرابط فيها ثم سجّل الدخول، ورمز الدعوة محفوظ على هذا الجهاز.</p><Link className="btn btn-main mt-4" to="/login">تسجيل الدخول</Link></Shell>
  if (a.state === 'unlinked') return <Shell title="تفعيل الحساب" sub="حسابك جاهز وينقصه رمز الدعوة من إدارة الدار.">{field}<div className="flex gap-2"><button className="btn btn-main flex-1" disabled={busy || !code} onClick={() => guard(claim)}>تفعيل</button><button className="btn btn-line" onClick={() => backend.signOut()}>خروج</button></div></Shell>
  return <Shell title="تفعيل الحساب" sub="اختر بريدًا أو رقم هاتف وكلمة مرور تدخل بهما لاحقًا.">{field}<Credentials fresh submit="إنشاء الحساب وتفعيله" busy={busy || !code} onSubmit={(l, p) => guard(async () => { if (await backend.signUp(l, p)) await claim(); else setMail(true) })} /><p className="mt-4 text-soft">أنشأت حسابًا من قبل؟ <Link className="font-semibold text-leaf underline" to="/login">سجّل الدخول</Link></p></Shell>
}
