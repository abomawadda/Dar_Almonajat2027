// Shell for the public pages (visitors, no sign-in).
import { Link, useNavigate } from 'react-router-dom'
import { Icon } from '@/components/ui'

export default function PublicLayout({ title, children }) {
  const nav = useNavigate()
  return (
    <div className="min-h-dvh bg-paper pb-10 md:max-w-lg md:mx-auto" dir="rtl">
      <header className="sticky top-0 z-10 bg-paper/90 backdrop-blur border-b pt-[env(safe-area-inset-top)] mb-4">
        <div className="h-14 px-3 flex items-center gap-2">
          <button onClick={() => (window.history.length > 1 ? nav(-1) : nav('/welcome'))} aria-label="رجوع" className="w-10 h-10 rounded-xl bg-card border flex items-center justify-center"><Icon name="arrow-right-linear" /></button>
          <h1 className="flex-1 text-center text-[17px] font-extrabold">{title}</h1>
          <Link to="/welcome" aria-label="الرئيسية" className="w-10 h-10 rounded-xl bg-card border flex items-center justify-center"><Icon name="home-smile-bold-duotone" /></Link>
        </div>
      </header>
      <div className="px-4">{children}</div>
    </div>
  )
}
