import { useState } from 'react'
import { Button, Card, Field, Input, Select, Textarea } from '@/components/ui'
import { useAction } from '@/hooks/useAction'
import { VISIT_PURPOSES, VISIT_SLOTS, bookVisit } from '@/services/visitors'
import { addDays, todayKey } from '@/lib/format'
import PublicLayout from './PublicLayout'

export default function VisitPage() {
  const [f, setF] = useState({ name: '', phone: '', purpose: VISIT_PURPOSES[0], date: todayKey(addDays(1)), slot: VISIT_SLOTS[0], people: 1, note: '' })
  const [done, setDone] = useState(false)
  const [book, busy] = useAction(() => bookVisit(f))
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  if (done) return <PublicLayout title="حجز زيارة"><Card className="p-6 text-center"><div className="text-xl font-extrabold text-ok mb-2">✓ تم استلام طلب الزيارة</div><p className="text-sm text-ink-soft leading-7">سنتواصل معك على <b dir="ltr">{f.phone}</b> لتأكيد الموعد: {f.date} — {f.slot}</p></Card></PublicLayout>
  return (
    <PublicLayout title="حجز زيارة">
      <Card className="p-4">
        <Field label="الاسم" required><Input value={f.name} onChange={set('name')} /></Field>
        <Field label="رقم الهاتف" required><Input inputMode="tel" dir="ltr" placeholder="01012345678" value={f.phone} onChange={set('phone')} /></Field>
        <Field label="الغرض"><Select value={f.purpose} onChange={set('purpose')}>{VISIT_PURPOSES.map((p) => <option key={p}>{p}</option>)}</Select></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="التاريخ"><Input type="date" min={todayKey()} value={f.date} onChange={set('date')} /></Field>
          <Field label="عدد الأفراد"><Select value={f.people} onChange={set('people')}>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</Select></Field>
        </div>
        <Field label="الموعد"><Select value={f.slot} onChange={set('slot')}>{VISIT_SLOTS.map((s) => <option key={s}>{s}</option>)}</Select></Field>
        <Field label="ملاحظة"><Textarea value={f.note} onChange={set('note')} placeholder="اختياري" /></Field>
        <Button block icon="calendar-add-bold" busy={busy} onClick={async () => (await book()) && setDone(true)}>إرسال طلب الزيارة</Button>
      </Card>
    </PublicLayout>
  )
}
