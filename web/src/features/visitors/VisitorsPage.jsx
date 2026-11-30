// الاستقبال: today's visits (bookings + walk-ins) with check-in/out, upcoming bookings, and
// inquiries / complaints / suggestions with replies.
import { useEffect, useState } from 'react'
import { useAuth } from '@/context/AuthProvider'
import { Page } from '@/components/layout/AppShell'
import { Badge, Button, Card, Chips, EmptyState, Field, Input, Section, Select, Sheet, Skeleton, Textarea } from '@/components/ui'
import { useAction } from '@/hooks/useAction'
import {
  INQUIRY_STATUS, INQUIRY_TYPES, VISIT_PURPOSES, VISIT_STATUS, moveVisit, registerWalkIn, replyInquiry, subscribeInquiries, subscribeVisits
} from '@/services/visitors'
import { fmtDate, todayKey } from '@/lib/format'

const time = (iso) => (iso ? new Date(iso).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' }) : '')

export default function VisitorsPage() {
  const [tab, setTab] = useState('today')
  return (
    <Page title="الاستقبال والزوار">
      <Chips value={tab} onChange={setTab} options={[['today', 'اليوم'], ['upcoming', 'الحجوزات القادمة'], ['inquiries', 'الاستفسارات والشكاوى']]} />
      {tab === 'today' && <Today />}
      {tab === 'upcoming' && <Upcoming />}
      {tab === 'inquiries' && <Inquiries />}
    </Page>
  )
}

function VisitCard({ v, actor }) {
  const [move, busy] = useAction((a) => moveVisit(v, a, actor))
  const st = VISIT_STATUS[v.status]
  return (
    <Card className="p-3 mb-2">
      <div className="flex items-center justify-between gap-2">
        <div><b className="text-sm">{v.name}</b> <span className="text-xs text-ink-muted">{v.kind === 'walkin' ? '• بدون موعد' : `• ${v.slot}`}</span></div>
        <Badge tone={st.tone}>{st.label}</Badge>
      </div>
      <div className="text-xs text-ink-soft mt-1">{v.purpose}{v.host ? ` • يقابل ${v.host}` : ''}{v.people > 1 ? ` • ${v.people} أفراد` : ''}{v.phone ? ` • ` : ''}{v.phone && <a href={`tel:${v.phone}`} className="text-info" dir="ltr">{v.phone}</a>}</div>
      {(v.checkInAt || v.checkOutAt) && <div className="text-[11px] text-ink-muted mt-1">دخول {time(v.checkInAt)}{v.checkOutAt ? ` • خروج ${time(v.checkOutAt)}` : ''}</div>}
      {v.note && <div className="text-[11px] text-ink-muted mt-1">{v.note}</div>}
      <div className="flex gap-1.5 mt-2">
        {v.status === 'requested' && <Button size="xs" busy={busy} onClick={() => move('confirm')}>تأكيد</Button>}
        {(v.status === 'requested' || v.status === 'confirmed') && v.date === todayKey() && <Button size="xs" busy={busy} onClick={() => move('checkin')}>وصل</Button>}
        {v.status === 'inside' && <Button size="xs" busy={busy} onClick={() => move('checkout')}>خرج</Button>}
        {!['done', 'cancelled'].includes(v.status) && <Button size="xs" variant="secondary" busy={busy} onClick={() => move('cancel')}>إلغاء</Button>}
      </div>
    </Card>
  )
}

function Today() {
  const { actor } = useAuth()
  const [rows, setRows] = useState(null)
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ name: '', phone: '', purpose: VISIT_PURPOSES[0], host: '', note: '' })
  useEffect(() => subscribeVisits([['date', '==', todayKey()]], setRows), [])
  const [add, adding] = useAction(() => registerWalkIn(f, actor), { success: 'سُجّل دخول الزائر' })
  if (!rows) return <Skeleton rows={4} />
  const inside = rows.filter((v) => v.status === 'inside').length
  return (
    <Section title={`زيارات اليوم (${rows.length}) • داخل الدار الآن: ${inside}`} action={<Button size="xs" onClick={() => setOpen(true)}>تسجيل زائر</Button>}>
      {!rows.length ? <EmptyState icon="users-group-rounded-bold">لا زيارات اليوم</EmptyState> : rows.map((v) => <VisitCard key={v.id} v={v} actor={actor} />)}
      <Sheet open={open} title="زائر بدون موعد" onClose={() => setOpen(false)}>
        <Field label="الاسم" required><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="الهاتف"><Input inputMode="tel" dir="ltr" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="الغرض"><Select value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })}>{VISIT_PURPOSES.map((p) => <option key={p}>{p}</option>)}</Select></Field>
        </div>
        <Field label="يقابل"><Input value={f.host} onChange={(e) => setF({ ...f, host: e.target.value })} placeholder="مثال: المدير" /></Field>
        <Button block busy={adding} onClick={async () => { if (await add()) { setOpen(false); setF({ ...f, name: '', phone: '', host: '' }) } }}>تسجيل الدخول</Button>
      </Sheet>
    </Section>
  )
}

function Upcoming() {
  const { actor } = useAuth()
  const [rows, setRows] = useState(null)
  useEffect(() => subscribeVisits([['date', '>', todayKey()]], setRows), [])
  if (!rows) return <Skeleton rows={4} />
  const list = rows.filter((v) => v.kind === 'booking' && v.status !== 'cancelled').sort((a, b) => (a.date > b.date ? 1 : -1))
  return (
    <Section>
      {!list.length ? <EmptyState icon="calendar-bold">لا حجوزات قادمة</EmptyState> : list.map((v) => (
        <div key={v.id}><div className="text-xs font-bold text-ink-muted mt-2 mb-1">{fmtDate(v.date)}</div><VisitCard v={v} actor={actor} /></div>
      ))}
    </Section>
  )
}

function Inquiries() {
  const { actor } = useAuth()
  const [rows, setRows] = useState(null)
  const [filter, setFilter] = useState('active')
  const [open, setOpen] = useState(null)
  const [text, setText] = useState('')
  useEffect(() => subscribeInquiries(setRows), [])
  const [reply, busy] = useAction((close) => replyInquiry(open, text, close, actor), { success: 'تم' })
  if (!rows) return <Skeleton rows={4} />
  const list = rows.filter((r) => (filter === 'active' ? r.status !== 'closed' : r.status === 'closed'))
  return (
    <>
      <Chips value={filter} onChange={setFilter} options={[['active', `مفتوحة (${rows.filter((r) => r.status !== 'closed').length})`], ['closed', 'مغلقة']]} />
      <Section>
        {!list.length ? <EmptyState icon="chat-round-dots-bold">لا توجد رسائل</EmptyState> : list.map((r) => (
          <Card key={r.id} className="p-3 mb-2" onClick={() => { setOpen(r); setText('') }}>
            <div className="flex items-center justify-between"><b className="text-sm">{INQUIRY_TYPES[r.type]} — {r.name}</b><Badge tone={INQUIRY_STATUS[r.status].tone}>{INQUIRY_STATUS[r.status].label}</Badge></div>
            <div className="text-xs text-ink-soft mt-1 line-clamp-2">{r.message}</div>
            <div className="text-[11px] text-ink-muted mt-1 font-mono" dir="ltr">{r.ref} • {r.phone}</div>
          </Card>
        ))}
      </Section>
      <Sheet open={!!open} title={open ? `${INQUIRY_TYPES[open.type]} — ${open.name}` : ''} onClose={() => setOpen(null)}>
        {open && <>
          <div className="p-3 rounded-xl bg-field text-sm whitespace-pre-wrap">{open.message}</div>
          <a className="block text-xs text-info mt-1" href={`tel:${open.phone}`} dir="ltr">{open.phone}</a>
          {(open.replies || []).map((x, i) => <div key={i} className="mt-2 p-2.5 rounded-xl border text-sm"><div className="text-[11px] text-ink-muted">{x.by} • {fmtDate(x.at, { day: 'numeric', month: 'short' })}</div>{x.text}</div>)}
          {open.status !== 'closed' && <>
            <Field label="الرد (يظهر للمرسل في صفحة المتابعة)"><Textarea value={text} onChange={(e) => setText(e.target.value)} /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Button busy={busy} disabled={!text.trim()} onClick={async () => (await reply(false)) && setOpen(null)}>إرسال الرد</Button>
              <Button variant="secondary" busy={busy} onClick={async () => (await reply(true)) && setOpen(null)}>{text.trim() ? 'رد وإغلاق' : 'إغلاق'}</Button>
            </div>
          </>}
        </>}
      </Sheet>
    </>
  )
}
