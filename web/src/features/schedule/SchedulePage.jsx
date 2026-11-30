// الجدول والفعاليات: weekly halaqa timetable (rooms, times; staff edit with clash check) and the
// events calendar (celebrations, trips, parent meetings, holidays…).
import { useEffect, useState } from 'react'
import { useAuth } from '@/context/AuthProvider'
import { useData } from '@/context/DataProvider'
import { Page } from '@/components/layout/AppShell'
import { Badge, Button, Card, Chips, EmptyState, Field, Input, Section, Select, Sheet, Skeleton, Textarea, cx } from '@/components/ui'
import { isStaffRole } from '@/config/roles'
import { useAction } from '@/hooks/useAction'
import { DEFAULT_ROOMS, EVENT_TYPES, WEEK, createEvent, deleteEvent, saveGroupSchedule, sessionsOn, subscribeEvents } from '@/services/schedule'
import { daysUntil, fmtDate, todayKey } from '@/lib/format'

const todayName = () => WEEK[(new Date().getDay() + 1) % 7] // JS: 0=Sunday → index 1

export default function SchedulePage() {
  const [tab, setTab] = useState('week')
  return (
    <Page title="الجدول والفعاليات">
      <Chips value={tab} onChange={setTab} options={[['week', 'الجدول الأسبوعي'], ['events', 'الفعاليات']]} />
      {tab === 'week' ? <Week /> : <Events />}
    </Page>
  )
}

function Week() {
  const { actor } = useAuth()
  const { groups, students } = useData()
  const [day, setDay] = useState(todayName())
  const [edit, setEdit] = useState(null)
  const staff = isStaffRole(actor.role)
  const mineIds = actor.role === 'teacher' ? (groups || []).filter((g) => g.teacherId === actor.linkedId).map((g) => g.id)
    : actor.role === 'student' || actor.role === 'parent' ? [...new Set((students || []).map((s) => s.academicInfo?.groupId))] : null
  const visible = (groups || []).filter((g) => !mineIds || mineIds.includes(g.id))
  const [save, saving] = useAction(() => saveGroupSchedule(edit.group, edit, groups), { success: 'حُفظ الجدول' })
  if (!groups) return <Skeleton rows={4} />
  const list = sessionsOn(day, visible)
  const unscheduled = visible.filter((g) => !g.schedule?.days?.length)
  return (
    <>
      <div className="px-4 flex gap-1.5 overflow-x-auto pb-2">
        {WEEK.map((d) => <button key={d} onClick={() => setDay(d)} className={cx('shrink-0 h-9 px-3 rounded-xl text-xs font-bold border', d === day ? 'bg-gold-50 border-gold-400 text-gold-600' : 'bg-card text-ink-soft')}>{d}{d === todayName() ? ' •' : ''}</button>)}
      </div>
      <Section title={`حلقات ${day}`}>
        {!list.length ? <EmptyState icon="calendar-bold">لا حلقات في هذا اليوم</EmptyState> : list.map((g) => (
          <Card key={g.id} className="p-3 mb-2 flex items-center gap-3">
            <div className="text-center min-w-[64px]"><div className="text-sm font-extrabold text-gold-600" dir="ltr">{g.schedule.from}</div><div className="text-[11px] text-ink-muted" dir="ltr">{g.schedule.to}</div></div>
            <div className="flex-1"><b className="text-sm">{g.name}</b><div className="text-xs text-ink-muted">{g.teacherName} • {g.schedule.room}</div></div>
            {staff && <Button size="xs" variant="secondary" onClick={() => setEdit({ group: g, ...g.schedule })}>تعديل</Button>}
          </Card>
        ))}
      </Section>
      {staff && unscheduled.length > 0 && (
        <Section title="حلقات بدون جدول">
          {unscheduled.map((g) => <Card key={g.id} className="p-3 mb-2 flex justify-between items-center"><b className="text-sm">{g.name}</b><Button size="xs" onClick={() => setEdit({ group: g, days: ['السبت', 'الاثنين', 'الأربعاء'], from: '16:00', to: '18:00', room: DEFAULT_ROOMS[0] })}>تحديد الجدول</Button></Card>)}
        </Section>
      )}
      <Sheet open={!!edit} title={edit ? `جدول ${edit.group.name}` : ''} onClose={() => setEdit(null)}>
        {edit && <>
          <Field label="الأيام">
            <div className="flex flex-wrap gap-1.5">{WEEK.map((d) => (
              <button key={d} type="button" onClick={() => setEdit({ ...edit, days: edit.days.includes(d) ? edit.days.filter((x) => x !== d) : [...edit.days, d] })}
                className={cx('h-9 px-3 rounded-xl text-xs font-bold border', edit.days.includes(d) ? 'bg-gold-50 border-gold-400 text-gold-600' : 'bg-field border-transparent text-ink-muted')}>{d}</button>
            ))}</div>
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="من"><Input type="time" value={edit.from} onChange={(e) => setEdit({ ...edit, from: e.target.value })} /></Field>
            <Field label="إلى"><Input type="time" value={edit.to} onChange={(e) => setEdit({ ...edit, to: e.target.value })} /></Field>
          </div>
          <Field label="القاعة"><Select value={edit.room} onChange={(e) => setEdit({ ...edit, room: e.target.value })}>{DEFAULT_ROOMS.map((r) => <option key={r}>{r}</option>)}</Select></Field>
          <Button block busy={saving} onClick={async () => (await save()) && setEdit(null)}>حفظ</Button>
        </>}
      </Sheet>
    </>
  )
}

function Events() {
  const { actor } = useAuth()
  const [rows, setRows] = useState(null)
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ title: '', type: 'celebration', date: todayKey(), time: '', place: '', description: '' })
  const staff = isStaffRole(actor.role)
  useEffect(() => subscribeEvents(setRows), [])
  const [add, adding] = useAction(() => createEvent(f, actor), { success: 'أُضيفت الفعالية' })
  const [remove] = useAction((id) => deleteEvent(id), { success: 'حُذفت' })
  if (!rows) return <Skeleton rows={4} />
  const upcoming = rows.filter((e) => e.date >= todayKey()), past = rows.filter((e) => e.date < todayKey()).reverse()
  const Item = ({ e }) => (
    <Card className="p-3 mb-2">
      <div className="flex items-center justify-between gap-2"><b className="text-sm">{e.title}</b><Badge tone={e.date >= todayKey() ? 'info' : 'muted'}>{EVENT_TYPES[e.type]}</Badge></div>
      <div className="text-xs text-ink-soft mt-1">{fmtDate(e.date)}{e.time ? ` • ${e.time}` : ''}{e.place ? ` • ${e.place}` : ''}{e.date >= todayKey() ? ` • ${daysUntil(e.date) === 0 ? 'اليوم' : `بعد ${daysUntil(e.date)} يوم`}` : ''}</div>
      {e.description && <div className="text-xs text-ink-muted mt-1 leading-5">{e.description}</div>}
      {staff && <button className="text-[11px] text-bad underline mt-1" onClick={() => confirm('حذف الفعالية؟') && remove(e.id)}>حذف</button>}
    </Card>
  )
  return (
    <>
      <Section title="القادمة" action={staff && <Button size="xs" onClick={() => setOpen(true)}>فعالية جديدة</Button>}>
        {!upcoming.length ? <EmptyState icon="calendar-bold">لا فعاليات قادمة</EmptyState> : upcoming.map((e) => <Item key={e.id} e={e} />)}
      </Section>
      {past.length > 0 && <Section title="السابقة">{past.slice(0, 10).map((e) => <Item key={e.id} e={e} />)}</Section>}
      <Sheet open={open} title="فعالية جديدة" onClose={() => setOpen(false)}>
        <Field label="العنوان" required><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="النوع"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{Object.entries(EVENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="التاريخ"><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
          <Field label="الوقت"><Input type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></Field>
          <Field label="المكان"><Input value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} /></Field>
        </div>
        <Field label="التفاصيل"><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Button block busy={adding} onClick={async () => { if (await add()) { setOpen(false); setF({ ...f, title: '', description: '' }) } }}>إضافة</Button>
      </Sheet>
    </>
  )
}
