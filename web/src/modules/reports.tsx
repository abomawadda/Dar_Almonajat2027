import { Printer } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { downloadCsv } from '@/core/csv'
import { useFn, useRead } from '@/core/data'
import { addDays, date, month, monthName, num, pct, shortDate, today } from '@/core/format'
import { ATTENDANCE, BEHAVIOR, type Attendance, type Behavior, type LedgerEntry, type Recitation } from '@/core/models'
import { byCircle, concerns, type ProgressRow, type StudentReport } from '@/domain/hifz'
import { Choice, Figures, Khatma, Page, Section, Show, StatusTag, Tag, portionText } from '@/ui'

const RANGES = { '7': 'أسبوع', '30': 'شهر', '90': 'ثلاثة أشهر' }
export function Reports() {
  const [days, setDays] = useState<keyof typeof RANGES>('30'), q = useFn<StudentReport[]>('report_students', { p_from: addDays(today(), 1 - Number(days)), p_to: today() }), [circle, setCircle] = useState('')
  const all = q.data ?? [], rows = all.filter((r) => !circle || r.circle_id === circle), circles = byCircle(all), risk = rows.map((r) => ({ r, why: concerns(r, today()) })).filter((x) => x.why.length).sort((a, b) => b.why.length - a.why.length)
  return <Page title="التقارير" sub={`من ${date(addDays(today(), 1 - Number(days)))} حتى اليوم`} actions={<><Choice label="المدة" value={days} onChange={setDays} options={Object.entries(RANGES) as [keyof typeof RANGES, string][]} /><button className="btn btn-line" disabled={!rows.length} onClick={() => downloadCsv(`تقرير-${today()}`, [['الطالب', 'الحلقة', 'جلسات', 'آيات جديدة', 'آيات مراجعة', 'إعادة %', 'إتقان %', 'حضور %', 'غياب', 'اختبارات', 'متوسط الاختبارات %', 'أجزاء', 'ملاحظات'], ...rows.map((r) => [r.name, r.circle, r.sessions, r.new_ayahs, r.review_ayahs, r.repeat_rate, r.mastery, r.attendance_rate, r.absent, r.exams, r.exam_average, r.juz_done, concerns(r, today()).join('، ')])])}>تصدير Excel</button></>}>
    <Show q={q} empty={!all.length && 'لا يوجد طلاب ضمن نطاقك.'}>
      <Section title="الحلقات"><div className="table-wrap"><table className="table"><thead><tr><th>الحلقة</th><th>الطلاب</th><th>آيات جديدة</th><th>الإتقان</th><th>الحضور</th><th>الاختبارات</th></tr></thead><tbody>{circles.map((c) => <tr key={c.id}><td><button className="font-semibold hover:text-leaf" onClick={() => setCircle(circle === c.id ? '' : c.id)}>{c.name}</button>{circle === c.id && <> <Tag tone="saffron">محددة</Tag></>}</td><td className="num">{c.students}</td><td className="num">{num(c.new_ayahs)}</td><td className="num">{pct(c.mastery)}</td><td className="num">{pct(c.attendance)}</td><td className="num">{pct(c.exams)}</td></tr>)}</tbody></table></div></Section>
      <Section title="يحتاجون متابعة">{risk.length ? risk.map(({ r, why }) => <Link key={r.student_id} to={`/students/${r.student_id}`} className="row flex-wrap"><b className="min-w-44 flex-1 font-semibold">{r.name}</b><span className="flex flex-wrap gap-1.5">{why.map((w) => <Tag key={w} tone={why.length > 2 ? 'rose' : 'saffron'}>{w}</Tag>)}</span></Link>) : <p className="p-4 text-soft">لا ملاحظات على أحد في هذه المدة.</p>}</Section>
      <Section title="الطلاب"><div className="table-wrap"><table className="table"><thead><tr><th>الطالب</th><th>جلسات</th><th>جديد</th><th>مراجعة</th><th>إعادة</th><th>الإتقان</th><th>الحضور</th><th>آخر تسميع</th></tr></thead><tbody>{rows.map((r) => <tr key={r.student_id}><td className="min-w-44"><Link className="font-semibold hover:text-leaf" to={`/students/${r.student_id}`}>{r.name}</Link></td><td className="num">{r.sessions}</td><td className="num">{num(r.new_ayahs)}</td><td className="num">{num(r.review_ayahs)}</td><td className="num">{pct(r.repeat_rate)}</td><td className="num">{pct(r.mastery)}</td><td className="num">{pct(r.attendance_rate)}</td><td>{shortDate(r.last_session)}</td></tr>)}</tbody></table></div></Section>
    </Show>
  </Page>
}

/** One page to print or send home at the end of the month. */
export function MonthlyReport() {
  const { id } = useParams(), [m, setM] = useState(month()), from = `${m}-01`, last = addDays(`${addDays(`${m}-28`, 5).slice(0, 7)}-01`, -1), to = last > today() ? today() : last, eq = { student_id: id! }, range = { gte: { date: from }, lte: { date: to } }
  const q = useFn<StudentReport[]>('report_students', { p_from: from, p_to: to }), r = q.data?.find((x) => x.student_id === id)
  const { rows: rec } = useRead<Recitation>('recitations', { eq: { ...eq, voided_at: null }, ...range, order: 'date' }), { rows: att } = useRead<Attendance>('attendance', { eq, ...range }), { rows: beh } = useRead<Behavior>('behavior_notes', { eq: { ...eq, shared: true }, gte: { created_at: from }, lte: { created_at: `${to}T23:59:59` } }), { rows: pts } = useRead<LedgerEntry>('points_ledger', { eq, ...range }), { rows: [p] } = useRead<ProgressRow>('hifz_progress', { eq })
  const fresh = rec.filter((x) => x.track === 'new' && x.accepted)
  return <Page title="التقرير الشهري" actions={<><input type="month" className="input w-auto" aria-label="الشهر" max={month()} value={m} onChange={(e) => e.target.value && setM(e.target.value)} /><button className="btn btn-main" onClick={() => print()}><Printer />طباعة أو PDF</button></>}>
    <Show q={q} empty={!q.loading && !r && 'لا يوجد طالب منتظم بهذا الرابط ضمن نطاقك.'}>{r && <article className="print space-y-5"><header className="flex flex-wrap items-end justify-between gap-2 border-b-4 border-double border-leaf pb-3"><div><h2 className="text-2xl">{r.name}</h2><p className="text-soft">{r.circle}</p></div><p className="text-end">دار المناجاة<br /><b>{monthName(m)}</b></p></header>
      <Khatma memorized={p?.memorized} height="2.25rem" />
      <Figures items={[{ label: 'الآيات الجديدة', value: num(r.new_ayahs) }, { label: 'آيات المراجعة', value: num(r.review_ayahs) }, { label: 'الإتقان', value: pct(r.mastery) }, { label: 'الحضور', value: pct(r.attendance_rate) }, { label: 'النقاط', value: num(pts.reduce((n, x) => n + x.delta, 0)) }]} />
      <Section title="ما حُفظ هذا الشهر">{fresh.length ? <p className="p-4 leading-loose">{fresh.map((x) => portionText(x.ayahs)).join('، ')}</p> : <p className="p-4 text-soft">لا يوجد حفظ جديد مقبول.</p>}</Section>
      <Section title="الحضور"><div className="flex flex-wrap gap-3 p-4">{Object.keys(ATTENDANCE).map((k) => { const n = att.filter((a) => a.status === k).length; return n ? <span key={k} className="flex items-center gap-1.5"><StatusTag of={ATTENDANCE} value={k} /><b className="num">{n}</b></span> : null })}{!att.length && <span className="text-soft">لا يوجد سجل.</span>}</div></Section>
      {beh.length > 0 && <Section title="ملاحظات المحفّظ">{beh.map((b) => <p key={b.id} className="row"><StatusTag of={BEHAVIOR} value={b.kind} />{b.description}</p>)}</Section>}
    </article>}</Show>
  </Page>
}
