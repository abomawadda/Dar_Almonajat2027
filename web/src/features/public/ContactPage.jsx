import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Card, Field, Input, Segmented, Textarea } from '@/components/ui'
import { useAuth } from '@/context/AuthProvider'
import { useAction } from '@/hooks/useAction'
import { INQUIRY_TYPES, sendInquiry } from '@/services/visitors'
import PublicLayout from './PublicLayout'

export default function ContactPage() {
  const { actor } = useAuth()
  const [f, setF] = useState({ type: 'inquiry', name: actor?.name || '', phone: '', message: '' })
  const [ref, setRef] = useState(null)
  const [send, busy] = useAction(() => sendInquiry(f, actor))
  if (ref) return (
    <PublicLayout title="تواصل معنا">
      <Card className="p-6 text-center">
        <div className="text-xl font-extrabold text-ok mb-2">✓ وصلت رسالتك</div>
        <div className="text-xs text-ink-muted">رقم المتابعة</div>
        <div className="text-2xl font-extrabold font-mono tracking-widest text-gold-600 my-1" dir="ltr">{ref}</div>
        <p className="text-sm text-ink-soft leading-7">تابع الرد من <Link className="text-info font-bold" to={`/track?tab=inquiry&code=${ref}`}>صفحة المتابعة</Link> بهذا الرقم وآخر 4 أرقام من هاتفك.</p>
      </Card>
    </PublicLayout>
  )
  return (
    <PublicLayout title="تواصل معنا">
      <Card className="p-4">
        <Segmented value={f.type} onChange={(type) => setF({ ...f, type })} options={Object.entries(INQUIRY_TYPES)} />
        <Field label="الاسم" required><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="رقم الهاتف" required><Input inputMode="tel" dir="ltr" placeholder="01012345678" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="الرسالة" required><Textarea rows={5} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></Field>
        <Button block icon="plain-bold" busy={busy} onClick={async () => { const r = await send(); if (r) setRef(r) }}>إرسال</Button>
      </Card>
    </PublicLayout>
  )
}
