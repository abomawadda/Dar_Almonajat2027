import { Printer } from 'lucide-react'
import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useCommand, useMe, useRead } from '@/core/data'
import { addDays, date, day, firstName, num, students as studentsCount, time, today } from '@/core/format'
import { CERTIFICATES, type Certificate, type Exam, type ExamEntry, type Student, type Teacher } from '@/core/models'
import { Action, Choice, Figures, FormDrawer, Page, Section, Show, Tag, portionText, useRoster } from '@/ui'

const KIND = { periodic: 'اختبار دوري', official: 'امتحان رسمي' }
const RUBRIC = [['hifz', 'الحفظ', 60], ['tajweed', 'أحكام التجويد', 20], ['makharij', 'المخارج والأداء', 10], ['waqf', 'الوقف والابتداء', 10]] as const

export function Exams() {
  const me = useMe(), r = useRoster(), go = useNavigate(), q = useRead<Exam>('exams', { order: 'date.desc' }), { run } = useCommand()
  const { rows: entries } = useRead<ExamEntry>('exam_entries', {}, me.role === 'parent' || me.role === 'student')
  const { rows: teachers } = useRead<Teacher>('teachers', { columns: 'id, full_name, active, specialization', eq: { active: true }, order: 'full_name' }, me.can('exams.all'))
  const [open, setOpen] = useState(false)
  const circles = r.circles.filter((c) => c.active && (me.can('exams.all') || c.teacher_id === me.teacher_id))
  const staff = me.can('exams.manage') || me.role === 'examiner'
  const row = (e: Exam) => { const mine = entries.filter((x) => x.exam_id === e.id), body = <><span className="min-w-44 flex-1"><b className="font-semibold">{e.title}</b><span className="block text-sm text-soft">{[KIND[e.kind], r.circle(e.circle_id)?.name, e.scope && portionText(e.scope)].filter(Boolean).join('، ')}</span></span><span className="text-sm text-soft">{day(e.date)}{e.time && `، ${time(e.time)}`}</span>{mine.map((m) => <Tag key={m.student_id} tone={m.passed ? 'leaf' : 'rose'}>{mine.length > 1 && `${r.name(m.student_id).split(' ')[0]}: `}{m.grade}{!m.absent && ` \u200e${m.percent}%`}</Tag>)}{staff && <Tag tone={e.published_at ? 'leaf' : 'saffron'}>{e.published_at ? 'نُشرت' : 'لم تُنشر'}</Tag>}</>
    return staff ? <Link key={e.id} to={`/exams/${e.id}`} className="row flex-wrap">{body}</Link> : <div key={e.id} className="row flex-wrap">{body}</div> }
  const next = q.rows.filter((e) => !e.published_at).reverse(), done = q.rows.filter((e) => e.published_at)
  return <Page title="الاختبارات" actions={me.can('exams.manage') && <button className="btn btn-main" onClick={() => setOpen(true)}>اختبار جديد</button>}>
    <Section title="القادمة وقيد الرصد"><Show q={q} empty={!next.length && 'لا توجد اختبارات قادمة.'}>{next.map(row)}</Show></Section>
    {done.length > 0 && <Section title="منشورة النتائج">{done.map(row)}</Section>}
    {open && <FormDrawer title="اختبار جديد" submit="إنشاء الاختبار" onClose={() => setOpen(false)} fields={[
      ...(me.can('exams.all') ? [{ name: 'kind', label: 'النوع', type: 'select' as const, required: true, value: 'periodic', options: Object.entries(KIND) }] : []),
      { name: 'title', label: 'العنوان', required: true, placeholder: 'اختبار شهر رجب' }, { name: 'circle', label: 'الحلقة', type: 'select', required: true, options: circles.map((c) => [c.id, c.name]), value: circles.length === 1 ? circles[0]!.id : undefined },
      { name: 'date', label: 'التاريخ', type: 'date', required: true, value: today() }, { name: 'time', label: 'الوقت', type: 'time' }, { name: 'portion', label: 'المقرر', type: 'portion', value: { from: 5673, to: 6236 } }, { name: 'note', label: 'تفاصيل المقرر' },
      ...RUBRIC.map(([k, l, m]) => ({ name: `m_${k}`, label: `درجة ${l}`, type: 'number' as const, min: 0, max: 100, value: m, required: true })), { name: 'pass', label: 'نسبة النجاح %', type: 'number', min: 1, max: 100, value: 60, required: true },
      { name: 'examiners', label: 'لجنة الامتحان', type: 'multi', options: teachers.map((t) => [t.id, t.full_name]), when: (v) => v.kind === 'official' }, { name: 'certificate', label: 'شهادة تصدر للناجحين', type: 'select', options: CERTIFICATES, when: (v) => v.kind === 'official' }]}
      onSubmit={async (v) => { const x = await run<string>('create_exam', { p_kind: v.kind ?? 'periodic', p_title: v.title, p_circle: v.circle, p_date: v.date, p_time: v.time, p_from: v.portion?.from, p_to: v.portion?.to, p_scope_note: v.note, p_pass_percent: v.pass, p_examiners: v.examiners ?? [], p_certificate: v.certificate ?? null, p_rubric: RUBRIC.map(([key, label]) => ({ key, label, max: v[`m_${key}`] })) }, 'أُنشئ الاختبار'); if (x?.value) go(`/exams/${x.value}`); return x }} />}
  </Page>
}

export function ExamDetail() {
  const { id } = useParams(), go = useNavigate(), { run, busy } = useCommand()
  const q = useRead<Exam>('exams', { eq: { id: id! } }), e = q.rows[0], en = useRead<ExamEntry>('exam_entries', { eq: { exam_id: id! } })
  const { rows: people } = useRead<Student>('students', { order: 'full_name' }), { rows: [circle] } = useRead<{ name: string }>('circle_overview', { eq: { id: e?.circle_id ?? '' } }, !!e)
  if (!e) return <Page title="الاختبار"><Show q={q} empty={!q.loading && !q.error && 'الاختبار غير موجود ضمن نطاقك.'}>{null}</Show></Page>
  const rows = people.flatMap((s) => { const x = en.rows.find((y) => y.student_id === s.id); return x ? [{ s, x }] : [] }), left = rows.filter((r) => !r.x.grade).length, sat = rows.filter((r) => r.x.grade && !r.x.absent), passed = sat.filter((r) => r.x.passed).length
  return <Page title={e.title} sub={[KIND[e.kind], circle?.name, day(e.date), e.scope && portionText(e.scope), e.scope_note].filter(Boolean).join('، ')} actions={e.published_at ? <>{passed < rows.length && <Action button="اختبار إعادة" title="اختبار إعادة" intro="لمن لم يجتز أو تغيّب، بنفس المقرر والمعايير." fn="create_retake" done="أُنشئ اختبار الإعادة" fields={[{ name: 'date', label: 'التاريخ', type: 'date', required: true, value: addDays(today(), 7) }]} args={(v) => ({ p_exam: e.id, p_date: v.date })} after={(x) => go(`/exams/${x}`)} />}</> : <><Action button="حذف" cls="btn btn-bad" title="حذف الاختبار" intro="يُحذف الاختبار وما رُصد فيه من درجات." submit="حذف الاختبار" fn="delete_exam" args={() => ({ p_id: e.id })} done="حُذف الاختبار" after={() => go('/exams', { replace: true })} />
    <Action button="نشر النتائج" cls="btn btn-main" title="نشر النتائج" intro={left ? `بقي رصد ${studentsCount(left)}. أكمل الرصد أولًا.` : `تصل النتائج إلى أولياء الأمور، وتُضاف النقاط${e.certificate_type ? `، وتصدر شهادة «${e.certificate_type}» للناجحين` : ''}. لا يمكن تعديل الدرجات بعد النشر.`} fn="publish_exam" args={() => ({ p_id: e.id })} done="نُشرت النتائج" /></>}>
    <Figures items={[{ label: 'الطلاب', value: num(rows.length) }, { label: 'رُصد', value: num(rows.length - left) }, { label: 'اجتاز', value: num(passed) }, { label: 'المتوسط', value: sat.length ? `${Math.round(sat.reduce((n, r) => n + (r.x.percent ?? 0), 0) / sat.length)}%` : '—' }]} />
    <Show q={en}>{rows.map(({ s, x }) => <Grade key={s.id + (x.grade ?? '')} e={e} s={s} x={x} busy={busy} save={(a) => run('grade_entry', { p_exam: e.id, p_student: s.id, ...a }, `رُصدت درجة ${firstName(s.full_name)}`)} />)}</Show>
  </Page>
}
function Grade({ e, s, x, save, busy }: { e: Exam; s: Student; x: ExamEntry; busy: boolean; save: (a: Record<string, unknown>) => Promise<unknown> }) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(e.rubric.map((c) => [c.key, x.scores?.[c.key]?.toString() ?? '']))), [absent, setAbsent] = useState(x.absent), [note, setNote] = useState(x.note ?? '')
  const total = e.rubric.reduce((n, c) => n + (Number(v[c.key]) || 0), 0)
  return <form className="sheet p-4" onSubmit={(ev) => { ev.preventDefault(); void save({ p_scores: absent ? {} : Object.fromEntries(Object.entries(v).map(([k, y]) => [k, Number(y)])), p_absent: absent, p_note: note || null }) }}>
    <div className="flex flex-wrap items-center gap-3"><h2 className="flex-1">{s.full_name}</h2>{x.grade && <Tag tone={x.passed ? 'leaf' : 'rose'}>{x.grade}{!x.absent && ` \u200e${x.percent}%`}</Tag>}{!e.published_at && <Choice label="الحضور" value={absent ? 'a' : 'p'} onChange={(k) => setAbsent(k === 'a')} options={[['p', 'حاضر'], ['a', 'غائب', 'rose']]} />}</div>
    {!absent && <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">{e.rubric.map((c) => <label key={c.key} className="field"><span>{c.label} <span className="font-normal text-soft">من {c.max}</span></span><input className="input num" type="number" inputMode="decimal" step="0.5" min={0} max={c.max} required disabled={!!e.published_at} value={v[c.key]} onChange={(ev) => setV((o) => ({ ...o, [c.key]: ev.target.value }))} /></label>)}</div>}
    {!e.published_at && <div className="mt-3 flex flex-wrap gap-2"><input className="input min-w-40 flex-1" placeholder="ملاحظة (اختياري)" aria-label="ملاحظة" value={note} onChange={(ev) => setNote(ev.target.value)} /><button className="btn btn-main" disabled={busy}>{absent ? 'تسجيل غياب' : `حفظ (${total}/${e.total_marks})`}</button></div>}
  </form>
}

// ── Certificates ────────────────────────────────────────────────────────────
export function Certificates() {
  const me = useMe(), q = useRead<Certificate>('certificates', { order: ['issued_on.desc', 'serial.desc'] })
  return <Page title="الشهادات" actions={me.can('certificates.issue') && <Action button="إصدار شهادة" cls="btn btn-main" title="إصدار شهادة" fn="issue_certificate" done="صدرت الشهادة" fields={[{ name: 'student', label: 'الطالب', type: 'student', required: true }, { name: 'type', label: 'الشهادة', type: 'select', options: CERTIFICATES, required: true }, { name: 'grade', label: 'التقدير', type: 'select', options: ['ممتاز', 'جيد جدًا', 'جيد', 'مقبول'] }, { name: 'note', label: 'نص إضافي' }]} />}>
    <Section><Show q={q} empty={!q.rows.length && 'لا توجد شهادات بعد. تصدر تلقائيًا عند نشر نتائج الامتحانات الرسمية.'}>{q.rows.map((c) => <Link key={c.id} to={`/certificates/${c.id}`} className="row"><span className="flex-1"><b className="font-semibold">{c.student_name}</b><span className="block text-sm text-soft">{c.type}{c.grade && `، ${c.grade}`}</span></span>{c.revoked_at && <Tag tone="rose">ملغاة</Tag>}<span className="text-sm text-soft">{date(c.issued_on)}</span><span className="num hidden text-sm text-soft sm:block" dir="ltr">{c.serial}</span></Link>)}</Show></Section>
  </Page>
}
export function CertificateView() {
  const { id } = useParams(), me = useMe(), q = useRead<Certificate>('certificates', { eq: { id: id! } }), c = q.rows[0], [qr, setQr] = useState('')
  const url = c ? `${location.origin}/verify/${c.verify_code}` : ''
  useEffect(() => { if (url) void QRCode.toDataURL(url, { margin: 0, width: 240, color: { dark: '#0f3d35' } }).then(setQr) }, [url])
  if (!c) return <Page title="الشهادة"><Show q={q} empty={!q.loading && !q.error && 'الشهادة غير موجودة.'}>{null}</Show></Page>
  return <Page title={c.type} sub={c.serial} actions={<>{me.can('certificates.issue') && !c.revoked_at && <Action button="إلغاء الشهادة" cls="btn btn-bad" title="إلغاء الشهادة" intro="ستظهر ملغاة لكل من يتحقق منها." fn="revoke_certificate" done="أُلغيت الشهادة" fields={[{ name: 'reason', label: 'السبب', required: true }]} args={(v) => ({ p_id: c.id, p_reason: v.reason })} />}<button className="btn btn-main" onClick={() => print()}><Printer />طباعة أو PDF</button></>}>
    {c.revoked_at && <p className="rounded-md bg-rose-soft p-3 text-rose">هذه الشهادة ملغاة.</p>}
    <article className="print relative bg-white p-3" style={{ printColorAdjust: 'exact' }}><div className="border-[10px] border-double border-leaf px-6 py-10 text-center sm:px-14">
      <p className="font-quran text-2xl text-cover">بسم الله الرحمن الرحيم</p><h2 className="mt-5 text-3xl text-cover">شهادة {c.type}</h2>
      <p className="mt-7 text-lg text-soft">تشهد دار المناجاة لتحفيظ القرآن الكريم بأن</p><p className="my-3 font-quran text-4xl font-bold leading-relaxed">{c.student_name}</p>
      <p className="mx-auto max-w-xl text-lg">قد استحق هذه الشهادة{c.grade && <> بتقدير <b>{c.grade}</b></>}{c.note && <>، {c.note}</>}، سائلين الله أن يجعله من أهل القرآن.</p>
      <div className="mt-10 flex flex-wrap items-end justify-between gap-6 text-sm"><div className="space-y-6"><p>المحفّظ<br /><b>{c.teacher_name ?? '—'}</b></p></div><div>{qr && <img src={qr} alt="رمز التحقق" className="mx-auto size-20" />}<p className="num mt-1.5" dir="ltr">{c.serial}</p></div><p>{date(c.issued_on)}<br /><b>{c.issued_by_name}</b></p></div>
    </div></article>
    <p className="text-sm text-soft no-print">رابط التحقق العام: <a className="text-leaf underline" href={url} dir="ltr">{url}</a></p>
  </Page>
}
