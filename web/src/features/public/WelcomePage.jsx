// Public landing page for visitors: about the dar, programs and times, and every public service.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Card, Icon } from '@/components/ui'
import { getPublicSite, DEFAULT_SITE } from '@/services/site'
import { waPhone } from '@/lib/format'

const ACTIONS = [
  ['/apply', 'طلب التحاق', 'user-plus-rounded-bold', 'bg-gold-50 text-gold-600'],
  ['/track', 'متابعة طلب أو رسالة', 'clipboard-list-bold', 'bg-info-soft text-info'],
  ['/visit', 'حجز زيارة', 'calendar-add-bold', 'bg-ok-soft text-ok'],
  ['/contact', 'استفسار أو شكوى', 'chat-round-dots-bold', 'bg-warn-soft text-warn'],
  ['/verify', 'التحقق من شهادة', 'diploma-verified-bold', 'bg-gold-50 text-gold-600'],
  ['/login', 'دخول المستخدمين', 'shield-user-bold', 'bg-field text-ink-soft']
]

export default function WelcomePage() {
  const [site, setSite] = useState(DEFAULT_SITE)
  useEffect(() => { getPublicSite().then(setSite).catch(() => {}) }, [])
  return (
    <div className="min-h-dvh bg-paper pb-12 md:max-w-lg md:mx-auto" dir="rtl">
      <div className="px-5 pt-[calc(env(safe-area-inset-top)+36px)] pb-6 text-center">
        <div className="w-20 h-20 mx-auto rounded-full border-2 border-gold-400 bg-gold-50 flex items-center justify-center text-4xl text-gold-600"><Icon name="book-2-bold" /></div>
        <h1 className="text-2xl font-extrabold text-gold-600 mt-3 font-quran">{site.name}</h1>
        <div className="text-sm text-ink-muted mt-1">{site.tagline}</div>
        <div className="font-quran text-lg text-gold-600 mt-4 leading-[2]">خَيْرُكُمْ مَنْ تَعَلَّمَ الْقُرْآنَ وَعَلَّمَهُ</div>
      </div>
      <div className="px-4 grid grid-cols-2 gap-2.5">
        {ACTIONS.map(([to, label, icon, tone]) => (
          <Link key={to} to={to} className="bg-card border rounded-2xl p-4 flex flex-col items-center gap-2 text-center active:scale-[.98] transition">
            <span className={`w-12 h-12 rounded-2xl flex items-center justify-center text-2xl ${tone}`}><Icon name={icon} /></span>
            <span className="text-sm font-bold">{label}</span>
          </Link>
        ))}
      </div>
      <Card className="mx-4 mt-4 p-4">
        <div className="text-sm font-extrabold mb-2">عن الدار</div>
        <p className="text-sm text-ink-soft leading-7 whitespace-pre-line">{site.about}</p>
      </Card>
      {site.programs?.length > 0 && (
        <Card className="mx-4 mt-3 p-4">
          <div className="text-sm font-extrabold mb-2">البرامج والمواعيد</div>
          {site.programs.map((p) => (
            <div key={p.name} className="flex justify-between gap-3 py-2 border-b last:border-0 text-sm"><b>{p.name}</b><span className="text-ink-muted text-left">{p.time}</span></div>
          ))}
        </Card>
      )}
      <Card className="mx-4 mt-3 p-4 text-sm space-y-2">
        <div className="font-extrabold">التواصل</div>
        {site.address && <div className="flex gap-2"><Icon name="map-point-bold" className="text-gold-500 mt-0.5" />{site.address}</div>}
        {site.phone && <a href={`tel:${site.phone}`} className="flex gap-2 text-info" dir="ltr"><Icon name="phone-bold" className="text-gold-500" />{site.phone}</a>}
        {site.whatsapp && <a href={`https://wa.me/${waPhone(site.whatsapp)}`} target="_blank" rel="noreferrer" className="flex gap-2 text-ok font-bold"><Icon name="chat-round-dots-bold" />واتساب</a>}
        {site.hours && <div className="text-ink-muted">{site.hours}</div>}
      </Card>
    </div>
  )
}
