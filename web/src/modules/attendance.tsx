import jsQR from 'jsqr'
import { ScanLine } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { backend } from '@/core/backend'
import { useCommand, useMe, useRead } from '@/core/data'
import { addDays, clock, day, firstName, shortDate, today } from '@/core/format'
import { ATTENDANCE, EXCUSE_REASONS, REQUEST, type Attendance as Row, type Excuse, type Teacher } from '@/core/models'
import { usePending } from '@/core/outbox'
import { Action, Choice, Drawer, Page, Section, Show, StatusTag, Tabs, toast, useRoster, useTab } from '@/ui'

type T = 'day' | 'excuses' | 'staff'
export function Attendance() {
  const me = useMe(), rec = me.can('attendance.record'), family = me.role === 'parent' || me.role === 'student'
  const [tab] = useTab<T>('day'), [scan, setScan] = useState(false)
  return <Page title="الحضور" actions={<>{rec && <button className="btn btn-line" onClick={() => setScan(true)}><ScanLine />مسح البطاقات</button>}{me.role === 'parent' && <NewExcuse />}</>}>
    <Tabs<T> first="day" items={[['day', family ? 'السجل' : 'الطلاب'], ['excuses', 'الأعذار'], ...(rec ? [['staff', 'المحفّظون'] as [T, string]] : [])]} />
    {tab === 'day' && (rec ? <DaySheet /> : <History />)}{tab === 'excuses' && <Excuses />}{tab === 'staff' && rec && <Staff />}
    {scan && <Scanner onClose={() => setScan(false)} />}
  </Page>
}

function DaySheet() {
  const [d, setD] = useState(today()), r = useRoster(), { run } = useCommand()
  const { rows } = useRead<Row>('attendance', { eq: { date: d } }), { rows: ex } = useRead<Excuse>('excuses', { eq: { status: 'pending' }, lte: { from_date: d }, gte: { to_date: d } })
  const [draft, setDraft] = useState<Record<string, string>>({})
  useEffect(() => setDraft({}), [d])
  const wait = usePending(d), saved = new Map([...rows.map((x) => [x.student_id, x.status] as const), ...Object.entries(wait.marks)]), of = (id: string) => draft[id] ?? saved.get(id) ?? null, n = Object.keys(draft).length
  return <div className="space-y-5">
    <div className="flex flex-wrap items-center gap-2"><input type="date" className="input w-auto" aria-label="التاريخ" value={d} max={today()} min={addDays(today(), -30)} onChange={(e) => e.target.value && setD(e.target.value)} /><span className="text-soft">{day(d)}</span></div>
    <Show q={r} empty={!r.students.length && 'لا يوجد طلاب.'}>{r.circles.map((c) => { const list = r.students.filter((s) => s.circle_id === c.id); if (!list.length) return null; const left = list.filter((s) => !of(s.id))
      return <Section key={c.id} title={c.name} action={left.length > 0 && <button className="btn btn-text btn-sm" onClick={() => setDraft((o) => ({ ...o, ...Object.fromEntries(left.map((s) => [s.id, 'present'])) }))}>الباقون حاضرون ({left.length})</button>}>
        {list.map((s) => <div key={s.id} className="row flex-wrap"><span className="min-w-44 flex-1 font-semibold">{s.full_name}{ex.some((e) => e.student_id === s.id) && <span className="block text-sm font-normal text-saffron-ink">قدّم ولي الأمر عذرًا بانتظار الموافقة</span>}</span>
          <Choice label={`حضور ${s.full_name}`} value={of(s.id)} onChange={(v) => setDraft((o) => ({ ...o, [s.id]: v }))} options={[['present', 'حاضر'], ['late', 'متأخر', 'saffron-ink'], ['absent', 'غائب', 'rose'], ['excused', 'بعذر', 'sky'], ['early_leave', 'انصرف', 'saffron-ink']]} /></div>)}
      </Section> })}</Show>
    {n > 0 && <div className="sticky bottom-20 lg:bottom-4"><button className="btn btn-main w-full" onClick={async () => { if (await run('save_attendance', { p_date: d, p_marks: draft }, 'حُفظ الحضور')) setDraft({}) }}>حفظ الحضور ({n})</button></div>}
  </div>
}

function History() {
  const r = useRoster(false), q = useRead<Row>('attendance', { order: 'date.desc', limit: 120 })
  return <Section><Show q={q} empty={!q.rows.length && 'لا يوجد سجل بعد.'}>{q.rows.map((x) => <div key={x.student_id + x.date} className="row"><span className="flex-1">{day(x.date)}</span>{r.students.length > 1 && <span className="text-soft">{firstName(r.name(x.student_id))}</span>}<StatusTag of={ATTENDANCE} value={x.status} /></div>)}</Show></Section>
}

function NewExcuse() {
  const { students } = useRoster()
  return <Action button="تقديم عذر" cls="btn btn-main" title="عذر غياب" submit="إرسال العذر" fn="submit_excuse" done="أُرسل العذر للمحفّظ" prepare={async (v) => { try { return { ...v, attachment: v.attachment ? await backend.upload(v.attachment as File) : null } } catch (e) { toast((e as Error).message, 'bad'); throw e } }}
    fields={[{ name: 'student', label: 'الابن', type: 'select', required: true, options: students.map((s) => [s.id, s.full_name]), value: students.length === 1 ? students[0]!.id : undefined }, { name: 'from', label: 'من يوم', type: 'date', required: true, value: today(), min: addDays(today(), -7) }, { name: 'to', label: 'إلى يوم', type: 'date', required: true, value: today() }, { name: 'reason', label: 'السبب', type: 'select', required: true, options: EXCUSE_REASONS }, { name: 'note', label: 'تفاصيل', type: 'textarea' }, { name: 'attachment', label: 'مرفق', type: 'file', hint: 'صورة أو PDF حتى 5 ميجابايت.' }]} />
}
function Excuses() {
  const me = useMe(), r = useRoster(false), q = useRead<Excuse>('excuses', { order: 'created_at.desc', limit: 100 })
  const open = async (p: string) => { const w = window.open('', '_blank'); try { const u = await backend.fileUrl(p); if (w) w.location.href = u } catch (e) { w?.close(); toast((e as Error).message, 'bad') } }
  return <Section><Show q={q} empty={!q.rows.length && 'لا توجد أعذار.'}>{q.rows.map((e) => <div key={e.id} className="row flex-wrap"><div className="min-w-52 flex-1"><b className="font-semibold">{r.name(e.student_id)}</b><p className="text-sm text-soft">{shortDate(e.from_date)}{e.to_date !== e.from_date && ` إلى ${shortDate(e.to_date)}`}، {e.reason}{e.note && `: ${e.note}`}</p>{e.decision_note && <p className="text-sm">{e.decision_note}</p>}</div>
    {e.attachment_path && <button className="btn btn-text btn-sm" onClick={() => open(e.attachment_path!)}>المرفق</button>}
    {e.status === 'pending' && me.can('excuses.decide') ? <span className="flex gap-1"><Action button="قبول" cls="btn btn-main btn-sm" title="قبول العذر" fn="decide_excuse" done="قُبل العذر" fields={[{ name: 'note', label: 'ملاحظة' }]} args={(v) => ({ p_id: e.id, p_approve: true, p_note: v.note })} /><Action button="رفض" cls="btn btn-bad btn-sm" title="رفض العذر" fn="decide_excuse" done="رُفض العذر" fields={[{ name: 'note', label: 'السبب', required: true }]} args={(v) => ({ p_id: e.id, p_approve: false, p_note: v.note })} /></span> : <StatusTag of={REQUEST} value={e.status} />}</div>)}</Show></Section>
}

function Staff() {
  const me = useMe(), { run, busy } = useCommand(), all = me.can('attendance.staff')
  const t = useRead<Teacher>('teachers', { columns: 'id, full_name, active', order: 'full_name', eq: { active: true, ...(all ? {} : { id: me.teacher_id }) } })
  const { rows } = useRead<{ teacher_id: string; date: string; check_in: string; check_out: string | null }>('staff_attendance', { gte: { date: addDays(today(), -30) }, order: 'date.desc' })
  return <div className="space-y-5"><Section title="اليوم"><Show q={t}>{t.rows.map((x) => { const a = rows.find((r) => r.teacher_id === x.id && r.date === today()); return <div key={x.id} className="row flex-wrap"><span className="min-w-40 flex-1 font-semibold">{x.full_name}</span><span className="text-sm text-soft">{a ? `حضر ${clock(a.check_in)}${a.check_out ? `، انصرف ${clock(a.check_out)}` : ''}` : 'لم يسجّل'}</span>
    {!a?.check_out && <button className={`btn btn-sm ${a ? 'btn-line' : 'btn-main'}`} disabled={busy} onClick={() => run('staff_check', { p_teacher: x.id, p_kind: a ? 'out' : 'in' }, a ? 'سُجّل الانصراف' : 'سُجّل الحضور')}>{a ? 'تسجيل انصراف' : 'تسجيل حضور'}</button>}</div> })}</Show></Section>
    <Section title="آخر 30 يومًا">{rows.filter((r) => r.date !== today()).map((r) => <div key={r.teacher_id + r.date} className="row"><span className="flex-1">{day(r.date)}</span><span>{t.rows.find((x) => x.id === r.teacher_id)?.full_name}</span><span className="num text-sm text-soft">{clock(r.check_in)} – {clock(r.check_out)}</span></div>)}{!rows.some((r) => r.date !== today()) && <p className="p-4 text-soft">لا توجد أيام سابقة.</p>}</Section></div>
}

/** Camera check-in; works on iPhone too (no BarcodeDetector). A typed code is the fallback. */
function Scanner({ onClose }: { onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null), { run } = useCommand(), [log, setLog] = useState<string[]>([]), [err, setErr] = useState(''), [code, setCode] = useState('')
  const last = useRef({ t: '', at: 0 })
  const hit = async (token: string) => {
    if (last.current.t === token && Date.now() - last.current.at < 5000) return
    last.current = { t: token, at: Date.now() }
    const r = await run<{ name: string; status: string; again: boolean }>('check_in', { p_token: token }, 'سُجّل الحضور')
    if (r?.value) { const v = r.value; navigator.vibrate?.(80); setLog((l) => [`${v.name}: ${v.again ? 'مسجّل من قبل' : ATTENDANCE[v.status]![0]}`, ...l]) }
  }
  const latest = useRef(hit); latest.current = hit
  useEffect(() => {
    let stream: MediaStream | undefined, stop = false
    const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true })!
    const tick = () => {
      if (stop) return
      const v = video.current
      if (v?.videoWidth) { const k = Math.min(1, 480 / v.videoWidth); cv.width = v.videoWidth * k; cv.height = v.videoHeight * k; cx.drawImage(v, 0, 0, cv.width, cv.height); const q = jsQR(cx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height); if (q?.data) void latest.current(q.data) }
      setTimeout(tick, 180)
    }
    const media = navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'environment' } }) ?? Promise.reject(new Error())
    media.then((s) => { stream = s; if (stop) return s.getTracks().forEach((t) => t.stop()); video.current!.srcObject = s; void video.current!.play(); tick() }).catch(() => setErr('تعذّر فتح الكاميرا. اسمح بها من إعدادات المتصفح أو اكتب رمز البطاقة.'))
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()) }
  }, [])
  return <Drawer title="مسح بطاقات الحضور" onClose={onClose}>{err ? <p className="text-rose">{err}</p> : <video ref={video} playsInline muted className="aspect-square w-full rounded-lg bg-cover object-cover" />}
    <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (code) { void hit(code); setCode('') } }}><input className="input" dir="ltr" placeholder="رمز البطاقة" aria-label="رمز البطاقة" value={code} onChange={(e) => setCode(e.target.value)} /><button className="btn btn-line">تسجيل</button></form>
    {log.length > 0 && <div className="sheet mt-4">{log.map((l, i) => <p key={i} className="row">{l}</p>)}</div>}</Drawer>
}
