import { BookOpenCheck, Download, IdCard, Send, Upload, UserPlus } from 'lucide-react'
import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { downloadCsv, parseCsv } from '@/core/csv'
import { useCommand, useFn, useMe, useRead } from '@/core/data'
import { age, addDays, date, day, dateTime, firstName, num, pct, shortDate, students as studentsCount, today, whatsapp } from '@/core/format'
import { ATTENDANCE, BEHAVIOR, BEHAVIOR_CATEGORIES, MASTERY_TONE, STUDENT_STATUS, type Attendance, type Behavior, type Certificate, type Circle, type ExamEntry, type Exam, type Guardian, type LedgerEntry, type Recitation, type Student } from '@/core/models'
import { TRACKS, forecast, type ProgressRow, type ReviewRow, type StudentReport } from '@/domain/hifz'
import { PAGES, SURAHS, covered, parseRanges, size } from '@/domain/quran'
import { Action, Choice, Drawer, Empty, Figures, Khatma, Page, Section, Show, StatusTag, Tabs, Tag, portionText, search, toast, useRoster, useTab, type FieldSpec } from '@/ui'

const circleOptions = (cs: Circle[], keep?: string | null): [string, string][] => cs.filter((c) => c.active || c.id === keep).map((c) => [c.id, `${c.name} (${c.students_count}/${c.capacity})`])
const GENDER: [string, string][] = [['male', 'ذكر'], ['female', 'أنثى']]

export function Students() {
  const me = useMe()
  const [q, setQ] = useState(''), [circle, setCircle] = useState(''), [active, setActive] = useState<'active' | 'all'>('active')
  const r = useRoster(active === 'active')
  const { rows: prog } = useRead<ProgressRow>('hifz_progress')
  const { rows: guardians } = useRead<Guardian>('guardians', {}, me.can('students.all'))
  const byId = new Map(prog.map((p) => [p.student_id, p])), g = new Map(guardians.map((x) => [x.id, x]))
  const list = r.students.filter((s) => (!circle || s.circle_id === circle) && search(q, s.full_name, g.get(s.guardian_id)?.full_name, g.get(s.guardian_id)?.phone))
  const [importing, setImporting] = useState(false)
  return <Page title="الطلاب" sub={studentsCount(list.length)} actions={<>
    {me.can('students.all') && <button className="btn btn-line" onClick={() => downloadCsv('الطلاب', [['الاسم', 'الميلاد', 'النوع', 'الحلقة', 'ولي الأمر', 'الهاتف', 'الأجزاء', 'الآيات', 'الحالة'], ...list.map((s) => [s.full_name, s.birth_date, s.gender === 'male' ? 'ذكر' : 'أنثى', r.circle(s.circle_id)?.name, g.get(s.guardian_id)?.full_name, g.get(s.guardian_id)?.phone, byId.get(s.id)?.juz_done, byId.get(s.id)?.total_ayahs, STUDENT_STATUS[s.status]?.[0]])])}><Download />تصدير</button>}
    {me.can('students.manage') && <><button className="btn btn-line" onClick={() => setImporting(true)}><Upload />استيراد</button>
      <Action button="إضافة طالب" cls="btn btn-main" icon={<UserPlus />} title="إضافة طالب" fn="add_student" done="أُضيف الطالب" fields={[
        { name: 'name', label: 'الاسم الكامل', required: true }, { name: 'birth', label: 'تاريخ الميلاد', type: 'date', max: today() }, { name: 'gender', label: 'النوع', type: 'select', options: GENDER, value: 'male', required: true },
        { name: 'circle', label: 'الحلقة', type: 'select', options: circleOptions(r.circles), required: true }, { name: 'juz', label: 'الأجزاء المحفوظة قبل الالتحاق', type: 'number', min: 0, max: 30, value: 0, required: true },
        { name: 'guardian_name', label: 'اسم ولي الأمر', required: true }, { name: 'guardian_phone', label: 'هاتف ولي الأمر', type: 'tel', required: true, placeholder: '01012345678', hint: 'إن كان الهاتف مسجّلًا يُربط الطالب بنفس ولي الأمر.' }, { name: 'medical', label: 'ملاحظات صحية', type: 'textarea' }]} /></>}
  </>}>
    <div className="flex flex-wrap gap-2"><input type="search" className="input max-w-sm flex-1" placeholder="ابحث بالاسم أو الهاتف" aria-label="بحث" value={q} onChange={(e) => setQ(e.target.value)} />
      {r.circles.length > 1 && <select className="input w-auto" aria-label="الحلقة" value={circle} onChange={(e) => setCircle(e.target.value)}><option value="">كل الحلقات</option>{r.circles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
      {me.can('students.all') && <Choice label="الحالة" value={active} onChange={setActive} options={[['active', 'المنتظمون'], ['all', 'الكل']]} />}</div>
    <Section><Show q={r} empty={!list.length && (q ? 'لا يوجد طالب بهذا الاسم.' : 'لا يوجد طلاب بعد. أضف طالبًا أو اقبل طلب التحاق.')}>
      {list.map((s) => { const p = byId.get(s.id); return <Link key={s.id} to={`/students/${s.id}`} className="row flex-wrap sm:flex-nowrap">
        <span className="min-w-48 flex-1"><b className="font-semibold">{s.full_name}</b><span className="block text-sm text-soft">{r.circle(s.circle_id)?.name ?? 'بلا حلقة'}{s.status !== 'active' && <> <StatusTag of={STUDENT_STATUS} value={s.status} /></>}</span></span>
        <span className="w-full sm:w-72"><Khatma memorized={p?.memorized} lastNew={p?.last_new} /></span><span className="num w-16 text-sm text-soft">{p?.juz_done ?? 0} جزء</span></Link> })}
    </Show></Section>
    {importing && <Import circles={r.circles} onClose={() => setImporting(false)} />}
  </Page>
}

const COLS = ['اسم الطالب', 'تاريخ الميلاد', 'النوع', 'الحلقة', 'اسم ولي الأمر', 'هاتف ولي الأمر', 'الأجزاء المحفوظة']
function Import({ circles, onClose }: { circles: Circle[]; onClose: () => void }) {
  const { run, busy } = useCommand()
  const [rows, setRows] = useState<{ data: Record<string, string>; bad: string }[] | null>(null)
  const read = async (f: File) => {
    const [head, ...body] = parseCsv(await f.text())
    const at = COLS.map((c) => head?.indexOf(c) ?? -1)
    if ([0, 3, 5].some((i) => at[i]! < 0)) return toast('الملف لا يحتوي على الأعمدة المطلوبة: الاسم والحلقة والهاتف', 'bad')
    setRows(body.map((r) => {
      const v = at.map((i) => (i < 0 ? '' : r[i] ?? '')) as [string, string, string, string, string, string, string]
      const dm = v[1].match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/), birth = dm ? `${dm[3]}-${dm[2]!.padStart(2, '0')}-${dm[1]!.padStart(2, '0')}` : v[1]
      const phone = /^1[0125]\d{8}$/.test(v[5]) ? `0${v[5]}` : v[5] // Excel drops the leading zero
      const bad = [v[0].split(/\s+/).length < 2 && 'الاسم غير كامل', !circles.some((c) => c.name === v[3]) && `حلقة غير موجودة: ${v[3] || '—'}`, !/01[0125]\d{8}$|201[0125]\d{8}$/.test(phone.replace(/\D/g, '')) && 'هاتف غير صحيح', birth && !/^\d{4}-\d\d-\d\d$/.test(birth) && 'التاريخ يوم/شهر/سنة'].filter(Boolean).join('، ')
      return { data: { name: v[0], birth, gender: v[2] === 'أنثى' ? 'female' : 'male', circle: v[3], guardian: v[4], phone, juz: v[6] }, bad }
    }))
  }
  const good = rows?.filter((r) => !r.bad) ?? []
  return <Drawer title="استيراد الطلاب من Excel" onClose={onClose} footer={rows && <button className="btn btn-main flex-1" disabled={busy || !good.length} onClick={async () => { if (await run('import_students', { p_rows: good.map((r) => r.data) }, `أُضيف ${studentsCount(good.length)}`)) onClose() }}>استيراد {studentsCount(good.length)}</button>}>
    <ol className="mb-4 list-inside list-decimal space-y-1"><li>نزّل النموذج واملأه في Excel. <button className="btn btn-text btn-sm" onClick={() => downloadCsv('نموذج-الطلاب', [COLS])}>تنزيل النموذج</button></li><li>احفظه بصيغة CSV UTF-8 ثم اختره هنا.</li></ol>
    <input type="file" accept=".csv,text/csv" className="input" aria-label="ملف الطلاب" onChange={(e) => e.target.files?.[0] && void read(e.target.files[0])} />
    {rows && <div className="sheet mt-4">{rows.map((r, i) => <div key={i} className="row justify-between"><span>{r.data.name || `الصف ${i + 2}`}</span>{r.bad ? <Tag tone="rose">{r.bad}</Tag> : <Tag tone="leaf">{r.data.circle}</Tag>}</div>)}</div>}
  </Drawer>
}

// ── Profile ─────────────────────────────────────────────────────────────────
type T = 'hifz' | 'attendance' | 'behavior' | 'results'
export function StudentProfile() {
  const { id } = useParams(), me = useMe(), [tab] = useTab<T>('hifz')
  const s = useRead<Student>('students', { eq: { id: id! } }), x = s.rows[0]
  const { rows: circles } = useRead<Circle>('circle_overview')
  const { rows: [g] } = useRead<Guardian>('guardians', { eq: { id: x?.guardian_id ?? '' } }, !!x)
  const [card, setCard] = useState(false)
  if (!x) return <Page title="ملف الطالب"><Show q={s} empty={!s.loading && !s.error && 'الطالب غير موجود ضمن نطاقك.'}>{null}</Show></Page>
  const c = circles.find((k) => k.id === x.circle_id)
  return <Page title={x.full_name} sub={<>{c ? `${c.name} مع ${c.teacher_name}` : 'بلا حلقة'}{x.birth_date && `، ${age(x.birth_date)} سنة`} {x.status !== 'active' && <StatusTag of={STUDENT_STATUS} value={x.status} />}</>} actions={<>
    <Link className="btn btn-line" to={`/reports/${x.id}`}>التقرير الشهري</Link>
    <button className="btn btn-line" onClick={() => setCard(true)}><IdCard />البطاقة</button>
    {me.can('students.manage') && <Action button="تعديل" title="بيانات الطالب" fn="update_student" done="حُفظت البيانات" args={(v) => ({ p_id: x.id, p_name: v.name, p_birth: v.birth, p_gender: v.gender, p_circle: v.circle, p_status: v.status, p_medical: v.medical })} fields={[
      { name: 'name', label: 'الاسم الكامل', required: true, value: x.full_name }, { name: 'birth', label: 'تاريخ الميلاد', type: 'date', value: x.birth_date }, { name: 'gender', label: 'النوع', type: 'select', options: GENDER, value: x.gender, required: true },
      { name: 'circle', label: 'الحلقة', type: 'select', options: circleOptions(circles, x.circle_id), value: x.circle_id }, { name: 'status', label: 'الحالة', type: 'select', required: true, value: x.status, options: Object.entries(STUDENT_STATUS).map(([k, [t]]) => [k, t]) }, { name: 'medical', label: 'ملاحظات صحية', type: 'textarea', value: x.medical_notes }]} />}
    {me.can('hifz.record') && x.status === 'active' && <Link className="btn btn-main" to={`/recite/${x.id}`}><BookOpenCheck />تسميع</Link>}</>}>
    {g && me.role !== 'parent' && me.role !== 'student' && <div className="sheet"><div className="row flex-wrap"><span className="flex-1"><span className="text-sm text-soft">ولي الأمر</span><b className="block font-semibold">{g.full_name}</b></span><a className="btn btn-text btn-sm num" dir="ltr" href={`tel:${g.phone}`}>{g.phone}</a>
      {me.can('students.manage') && <><Action button="تعديل" cls="btn btn-text btn-sm" title="بيانات ولي الأمر" fn="update_guardian" done="حُفظت البيانات" args={(v) => ({ p_id: g.id, p_name: v.name, p_phone: v.phone, p_relation: v.relation })} fields={[{ name: 'name', label: 'الاسم', required: true, value: g.full_name }, { name: 'phone', label: 'الهاتف', type: 'tel', required: true, value: g.phone }, { name: 'relation', label: 'صلة القرابة', value: g.relation }]} /><Invite role="parent" link={g.id} name={g.full_name} phone={g.phone} label="دعوة ولي الأمر" /><Invite role="student" link={x.id} name={x.full_name} phone={g.phone} label="دعوة الطالب" /></>}
    </div>{x.medical_notes && <p className="row text-rose">{x.medical_notes}</p>}</div>}
    <Tabs<T> first="hifz" items={[['hifz', 'الحفظ'], ['attendance', 'الحضور'], ['behavior', 'السلوك والنقاط'], ['results', 'الاختبارات والشهادات']]} />
    {tab === 'hifz' && <Hifz s={x} />}{tab === 'attendance' && <AttendanceTab id={x.id} />}{tab === 'behavior' && <BehaviorTab s={x} />}{tab === 'results' && <Results id={x.id} />}
    {card && <Card s={x} circle={c?.name} onClose={() => setCard(false)} />}
  </Page>
}

/** Creates an invitation and hands over the link, ready for WhatsApp. */
export function Invite({ role, link, name, phone, label: text, cls = 'btn btn-text btn-sm' }: { role: string; link: string; name: string; phone?: string | null; label: string; cls?: string }) {
  const { run, busy } = useCommand(), [code, setCode] = useState<string | null>(null)
  return <><button className={cls} disabled={busy} onClick={async () => { const r = await run<string>('create_invite', { p_role: role, p_link: link }, 'أُنشئت الدعوة'); if (r?.value) setCode(r.value) }}><Send />{text}</button>
    {code && <InviteCode code={code} name={name} phone={phone} onClose={() => setCode(null)} />}</>
}
export function InviteCode({ code, name, phone, onClose }: { code: string; name: string; phone?: string | null; onClose: () => void }) {
  const url = `${location.origin}/join?code=${code}`, text = `السلام عليكم ${name}،\nهذه دعوتكم لتفعيل حسابكم في منظومة دار المناجاة:\n${url}`
  return <Drawer title={`دعوة ${name}`} onClose={onClose}><p className="text-soft">الدعوة صالحة 30 يومًا ولحساب واحد. من يملك الرابط يستطيع تفعيل الحساب، فأرسله لصاحبه فقط.</p>
    <p className="num my-5 text-center font-head text-3xl font-semibold tracking-widest" dir="ltr">{code}</p>
    <div className="grid gap-2">{phone && <a className="btn btn-main" target="_blank" rel="noreferrer" href={whatsapp(phone, text)}>إرسال عبر واتساب</a>}<button className="btn btn-line" onClick={() => navigator.clipboard.writeText(text).then(() => toast('نُسخت الدعوة'), () => toast('تعذّر النسخ، انسخ الرمز يدويًا', 'bad'))}>نسخ نص الدعوة</button></div></Drawer>
}

function Card({ s, circle, onClose }: { s: Student; circle?: string; onClose: () => void }) {
  const [src, setSrc] = useState('')
  useEffect(() => { void QRCode.toDataURL(s.qr_token, { width: 480, margin: 1, color: { dark: '#0f3d35' } }).then(setSrc) }, [s.qr_token])
  return <Drawer title="بطاقة الحضور" onClose={onClose} footer={<button className="btn btn-main flex-1" onClick={() => print()}>طباعة</button>}>
    <div className="print mx-auto w-72 overflow-hidden rounded-xl border bg-white text-center"><p className="bg-cover py-3 font-head font-semibold text-white">دار المناجاة</p>{src && <img src={src} alt="رمز الحضور" className="mx-auto my-4 size-44" />}<p className="font-head font-semibold">{s.full_name}</p><p className="pb-4 text-soft">{circle}</p></div></Drawer>
}

function Hifz({ s }: { s: Student }) {
  const me = useMe()
  const { rows: [p], loading, error } = useRead<ProgressRow>('hifz_progress', { eq: { student_id: s.id } })
  const { rows: rv } = useRead<ReviewRow>('juz_reviews', { eq: { student_id: s.id } })
  const { rows: rec } = useRead<Recitation>('recitations', { eq: { student_id: s.id, voided_at: null }, order: ['date.desc', 'created_at.desc'], limit: 120 })
  const { data: rep } = useFn<StudentReport[]>('report_students', { p_from: addDays(today(), -29), p_to: today() })
  const [map, setMap] = useState<'juz' | 'pages' | 'surahs'>('juz')
  if (!p) return <Show q={{ loading, error }} empty={!loading && !error && 'لا توجد خطة حفظ.'}>{null}</Show>
  const r = rep?.find((x) => x.student_id === s.id), end = r && forecast(p.total_ayahs, r.new_ayahs, today()), set = parseRanges(p.memorized), weak = rv.filter((x) => x.weak).map((x) => x.juz)
  const sessions = [...Map.groupBy(rec, (x) => x.session_id).values()]
  const tone = (share: number) => (share > 0.999 ? 'bg-leaf text-white' : share > 0 ? 'bg-[#9cc7ba]' : 'bg-[#dfe8e4] text-soft')
  const plan: FieldSpec[] = [{ name: 'direction', label: 'اتجاه الحفظ', type: 'select', required: true, value: p.direction, options: [['backward', 'من الناس إلى البقرة'], ['forward', 'من الفاتحة إلى الناس']] },
    { name: 'daily_new', label: 'مقدار الجديد في الحصة (آية)', type: 'number', min: 1, max: 300, required: true, value: p.daily_new }, { name: 'near_window', label: 'مدى الماضي القريب (آية)', type: 'number', min: 10, max: 2000, required: true, value: p.near_window },
    { name: 'max_mistakes', label: 'أقصى أخطاء حفظ لقبول الجديد', type: 'number', min: 0, max: 20, required: true, value: p.max_mistakes }, { name: 'baseline_juz', label: 'تصحيح المحفوظ قبل الالتحاق (أجزاء)', type: 'number', min: 0, max: 30, hint: 'اتركه فارغًا للإبقاء على المسجّل.' }]
  return <div className="space-y-5">
    <Figures items={[{ label: 'أجزاء مكتملة', value: `${p.juz_done} من 30` }, { label: 'آيات محفوظة', value: num(p.total_ayahs) }, { label: 'جديد آخر 30 يومًا', value: num(r?.new_ayahs ?? 0) }, { label: 'الختم المتوقع بهذا المعدل', value: end ? <span className="text-base">{date(end)}</span> : '—' }]} />
    <Section bare title="خريطة الحفظ" action={<span className="flex items-center gap-2">{me.can('hifz.record') && <Action button="الخطة" cls="btn btn-text btn-sm" title="خطة الحفظ" fn="save_hifz_plan" done="حُفظت الخطة" fields={plan} args={(v) => ({ p_student: s.id, ...Object.fromEntries(Object.entries(v).map(([k, y]) => [`p_${k}`, y])) })} />}<Choice label="عرض الخريطة" value={map} onChange={setMap} options={[['juz', 'أجزاء'], ['surahs', 'سور'], ['pages', 'صفحات']]} /></span>}>
      <div className="sheet p-4">{map === 'juz' && <><Khatma memorized={p.memorized} lastNew={p.last_new} weak={weak} height="4.5rem" /><div className="mt-1.5 flex justify-between text-xs text-soft"><span>الجزء 1</span><span>الجزء 15</span><span>الجزء 30</span></div></>}
        {map === 'pages' && <div className="grid grid-cols-[repeat(auto-fill,minmax(.8rem,1fr))] gap-0.5">{PAGES.map((x, i) => <i key={i} title={`صفحة ${i + 1}`} className={`h-4 rounded-[2px] ${tone(covered(set, x) / size(x))}`} />)}</div>}
        {map === 'surahs' && <div className="flex flex-wrap gap-1">{SURAHS.map((x) => { const a = covered(set, { from: x.first, to: x.first + x.ayahs - 1 }); return <span key={x.n} title={`${a} من ${x.ayahs} آية`} className={`rounded px-2 py-0.5 text-sm ${tone(a / x.ayahs)}`}>{x.name}</span> })}</div>}
        {weak.length > 0 && <p className="mt-3 text-rose">يحتاج تثبيتًا: {weak.map((j) => `الجزء ${j}`).join('، ')}</p>}</div>
    </Section>
    <Section title="سجل التسميع">{sessions.length ? sessions.map((g) => <div key={g[0]!.session_id} className="row flex-wrap items-start"><span className="w-28 shrink-0 text-sm text-soft">{day(g[0]!.date)}</span>
      <div className="min-w-56 flex-1 space-y-1">{g.map((x) => <p key={x.id} className="flex flex-wrap items-center gap-2"><span className="text-sm text-soft">{TRACKS[x.track]}</span><b className="font-semibold">{portionText(x.ayahs)}</b><StatusTag of={MASTERY_TONE} value={x.mastery} />{!x.accepted && <Tag tone="rose">يُعاد</Tag>}{x.memory_mistakes + x.vowel_mistakes + x.tajweed_mistakes > 0 && <span className="text-sm text-soft">أخطاء: حفظ {x.memory_mistakes}، تشكيل {x.vowel_mistakes}، تجويد {x.tajweed_mistakes}</span>}</p>)}{g[0]!.note && <p className="text-sm">{g[0]!.note}</p>}</div>
      {me.can('hifz.record') && <Action button="إلغاء" cls="btn btn-bad btn-sm" title="إلغاء جلسة تسميع" submit="إلغاء الجلسة" intro="يُعاد حساب المحفوظ والنقاط كأن الجلسة لم تكن، ويبقى أثرها في سجل التدقيق." fields={[{ name: 'reason', label: 'السبب', required: true }]} fn="void_session" args={(v) => ({ p_session: g[0]!.session_id, p_reason: v.reason })} done="أُلغيت الجلسة" />}</div>) : <Empty>لم يُسجَّل تسميع بعد.</Empty>}</Section>
  </div>
}

function AttendanceTab({ id }: { id: string }) {
  const q = useRead<Attendance>('attendance', { eq: { student_id: id }, gte: { date: addDays(today(), -90) }, order: 'date.desc' })
  const n = (k: string) => q.rows.filter((r) => r.status === k).length, base = q.rows.length - n('excused')
  return <div className="space-y-5"><Figures items={[{ label: 'نسبة الحضور (90 يومًا)', value: base ? pct(Math.round(((base - n('absent')) / base) * 100)) : '—' }, { label: 'غياب', value: n('absent') }, { label: 'تأخر', value: n('late') }, { label: 'بعذر', value: n('excused') }]} />
    <Section><Show q={q} empty={!q.rows.length && 'لا يوجد سجل حضور.'}>{q.rows.map((r) => <div key={r.date} className="row justify-between"><span>{day(r.date)}</span><StatusTag of={ATTENDANCE} value={r.status} /></div>)}</Show></Section></div>
}

const SOURCES: Record<string, string> = { hifz: 'تسميع', juz: 'إتمام جزء', attendance: 'حضور', behavior: 'سلوك', exam: 'اختبار', competition: 'مسابقة', manual: 'منحة', redeem: 'استبدال' }
function BehaviorTab({ s }: { s: Student }) {
  const me = useMe()
  const b = useRead<Behavior>('behavior_notes', { eq: { student_id: s.id }, order: 'created_at.desc', limit: 100 }), l = useRead<LedgerEntry>('points_ledger', { eq: { student_id: s.id }, order: 'id.desc' })
  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><p>رصيد النقاط: <b className="num font-head text-xl">{num(l.rows.reduce((n, x) => n + x.delta, 0))}</b></p>{me.can('behavior.record') && <span className="flex gap-2"><Action button="منح نقاط" title={`نقاط ${firstName(s.full_name)}`} fn="grant_points" done="سُجّلت النقاط" args={(v) => ({ p_student: s.id, p_delta: v.delta, p_reason: v.reason })} fields={[{ name: 'delta', label: 'عدد النقاط', type: 'number', min: -100, max: 100, required: true, value: 5, hint: 'رقم سالب للخصم.' }, { name: 'reason', label: 'السبب', required: true }]} /><Action button="ملاحظة سلوك" title={`ملاحظة سلوك: ${s.full_name}`} fn="add_behavior" done="سُجّلت الملاحظة" args={(v) => ({ p_student: s.id, p_kind: v.kind, p_category: v.category, p_description: v.description, p_points: v.points, p_shared: v.shared })} fields={[{ name: 'kind', label: 'النوع', type: 'select', required: true, value: 'positive', options: Object.entries(BEHAVIOR).map(([k, [t]]) => [k, t]) }, { name: 'category', label: 'التصنيف', type: 'select', required: true, options: BEHAVIOR_CATEGORIES }, { name: 'description', label: 'ما حدث', type: 'textarea', required: true }, { name: 'points', label: 'النقاط', type: 'number', min: 0, max: 100, value: 5, required: true, hint: 'تُضاف للإيجابي وتُخصم لغيره.' }, { name: 'shared', label: 'يراها ولي الأمر', type: 'check', value: true }]} /></span>}</div>
    <Section title="ملاحظات السلوك"><Show q={b} empty={!b.rows.length && 'لا توجد ملاحظات.'}>{b.rows.map((x) => <div key={x.id} className="row items-start"><StatusTag of={BEHAVIOR} value={x.kind} /><div className="flex-1"><p>{x.description}</p><p className="text-sm text-soft">{x.category}، {x.recorded_by_name}، {dateTime(x.created_at)}{!x.shared && '، للمحفّظين فقط'}</p></div>{x.points !== 0 && <b className="num" dir="ltr">{x.points > 0 ? '+' : ''}{x.points}</b>}</div>)}</Show></Section>
    <Section title="حركة النقاط"><Show q={l} empty={!l.rows.length && 'لا توجد حركات.'}>{l.rows.slice(0, 60).map((x) => <div key={x.id} className="row"><span className="w-16 shrink-0 text-sm text-soft">{shortDate(x.date)}</span><span className="flex-1">{x.reason}</span><Tag>{SOURCES[x.source]}</Tag><b className={`num w-12 text-end ${x.delta < 0 ? 'text-rose' : ''}`} dir="ltr">{x.delta > 0 ? '+' : ''}{x.delta}</b></div>)}</Show></Section>
  </div>
}

function Results({ id }: { id: string }) {
  const e = useRead<ExamEntry>('exam_entries', { eq: { student_id: id } }), { rows: exams } = useRead<Exam>('exams', { order: 'date.desc' }), c = useRead<Certificate>('certificates', { eq: { student_id: id }, order: 'issued_on.desc' })
  const done = exams.filter((x) => x.published_at).flatMap((x) => { const r = e.rows.find((y) => y.exam_id === x.id); return r ? [{ x, r }] : [] })
  return <div className="space-y-5"><Section title="نتائج الاختبارات"><Show q={e} empty={!done.length && 'لا توجد نتائج منشورة.'}>{done.map(({ x, r }) => <div key={x.id} className="row"><span className="flex-1"><b className="font-semibold">{x.title}</b><span className="block text-sm text-soft">{date(x.date)}</span></span><span className="num text-soft">{r.absent ? '' : `${r.total}/${x.total_marks}`}</span><Tag tone={r.passed ? 'leaf' : 'rose'}>{r.grade}</Tag></div>)}</Show></Section>
    <Section title="الشهادات"><Show q={c} empty={!c.rows.length && 'لا توجد شهادات بعد.'}>{c.rows.map((x) => <Link key={x.id} to={`/certificates/${x.id}`} className="row"><span className="flex-1"><b className="font-semibold">{x.type}</b><span className="block text-sm text-soft">{date(x.issued_on)}</span></span>{x.revoked_at && <Tag tone="rose">ملغاة</Tag>}<span className="num text-sm text-soft" dir="ltr">{x.serial}</span></Link>)}</Show></Section></div>
}
