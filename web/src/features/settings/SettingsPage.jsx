import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthProvider'
import { Page } from '@/components/layout/AppShell'
import { Avatar, Button, Card, Field, Icon, Input, ListItem, Section, Textarea, ToggleRow } from '@/components/ui'
import { useAction } from '@/hooks/useAction'
import { getPublicSite, savePublicSite } from '@/services/site'
import { disablePush, enablePush, pushAvailability, pushEnabledHere } from '@/lib/push'
import { useToast } from '@/components/ui/Toast'
import { db, firebaseConfig } from '@/lib/backend'
import { seedDemo } from '@/data/seed'
import { errorMessage } from '@/lib/format'

export default function SettingsPage() {
  const { actor, signOut, mode, resetPassword } = useAuth()
  const nav = useNavigate()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [push, setPush] = useState(pushEnabledHere())
  const pushState = pushAvailability()
  const togglePush = async (on) => {
    try {
      if (on) { await enablePush(actor); toast('فُعّلت الإشعارات على هذا الجهاز', 'success') } else { await disablePush(); toast('أُوقفت الإشعارات على هذا الجهاز', 'success') }
      setPush(on)
    } catch (e) { toast(errorMessage(e), 'error') }
  }

  const resetDemo = async () => {
    if (!confirm('سيتم حذف كل البيانات التجريبية وإعادة البيانات الافتراضية. متابعة؟')) return
    setBusy(true); db().reset(); await seedDemo(db(), { history: true }); setBusy(false)
    toast('أُعيدت البيانات التجريبية', 'success')
  }
  const changePassword = async () => {
    try { await resetPassword(actor.email); toast('أُرسل رابط تغيير كلمة المرور إلى بريدك', 'success') } catch (e) { toast(errorMessage(e), 'error') }
  }

  return (
    <Page title="الإعدادات">
      <Section>
        <Card className="p-4 flex items-center gap-3.5">
          <Avatar name={actor.name} size={56} />
          <div><div className="text-base font-extrabold">{actor.name}</div><div className="text-xs text-gold-500 font-bold mt-0.5">{actor.roleLabel}</div>{actor.email && <div className="text-xs text-ink-muted mt-0.5" dir="ltr">{actor.email}</div>}</div>
        </Card>
      </Section>
      <Section title="الحساب">
        <Card className="px-4">
          {mode === 'live' && actor.email && <ListItem onClick={changePassword} leading={<Icon name="key-minimalistic-bold" className="text-xl text-gold-500" />} title="تغيير كلمة المرور" subtitle="يُرسل رابط إلى بريدك" />}
          <ListItem onClick={() => nav('/help')} leading={<Icon name="book-2-bold" className="text-xl text-info" />} title="دليل الاستخدام" subtitle="خطوات العمل اليومية لدورك" />
          <ListItem onClick={signOut} leading={<Icon name="logout-2-bold" className="text-xl text-bad" />} title={<span className="text-bad">تسجيل الخروج</span>} />
        </Card>
      </Section>
      <Section title="الإشعارات">
        <Card className="px-4">
          <ToggleRow title="إشعارات الجوال على هذا الجهاز" subtitle={pushState.ok ? 'التسميع والحضور والرسائل والنتائج وملخص اليوم' : pushState.reason}
            checked={push} disabled={!pushState.ok} onChange={togglePush} />
        </Card>
      </Section>
      {actor.role === 'admin' && <PublicSiteEditor actor={actor} />}
      <Section title="قاعدة البيانات">
        <Card className="p-4">
          <div className="flex items-center gap-2 text-sm font-bold">
            <Icon name={mode === 'demo' ? 'test-tube-bold' : 'cloud-check-bold'} className={mode === 'demo' ? 'text-warn' : 'text-ok'} />
            {mode === 'demo' ? 'الوضع التجريبي — البيانات على هذا الجهاز فقط' : <span>متصل بمشروع <b dir="ltr">{firebaseConfig.projectId}</b></span>}
          </div>
          {mode === 'demo' && <Button variant="secondary" block className="mt-3" icon="restart-bold" busy={busy} onClick={resetDemo}>إعادة ضبط البيانات التجريبية</Button>}
        </Card>
      </Section>
      <p className="text-center text-[11px] text-ink-muted mt-6">دار المناجاة لتحفيظ القرآن الكريم • الإصدار 5.0</p>
    </Page>
  )
}

function PublicSiteEditor({ actor }) {
  const [site, setSite] = useState(null)
  useEffect(() => { getPublicSite().then(setSite).catch(() => {}) }, [])
  const [save, busy] = useAction(() => savePublicSite(site, actor), { success: 'حُفظت صفحة الدار العامة' })
  if (!site) return null
  const set = (k) => (e) => setSite({ ...site, [k]: e.target.value })
  const prog = (i, k, v) => setSite({ ...site, programs: site.programs.map((p, j) => (j === i ? { ...p, [k]: v } : p)) })
  return (
    <Section title="صفحة الدار العامة (للزوار)" action={<a href="/welcome" target="_blank" rel="noreferrer" className="text-xs font-bold text-info">معاينة</a>}>
      <Card className="p-4">
        <Field label="اسم الدار"><Input value={site.name} onChange={set('name')} /></Field>
        <Field label="الشعار"><Input value={site.tagline} onChange={set('tagline')} /></Field>
        <Field label="نبذة"><Textarea rows={4} value={site.about} onChange={set('about')} /></Field>
        <div className="text-xs font-bold text-ink-soft mb-1">البرامج والمواعيد</div>
        {site.programs.map((p, i) => (
          <div key={i} className="grid grid-cols-2 gap-2 mb-2">
            <Input placeholder="البرنامج" value={p.name} onChange={(e) => prog(i, 'name', e.target.value)} />
            <Input placeholder="الموعد" value={p.time} onChange={(e) => prog(i, 'time', e.target.value)} />
          </div>
        ))}
        <Button size="xs" variant="secondary" onClick={() => setSite({ ...site, programs: [...site.programs, { name: '', time: '' }] })}>إضافة برنامج</Button>
        <Field label="العنوان"><Input value={site.address} onChange={set('address')} /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="الهاتف"><Input dir="ltr" value={site.phone} onChange={set('phone')} /></Field>
          <Field label="واتساب"><Input dir="ltr" value={site.whatsapp} onChange={set('whatsapp')} /></Field>
        </div>
        <Field label="مواعيد العمل"><Input value={site.hours} onChange={set('hours')} /></Field>
        <Button block busy={busy} onClick={save}>حفظ</Button>
      </Card>
    </Section>
  )
}
