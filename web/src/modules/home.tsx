import { BookOpenCheck, ChevronLeft } from 'lucide-react'
import { Link } from 'react-router'
import { useCommand, useFn, useMe, useRead } from '@/core/data'
import { addDays, count, day, firstName, money, num, shortDate, students as studentsCount, time, today } from '@/core/format'
import { ATTENDANCE, MASTERY_TONE, WEEK, type AcademyEvent, type Assignment, type Attendance, type Circle, type Pulse, type Recitation, type Student } from '@/core/models'
import { usePending } from '@/core/outbox'
import { TRACKS, concerns, type ProgressRow, type StudentReport } from '@/domain/hifz'
import { label } from '@/domain/quran'
import { Choice, Empty, Figures, Khatma, Page, Section, Show, StatusTag, Tag, portionText, useRoster } from '@/ui'

export function Home() {
  const me = useMe()
  const sub = day(today())
  if (me.role === 'teacher') return <TeacherDay sub={sub} />
  if (me.role === 'parent') return <ParentHome sub={sub} />
  if (me.role === 'student') return <StudentHome sub={sub} />
  return <StaffHome sub={sub} />
}

/** The teacher's whole session on one screen: who is here, who has recited, what each owes. */
function TeacherDay({ sub }: { sub: string }) {
  const { students, circles, loading, error } = useRoster()
  const me = useMe()
  const mine = circles.filter((c) => c.teacher_id === me.teacher_id && c.active)
  const { rows: att } = useRead<Attendance>('attendance', { eq: { date: today() } })
  const { rows: rec } = useRead<Recitation>('recitations', { eq: { date: today(), voided_at: null } })
  const { rows: due } = useRead<Assignment>('assignments')
  const { rows: prog } = useRead<ProgressRow>('hifz_progress')
  useRead('juz_reviews') // for the recitation screen, which may open offline
  const { run, busy } = useCommand()
  const wait = usePending(today()), status = new Map([...att.map((a) => [a.student_id, a.status] as const), ...Object.entries(wait.marks)]), done = new Set([...rec.map((r) => r.student_id), ...wait.recited])
  const waiting = students.filter((s) => !status.has(s.id))
  return <Page title={`أهلًا، ${me.full_name}`} sub={sub} actions={waiting.length > 0 && <button className="btn btn-line" disabled={busy} onClick={() => run('save_attendance', { p_date: today(), p_marks: Object.fromEntries(waiting.map((s) => [s.id, 'present'])) }, 'سُجّل حضور الباقين')}>تحضير الباقين ({waiting.length})</button>}>
    <Figures items={[
      { label: 'حضر اليوم', value: `${num(students.filter((s) => ['present', 'late'].includes(status.get(s.id) ?? '')).length)} من ${num(students.length)}` },
      { label: 'سمّع اليوم', value: num(done.size) }, { label: 'بانتظار التسميع', value: num(students.filter((s) => ['present', 'late'].includes(status.get(s.id) ?? '') && !done.has(s.id)).length) }]} />
    <Show q={{ loading, error }} empty={!mine.length && 'لم تُسند إليك حلقة بعد. تُسند الحلقات من شاشة «الجدول».'}>
      {mine.map((c) => <Section key={c.id} title={c.name} action={<span className="text-sm text-soft">{c.starts_at && `${time(c.starts_at)} – ${time(c.ends_at)}، ${c.room ?? ''}`}</span>}>
        {students.filter((s) => s.circle_id === c.id).map((s) => {
          const p = prog.find((x) => x.student_id === s.id), next = due.filter((d) => d.student_id === s.id)
          return <div key={s.id} className="row flex-wrap">
            <div className="min-w-48 flex-1">
              <Link to={`/students/${s.id}`} className="font-semibold hover:text-leaf">{s.full_name}</Link>
              <p className="text-sm text-soft">{next.length ? `المطلوب: ${next.map((n) => portionText(n.ayahs)).join('، ')}` : 'لا مطلوب محدد'}</p>
              <div className="mt-1.5 max-w-64"><Khatma memorized={p?.memorized} lastNew={p?.last_new} height=".625rem" /></div>
            </div>
            <Choice label={`حضور ${s.full_name}`} value={(status.get(s.id) as 'present') ?? null} options={[['present', 'حاضر'], ['late', 'متأخر', 'saffron-ink'], ['absent', 'غائب', 'rose']]} onChange={(v) => run('save_attendance', { p_date: today(), p_marks: { [s.id]: v } }, `${firstName(s.full_name)}: ${ATTENDANCE[v]![0]}`)} />
            <Link to={`/recite/${s.id}`} className={`btn ${done.has(s.id) ? 'btn-line' : 'btn-main'}`}>{done.has(s.id) ? 'سمّع ✓' : <><BookOpenCheck />تسميع</>}</Link>
          </div>
        })}
      </Section>)}
    </Show>
  </Page>
}

interface DaySummary { attendance: string | null; points: number; recitations: { track: 'new' | 'near' | 'far'; from: number; to: number; mastery: string; accepted: boolean; mistakes: number; note: string | null }[]; behavior: { kind: string; text: string }[] }

/** One child's day, and what is wanted for the next. Shared by parent and student. */
export function ChildDay({ s, heading }: { s: Student; heading?: boolean }) {
  const { data: d, loading, error } = useFn<DaySummary>('day_summary', { p_student: s.id })
  const { rows: [p] } = useRead<ProgressRow>('hifz_progress', { eq: { student_id: s.id } })
  const { rows: due } = useRead<Assignment>('assignments', { eq: { student_id: s.id } })
  return <Section bare title={heading && s.full_name} action={heading && <Link className="btn btn-text btn-sm" to={`/students/${s.id}`}>الملف الكامل<ChevronLeft /></Link>}>
    <div className="sheet overflow-hidden">
      <div className="p-4"><div className="mb-2 flex justify-between text-sm"><span className="text-soft">ما حُفظ حتى الآن</span><b className="num">{num(p?.juz_done ?? 0)} من 30 جزءًا</b></div><Khatma memorized={p?.memorized} lastNew={p?.last_new} height="2rem" /></div>
      <Show q={{ loading, error }}>{d && <>
        <div className="row justify-between"><span>الحضور اليوم</span>{d.attendance ? <StatusTag of={ATTENDANCE} value={d.attendance} /> : <span className="text-soft">لم يُسجَّل بعد</span>}</div>
        {d.recitations.map((r) => <div key={r.track} className="row justify-between"><div><span className="text-sm text-soft">{TRACKS[r.track]}{!r.accepted && ' (يُعاد)'}</span><p className="font-semibold">{label(r)}</p>{r.note && <p className="text-sm text-soft">{r.note}</p>}</div><StatusTag of={MASTERY_TONE} value={r.mastery} /></div>)}
        {d.behavior.map((b, i) => <p key={i} className="row">{b.text}</p>)}
        {d.points !== 0 && <div className="row justify-between"><span>نقاط اليوم</span><b className="num" dir="ltr">{d.points > 0 ? '+' : ''}{d.points}</b></div>}
        <div className="border-t bg-saffron-soft p-4"><h3 className="mb-1 text-saffron-ink">المطلوب للحصة القادمة</h3>{due.length ? due.map((x) => <p key={x.track}><span className="text-saffron-ink">{TRACKS[x.track]}:</span> <b>{portionText(x.ayahs)}</b></p>) : <p>لم يحدده المحفّظ بعد.</p>}</div>
      </>}</Show>
    </div>
  </Section>
}
function ParentHome({ sub }: { sub: string }) {
  const { students, loading, error } = useRoster()
  const me = useMe()
  return <Page title={`أهلًا، ${me.full_name}`} sub={sub}><Show q={{ loading, error }} empty={!students.length && 'لا يوجد أبناء مسجّلون على هذا الحساب. تواصل مع إدارة الدار.'}>{students.map((s) => <ChildDay key={s.id} s={s} heading />)}</Show><Upcoming /></Page>
}
function StudentHome({ sub }: { sub: string }) {
  const { students, loading, error } = useRoster(false)
  const me = useMe()
  return <Page title={`أهلًا، ${firstName(me.full_name)}`} sub={sub}><Show q={{ loading, error }}>{students[0] && <ChildDay s={students[0]} />}</Show><Upcoming /></Page>
}

export function Upcoming() {
  const { rows } = useRead<AcademyEvent>('events', { gte: { date: today() }, order: 'date', limit: 4 })
  if (!rows.length) return null
  return <Section title="فعاليات قادمة" action={<Link to="/schedule" className="btn btn-text btn-sm">الجدول</Link>}>{rows.map((e) => <div key={e.id} className="row"><span className="num w-20 shrink-0 text-sm text-soft">{shortDate(e.date)}</span><span className="font-semibold">{e.title}</span><span className="ms-auto text-sm text-soft">{[time(e.time), e.place].filter(Boolean).join('، ')}</span></div>)}</Section>
}

function StaffHome({ sub }: { sub: string }) {
  const me = useMe()
  const { data: p } = useFn<Pulse>('pulse', {}, { every: 60_000 })
  const learning = me.can('reports.view')
  const report = useFn<StudentReport[]>('report_students', { p_from: addDays(today(), -29), p_to: today() }, { enabled: learning })
  const attention = (report.data ?? []).map((r) => ({ r, why: concerns(r, today()) })).filter((x) => x.why.length > 1).sort((a, b) => b.why.length - a.why.length).slice(0, 6)
  const todo = p ? [
    [p.applications, '/admissions', (n: number) => count(n, 'طلب التحاق', 'طلبا التحاق', 'طلبات التحاق', 'طلب التحاق') + ' بانتظار البت'],
    [p.inquiries, '/reception', (n: number) => count(n, 'طلب', 'طلبان', 'طلبات', 'طلبًا') + ' في الاستقبال'],
    [p.excuses, '/attendance?tab=excuses', (n: number) => count(n, 'عذر غياب', 'عذرا غياب', 'أعذار غياب', 'عذر غياب') + ' بانتظار الموافقة'],
    [p.redemptions, '/honor?tab=rewards', (n: number) => count(n, 'طلب جائزة', 'طلبا جائزة', 'طلبات جوائز', 'طلب جائزة')],
    [p.overdue, '/finance?tab=invoices', (n: number) => `${money(n)} رسوم متأخرة`], [p.messages, '/messages', (n: number) => count(n, 'رسالة غير مقروءة', 'رسالتان غير مقروءتين', 'رسائل غير مقروءة', 'رسالة غير مقروءة')]
  ].filter(([n]) => n) as [number, string, (n: number) => string][] : []
  return <Page title={`أهلًا، ${me.full_name}`} sub={sub}>
    {p && me.role !== 'examiner' && <Figures items={[
      { label: 'الطلاب المنتظمون', value: num(p.students), to: '/students' },
      ...(learning ? [{ label: 'حضر اليوم', value: `${num(p.present_today)} من ${num(p.students)}`, to: '/attendance' }, { label: 'سمّع اليوم', value: num(p.recited_today) }, { label: 'آيات جديدة هذا الأسبوع', value: num(p.new_ayahs_week) }] : [])]} />}
    <div className="grid gap-5 lg:grid-cols-2">
      <Section title="بانتظارك">{todo.length ? todo.map(([n, to, text]) => <Link key={to} to={to} className="row justify-between font-semibold">{text(n)}<ChevronLeft className="size-4 text-soft" /></Link>) : <Empty>{me.role === 'examiner' ? <>اختباراتك في شاشة <Link className="font-semibold text-leaf underline" to="/exams">الاختبارات</Link>.</> : 'لا شيء معلّق الآن.'}</Empty>}</Section>
      {learning && <Section title="الحفظ في 14 يومًا" bare><DailyChart /></Section>}
    </div>
    {learning && <Section title="طلاب يحتاجون متابعة" action={<Link to="/reports" className="btn btn-text btn-sm">كل التقارير</Link>}>
      <Show q={report} empty={!attention.length && 'لا يوجد طالب اجتمعت عليه أكثر من ملاحظة خلال 30 يومًا.'}>{attention.map(({ r, why }) => <Link key={r.student_id} to={`/students/${r.student_id}`} className="row flex-wrap"><span className="min-w-44 flex-1"><b className="font-semibold">{r.name}</b><span className="block text-sm text-soft">{r.circle}</span></span><span className="flex flex-wrap gap-1.5">{why.map((w) => <Tag key={w} tone="rose">{w}</Tag>)}</span></Link>)}</Show>
    </Section>}
    {me.role !== 'examiner' && <TodayCircles />}
    <Upcoming />
  </Page>
}

function TodayCircles() {
  const { rows } = useRead<Circle>('circle_overview', { eq: { active: true }, order: 'starts_at' })
  const d = (new Date(today()).getUTCDay() + 1) % 7
  const now = rows.filter((c) => c.days.includes(d))
  return <Section title={`حلقات ${WEEK[d]}`}>{now.length ? now.map((c) => <div key={c.id} className="row"><span className="num w-20 shrink-0 text-sm text-soft">{time(c.starts_at)}</span><span className="flex-1"><b className="font-semibold">{c.name}</b><span className="block text-sm text-soft">{c.teacher_name}</span></span><span className="text-sm text-soft">{studentsCount(c.students_count)}، {c.room}</span></div>) : <Empty>لا توجد حلقات اليوم.</Empty>}</Section>
}

/** Stacked daily bars: new and review ayahs. */
function DailyChart() {
  const { data, loading, error } = useFn<{ date: string; new: number; review: number }[]>('daily_progress', { p_days: 14 })
  const rows = data ?? [], top = Math.max(1, ...rows.map((r) => r.new))
  return <div className="sheet p-4"><Show q={{ loading, error }}>
    <p className="mb-3 text-sm text-soft">آيات الحفظ الجديد المقبولة كل يوم</p>
    <div className="flex h-36 items-end gap-1.5" role="img" aria-label={rows.map((r) => `${shortDate(r.date)}: ${r.new}`).join('، ')}>
      {rows.map((r) => <div key={r.date} className="group relative flex h-full flex-1 flex-col justify-end" title={`${shortDate(r.date)}: ${r.new} جديد، ${r.review} مراجعة`}><span className="num text-center text-xs text-soft">{r.new || ''}</span><span className="rounded-t bg-leaf" style={{ height: `${(r.new / top) * 82}%`, minHeight: 2 }} /></div>)}
    </div>
    <div className="mt-1.5 flex justify-between text-xs text-soft"><span>{rows[0] && shortDate(rows[0].date)}</span><span>اليوم</span></div>
  </Show></div>
}
