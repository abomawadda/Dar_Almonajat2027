import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Badge, Button, Card, Field, Input, Segmented } from '@/components/ui'
import { APP_STATUS } from '@/config/constants'
import { useAction } from '@/hooks/useAction'
import { trackApplication } from '@/services/admissions'
import { INQUIRY_STATUS, INQUIRY_TYPES, trackInquiry } from '@/services/visitors'
import { fmtDate } from '@/lib/format'
import PublicLayout from './PublicLayout'

export default function TrackPage() {
  const [params] = useSearchParams()
  const [tab, setTab] = useState(params.get('tab') === 'inquiry' ? 'inquiry' : 'application')
  const [code, setCode] = useState(params.get('code') || '')
  const [last4, setLast4] = useState('')
  const [res, setRes] = useState(null)
  const [look, busy] = useAction(() => (tab === 'application' ? trackApplication(code, last4) : trackInquiry(code, last4)))
  const st = res && (tab === 'application' ? APP_STATUS[res.status] : INQUIRY_STATUS[res.status])
  return (
    <PublicLayout title="المتابعة">
      <Segmented value={tab} onChange={(t) => { setTab(t); setRes(null) }} options={[['application', 'طلب التحاق'], ['inquiry', 'استفسار / شكوى']]} />
      <Card className="p-4 mt-3">
        <Field label="رقم المتابعة"><Input dir="ltr" className="font-mono uppercase" maxLength={8} value={code} onChange={(e) => setCode(e.target.value)} /></Field>
        <Field label="آخر 4 أرقام من الهاتف المسجّل"><Input dir="ltr" inputMode="numeric" maxLength={4} value={last4} onChange={(e) => setLast4(e.target.value)} /></Field>
        <Button block busy={busy} onClick={async () => setRes((await look()) || null)}>عرض الحالة</Button>
      </Card>
      {res && (
        <Card className="p-5 mt-3">
          <div className="flex items-center justify-between">
            <b>{tab === 'application' ? `طلب ${res.firstName}` : INQUIRY_TYPES[res.type]}</b>
            <Badge tone={st?.tone}>{st?.label || res.status}</Badge>
          </div>
          {res.note && <div className="text-sm text-ink-soft mt-2">{res.note}</div>}
          {(res.replies || []).map((r, i) => (
            <div key={i} className="mt-3 p-3 rounded-xl bg-field text-sm"><div className="text-[11px] text-ink-muted mb-1">رد الإدارة • {fmtDate(r.at, { day: 'numeric', month: 'short' })}</div>{r.text}</div>
          ))}
          {res.updatedAt && <div className="text-[11px] text-ink-muted mt-3">آخر تحديث: {fmtDate(res.updatedAt, { day: 'numeric', month: 'long' })}</div>}
        </Card>
      )}
    </PublicLayout>
  )
}
