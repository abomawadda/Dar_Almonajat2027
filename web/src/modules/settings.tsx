import { useState } from 'react'
import { backend } from '@/core/backend'
import { useCommand, useFn, useMe, useRead } from '@/core/data'
import { dateTime, shortDate } from '@/core/format'
import type { Teacher } from '@/core/models'
import { discard, useOutbox } from '@/core/outbox'
import { Action, FieldInput, Page, Section, Show, Tabs, Tag, clean, initial, useTab, type FieldSpec, type Values } from '@/ui'
import { Invite, InviteCode } from './students'

type T = 'account' | 'staff' | 'rules' | 'site' | 'audit'
const ROLES: Record<string, string> = { admin: 'مدير الدار', supervisor: 'مشرف تعليمي', accountant: 'محاسب', secretary: 'سكرتارية', examiner: 'لجنة اختبار', teacher: 'محفّظ', student: 'طالب', parent: 'ولي أمر' }
export function Settings() {
  const me = useMe(), [tab] = useTab<T>('account'), admin = me.can('academy.manage')
  return <Page title="الإعدادات">{admin && <Tabs<T> first="account" items={[['account', 'حسابي'], ['staff', 'العاملون والحسابات'], ['rules', 'النقاط والقواعد'], ['site', 'الصفحة العامة'], ['audit', 'سجل التدقيق']]} />}
    {tab === 'account' || !admin ? <Account /> : tab === 'staff' ? <Staff /> : tab === 'rules' ? <Rules /> : tab === 'site' ? <Site /> : <Audit />}</Page>
}

function Account() {
  const me = useMe(), box = useOutbox()
  return <><Section title="حسابي"><div className="row justify-between"><span>{me.full_name}</span><Tag tone="leaf">{me.role_label}</Tag></div><div className="row justify-between"><span className="text-soft">الخروج من هذا الجهاز</span><button className="btn btn-line btn-sm" onClick={() => { if (!box.length || confirm('توجد عمليات لم تُرسل بعد. تبقى محفوظة وتُرسل عند دخولك مجددًا من هذا الجهاز. هل تريد الخروج؟')) void backend.signOut() }}>تسجيل الخروج</button></div></Section>
    {box.length > 0 && <Section title="بانتظار الإرسال">{box.map((i) => <div key={i.id} className="row flex-wrap"><span className="flex-1">{i.label}<span className="block text-sm text-soft">{dateTime(i.at)}</span>{i.error && <span className="block text-rose">لم يُقبل: {i.error}</span>}</span>{i.error && <button className="btn btn-bad btn-sm" onClick={() => discard(i.id)}>حذف</button>}</div>)}</Section>}</>
}

interface Profile { id: string; role: string; full_name: string; teacher_id: string | null; active: boolean }
function Staff() {
  const me = useMe(), { run, busy } = useCommand(), t = useFn<Teacher[]>('staff_directory'), p = useRead<Profile>('profiles', { order: ['role', 'full_name'] }), { rows: inv } = useRead<{ code: string; role: string; full_name: string; phone: string | null; expires_at: string }>('invites', { eq: { claimed_at: null }, order: 'created_at.desc', limit: 50 })
  const [code, setCode] = useState<{ code: string; name: string; phone?: string | null } | null>(null)
  const fields = (x?: Teacher): FieldSpec[] => [{ name: 'name', label: 'الاسم', required: true, value: x?.full_name }, { name: 'phone', label: 'الهاتف', type: 'tel', value: x?.phone }, { name: 'specialization', label: 'التخصص', value: x?.specialization }, { name: 'active', label: 'على رأس العمل', type: 'check', value: x?.active ?? true }]
  const args = (id: string | null) => (v: Values) => ({ p_id: id, p_name: v.name, p_phone: v.phone, p_specialization: v.specialization, p_active: v.active })
  return <><Section title="المحفّظون" action={<Action button="إضافة محفّظ" cls="btn btn-text btn-sm" title="محفّظ جديد" fn="save_teacher" done="أُضيف المحفّظ" fields={fields()} args={args(null)} />}><Show q={t} empty={!t.data?.length && 'أضف المحفّظين ثم أنشئ الحلقات من شاشة «الجدول».'}>{t.data?.map((x) => <div key={x.id} className="row flex-wrap"><span className="min-w-44 flex-1"><b className="font-semibold">{x.full_name}</b>{!x.active && <> <Tag>متوقف</Tag></>}<span className="block text-sm text-soft">{x.specialization}</span></span><Action button="تعديل" cls="btn btn-text btn-sm" title={x.full_name} fn="save_teacher" done="حُفظت البيانات" fields={fields(x)} args={args(x.id)} />{p.rows.some((y) => y.teacher_id === x.id) ? <Tag tone="leaf">له حساب</Tag> : <><Invite role="teacher" link={x.id} name={x.full_name} phone={x.phone} label="دعوة كمحفّظ" /><Invite role="examiner" link={x.id} name={x.full_name} phone={x.phone} label="كلجنة" /></>}</div>)}</Show></Section>
    <Section title="الحسابات" action={<Action button="دعوة إداري" cls="btn btn-text btn-sm" title="دعوة إداري" submit="إنشاء الدعوة" fn="create_invite" done="أُنشئت الدعوة" fields={[{ name: 'name', label: 'الاسم', required: true }, { name: 'role', label: 'الدور', type: 'select', required: true, options: ['supervisor', 'secretary', 'accountant', 'admin'].map((r) => [r, ROLES[r]!]) }]} args={(v) => ({ p_role: v.role, p_name: v.name })} after={(c) => setCode({ code: c, name: '' })} />}><Show q={p}>{p.rows.map((x) => <div key={x.id} className="row flex-wrap"><b className="min-w-40 flex-1 font-semibold">{x.full_name}</b><span className="text-sm text-soft">{ROLES[x.role]}</span>{x.id === me.id ? <Tag>أنت</Tag> : <button className={`btn btn-sm ${x.active ? 'btn-bad' : 'btn-line'}`} disabled={busy} onClick={() => run('set_profile_active', { p_id: x.id, p_active: !x.active }, x.active ? 'أُوقف الحساب' : 'فُعّل الحساب')}>{x.active ? 'إيقاف' : 'تفعيل'}</button>}</div>)}</Show></Section>
    {inv.length > 0 && <Section title="دعوات لم تُستخدم">{inv.map((i) => <button key={i.code} className="row w-full text-start" onClick={() => setCode({ code: i.code, name: i.full_name, phone: i.phone })}><span className="flex-1">{i.full_name} <span className="text-sm text-soft">{ROLES[i.role]}</span></span><bdi className="num">{i.code}</bdi><span className="text-sm text-soft">حتى {shortDate(i.expires_at)}</span></button>)}</Section>}
    {code && <InviteCode {...code} onClose={() => setCode(null)} />}</>
}

function SettingForm({ k, fields, pack }: { k: string; fields: FieldSpec[]; pack: (v: Values) => unknown }) {
  const { run, busy } = useCommand(), [v, setV] = useState(() => initial(fields))
  return <form className="sheet space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); void run('save_setting', { p_key: k, p_value: pack(clean(fields, v)) }, 'حُفظت الإعدادات') }}><div className="grid gap-4 sm:grid-cols-2">{fields.map((f) => <div key={f.name} className={f.type === 'textarea' ? 'sm:col-span-2' : ''}><FieldInput f={f} v={v[f.name]} set={(x) => setV((o) => ({ ...o, [f.name]: x }))} /></div>)}</div><button className="btn btn-main" disabled={busy}>حفظ</button></form>
}
const useSettings = () => { const q = useRead<{ key: string; value: any }>('settings'); return { ...q, get: (k: string) => q.rows.find((r) => r.key === k)?.value } }
const n = (name: string, label: string, value: number, hint?: string): FieldSpec => ({ name, label, type: 'number', min: -100, max: 500, required: true, value, hint })
function Rules() {
  const s = useSettings(), p = s.get('points'), r = s.get('rules')
  return <Show q={s}>{p && r && <><Section bare title="النقاط"><SettingForm k="points" fields={[n('e', 'تسميع ممتاز', p.hifz.excellent), n('g', 'تسميع جيد', p.hifz.good), n('a', 'تسميع متوسط', p.hifz.average), n('w', 'تسميع ضعيف', p.hifz.weak), n('juz', 'إتمام جزء', p.juz), n('repeat', 'جديد لم يُقبل', p.repeat), n('present', 'حضور', p.attendance.present), n('late', 'تأخر', p.attendance.late), n('absent', 'غياب بلا عذر', p.attendance.absent), n('pass', 'اجتياز اختبار', p.exam.pass), n('distinction', 'اجتياز بـ90% فأكثر', p.exam.distinction)]} pack={(v) => ({ hifz: { excellent: v.e, good: v.g, average: v.a, weak: v.w }, juz: v.juz, repeat: v.repeat, attendance: { ...p.attendance, present: v.present, late: v.late, absent: v.absent }, exam: { pass: v.pass, distinction: v.distinction } })} /></Section>
    <Section bare title="القواعد"><SettingForm k="rules" fields={[n('absence_streak', 'التنبيه بعد غياب متتالٍ (حصص)', r.absence_streak), n('late_grace_minutes', 'يُعد متأخرًا بعد (دقائق)', r.late_grace_minutes, 'عند مسح البطاقة.'), n('invoice_due_day', 'يوم استحقاق الرسوم في الشهر', r.invoice_due_day, 'من 1 إلى 28.')]} pack={(v) => v} /></Section></>}</Show>
}
function Site() {
  const s = useSettings(), v = s.get('site')
  return <Show q={s}>{v && <SettingForm k="site" fields={[{ name: 'name', label: 'اسم الدار', required: true, value: v.name }, { name: 'tagline', label: 'العبارة التعريفية', value: v.tagline }, { name: 'about', label: 'نبذة', type: 'textarea', value: v.about }, { name: 'programs', label: 'البرامج', type: 'textarea', value: v.programs.map((p: { name: string; time: string }) => `${p.name} | ${p.time}`).join('\n'), hint: 'كل برنامج في سطر: الاسم | الموعد' }, { name: 'phone', label: 'الهاتف', type: 'tel', value: v.phone }, { name: 'whatsapp', label: 'واتساب', type: 'tel', value: v.whatsapp }, { name: 'address', label: 'العنوان', value: v.address }, { name: 'hours', label: 'مواعيد العمل', value: v.hours }]} pack={(x) => ({ ...Object.fromEntries(Object.entries(x).map(([k, y]) => [k, y ?? ''])), programs: String(x.programs ?? '').split('\n').filter((l) => l.trim()).map((l) => { const [name, time] = l.split('|'); return { name: name!.trim(), time: (time ?? '').trim() } }) })} />}</Show>
}

const ENTITY: Record<string, string> = { students: 'طالب', guardians: 'ولي أمر', teachers: 'محفّظ', circles: 'حلقة', profiles: 'حساب', settings: 'إعدادات', hifz_progress: 'خطة حفظ', recitations: 'تسميع', exams: 'اختبار', certificates: 'شهادة', applications: 'طلب التحاق', student_billing: 'رسوم طالب', fee_plans: 'خطة رسوم', invoices: 'فاتورة', payments: 'إيصال', expenses: 'مصروف', donations: 'تبرع', salaries: 'راتب أساسي', payslips: 'راتب شهر', cash_closings: 'إقفال خزينة', rewards: 'جائزة', redemptions: 'طلب جائزة' }
function Audit() {
  const [e, setE] = useState(''), q = useRead<{ id: number; at: string; actor_name: string | null; action: string; entity: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null }>('audit_log', { ...(e ? { eq: { entity: e } } : {}), order: 'id.desc', limit: 200 })
  const show = (o: Record<string, unknown> | null) => o && Object.entries(o).filter(([k]) => k !== 'id').map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join('\n')
  return <><select className="input w-auto" aria-label="النوع" value={e} onChange={(x) => setE(x.target.value)}><option value="">كل السجلات</option>{Object.entries(ENTITY).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
    <Section><Show q={q} empty={!q.rows.length && 'لا توجد سجلات.'}>{q.rows.map((r) => <details key={r.id} className="border-t px-4 py-2.5 first:border-0"><summary className="cursor-pointer">{{ insert: 'إضافة', update: 'تعديل', delete: 'حذف' }[r.action]} {ENTITY[r.entity] ?? r.entity} <span className="text-sm text-soft">{r.actor_name ?? 'النظام أو زائر'}، {dateTime(r.at)}</span></summary><div className="mt-2 grid gap-3 text-sm sm:grid-cols-2" dir="ltr">{r.before && <pre className="overflow-x-auto whitespace-pre-wrap rounded bg-rose-soft p-2">{show(r.before)}</pre>}{r.after && <pre className="overflow-x-auto whitespace-pre-wrap rounded bg-leaf-soft p-2">{show(r.after)}</pre>}</div></details>)}</Show></Section></>
}
