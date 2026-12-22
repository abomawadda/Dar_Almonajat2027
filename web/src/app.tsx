import { Award, Bell, CalendarDays, ChartColumn, ClipboardCheck, ConciergeBell, GraduationCap, House, Medal, Menu, MessageCircle, Megaphone, ReceiptText, Settings as Cog, UserPlus, Users, WalletCards, WifiOff, type LucideIcon } from 'lucide-react'
import { Component, lazy, Suspense, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router'
import { useAuth, useFn, useMe } from '@/core/data'
import type { Pulse } from '@/core/models'
import { useOutbox } from '@/core/outbox'
import { Drawer, Loading } from '@/ui'
import { Toasts } from '@/ui/toast'
import { Home } from './modules/home'
import * as Pub from './modules/public'

const loaders = new Set<() => Promise<unknown>>()
const page = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) => { loaders.add(load); return lazy(async () => ({ default: (await load())[name] })) }
const students = () => import('./modules/students'), exams = () => import('./modules/exams'), comms = () => import('./modules/comms'), office = () => import('./modules/office'), finance = () => import('./modules/finance'), reports = () => import('./modules/reports')

// ── The registry: one line adds a screen to the router, the menu and the guard ──
type M = ReturnType<typeof useMe>
const role = (...r: string[]) => (m: M) => r.includes(m.role), can = (...p: string[]) => (m: M) => p.some(m.can), any = () => true, notOffice = (m: M) => m.role !== 'accountant' && m.role !== 'secretary'
interface Screen { path: string; view: ComponentType; allow: (m: M) => boolean; menu?: [label: string, icon: LucideIcon, group: string]; badge?: keyof Pulse }
const SCREENS: Screen[] = [
  { path: '/', view: Home, allow: any, menu: ['اليوم', House, ''] },
  { path: '/students', view: page(students, 'Students'), allow: can('students.all', 'hifz.record'), menu: ['الطلاب', Users, 'التعليم'] },
  { path: '/students/:id', view: page(students, 'StudentProfile'), allow: any },
  { path: '/recite/:id', view: page(() => import('./modules/recite'), 'Recite'), allow: can('hifz.record') },
  { path: '/attendance', view: page(() => import('./modules/attendance'), 'Attendance'), allow: (m) => m.can('attendance.record') || role('parent', 'student')(m), menu: ['الحضور', ClipboardCheck, 'التعليم'], badge: 'excuses' },
  { path: '/exams', view: page(exams, 'Exams'), allow: notOffice, menu: ['الاختبارات', GraduationCap, 'التعليم'] },
  { path: '/exams/:id', view: page(exams, 'ExamDetail'), allow: (m) => m.can('exams.manage') || m.role === 'examiner' },
  { path: '/certificates', view: page(exams, 'Certificates'), allow: (m) => notOffice(m) && m.role !== 'examiner', menu: ['الشهادات', Award, 'التعليم'] },
  { path: '/certificates/:id', view: page(exams, 'CertificateView'), allow: any },
  { path: '/honor', view: page(() => import('./modules/honor'), 'Honor'), allow: (m) => notOffice(m) && m.role !== 'examiner', menu: ['لوحة الشرف', Medal, 'التعليم'], badge: 'redemptions' },
  { path: '/schedule', view: page(office, 'Schedule'), allow: any, menu: ['الجدول', CalendarDays, 'التعليم'] },
  { path: '/reports', view: page(reports, 'Reports'), allow: can('reports.view'), menu: ['التقارير', ChartColumn, 'التعليم'] },
  { path: '/reports/:id', view: page(reports, 'MonthlyReport'), allow: any },
  { path: '/news', view: page(comms, 'News'), allow: any, menu: ['الأخبار والتعميمات', Megaphone, 'التواصل'], badge: 'acks' },
  { path: '/messages', view: page(comms, 'Messages'), allow: (m) => m.can('messages.office') || role('teacher', 'parent')(m), menu: ['الرسائل', MessageCircle, 'التواصل'], badge: 'messages' },
  { path: '/messages/:id', view: page(comms, 'Messages'), allow: (m) => m.can('messages.office') || role('teacher', 'parent')(m) },
  { path: '/notifications', view: page(comms, 'Notifications'), allow: any, menu: ['الإشعارات', Bell, 'التواصل'], badge: 'unread' },
  { path: '/admissions', view: page(office, 'Admissions'), allow: can('admissions.view'), menu: ['طلبات الالتحاق', UserPlus, 'الإدارة'], badge: 'applications' },
  { path: '/reception', view: page(office, 'Reception'), allow: can('reception.manage'), menu: ['الاستقبال', ConciergeBell, 'الإدارة'], badge: 'inquiries' },
  { path: '/finance', view: page(finance, 'Finance'), allow: can('finance.view'), menu: ['المالية', WalletCards, 'الإدارة'] },
  { path: '/billing', view: page(finance, 'BillingPage'), allow: role('parent'), menu: ['الرسوم', ReceiptText, 'الإدارة'] },
  { path: '/settings', view: page(() => import('./modules/settings'), 'Settings'), allow: any, menu: ['الإعدادات', Cog, 'الإدارة'] }
]
const SHORT: Record<string, string> = { '/honor': 'الشرف', '/admissions': 'الطلبات' }
const DOCK: Record<string, string[]> = { teacher: ['/', '/students', '/attendance', '/messages'], parent: ['/', '/attendance', '/messages', '/billing'], student: ['/', '/exams', '/honor', '/attendance'], accountant: ['/', '/finance', '/students', '/notifications'], secretary: ['/', '/admissions', '/reception', '/students'], examiner: ['/', '/exams', '/schedule', '/notifications'] }

function Shell({ children }: { children: ReactNode }) {
  const me = useMe(), { data: p } = useFn<Pulse>('pulse', {}, { every: 60_000 }), box = useOutbox(), [open, setOpen] = useState(false), { pathname } = useLocation(), [online, setOnline] = useState(navigator.onLine)
  useEffect(() => { setOpen(false); scrollTo(0, 0) }, [pathname])
  useEffect(() => { const f = () => setOnline(navigator.onLine); addEventListener('online', f); addEventListener('offline', f); return () => { removeEventListener('online', f); removeEventListener('offline', f) } }, [])
  // fetch the remaining screens once things are quiet, so they open without a connection
  useEffect(() => { const t = setTimeout(() => loaders.forEach((l) => void l().catch(() => {})), 3000); return () => clearTimeout(t) }, [])
  const items = SCREENS.filter((s) => s.menu && s.allow(me)), n = (s: Screen) => (s.badge && p?.[s.badge]) || 0
  const menu = (dark: boolean) => ['', 'التعليم', 'التواصل', 'الإدارة'].map((g) => { const list = items.filter((s) => s.menu![2] === g); return list.length > 0 && <div key={g} className="mb-3">{g && <p className={`px-3 pb-1 pt-2 text-sm ${dark ? 'text-[#9dc0b5]' : 'text-soft'}`}>{g}</p>}{list.map((s) => { const [label, Icon] = s.menu!; return <NavLink key={s.path} to={s.path} end={s.path === '/'} className={({ isActive }) => `flex items-center gap-3 rounded-md px-3 font-semibold ${dark ? 'min-h-[2.2rem]' : 'min-h-11'} ${dark ? (isActive ? 'bg-page text-ink' : 'text-white hover:bg-cover-2') : isActive ? 'bg-leaf-soft text-cover' : 'hover:bg-page'}`}><Icon className="size-[1.15rem] shrink-0" />{label}{n(s) > 0 && <span className="num ms-auto rounded bg-saffron px-1.5 text-xs text-ink">{n(s)}</span>}</NavLink> })}</div> })
  const dock = (DOCK[me.role] ?? ['/', '/students', '/attendance', '/admissions']).map((x) => items.find((s) => s.path === x)).filter((s): s is Screen => !!s)
  const failed = box.filter((b) => b.error).length
  return <div className="lg:ps-60">
    <aside className="no-print fixed inset-y-0 start-0 z-20 hidden w-60 flex-col bg-cover text-white lg:flex"><Link to="/" className="px-6 py-5 font-head text-lg font-semibold">دار المناجاة</Link><nav className="flex-1 overflow-y-auto px-3 [scrollbar-color:var(--color-cover-2)_transparent]">{menu(true)}</nav><p className="border-t border-cover-2 px-6 py-3 text-sm">{me.full_name}<span className="block text-[#9dc0b5]">{me.role_label}</span></p></aside>
    <header className="no-print sticky top-0 z-10 flex items-center justify-between bg-cover px-4 py-2.5 text-white lg:hidden"><Link to="/" className="font-head font-semibold">دار المناجاة</Link><Link to="/notifications" className="relative grid size-10 place-items-center" aria-label={`الإشعارات${p?.unread ? `، ${p.unread} جديد` : ''}`}><Bell className="size-5" />{!!p?.unread && <span className="absolute end-1.5 top-1.5 size-2.5 rounded-full bg-saffron" />}</Link></header>
    {(!online || box.length > 0) && <Link to="/settings" className={`no-print flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold ${failed ? 'bg-rose-soft text-rose' : 'bg-saffron-soft text-saffron-ink'}`} role="status"><WifiOff className="size-4" />{failed ? `${failed} عملية لم يقبلها الخادم. راجعها` : `${online ? '' : 'أنت غير متصل. '}${box.length ? `${box.length} عملية محفوظة على الجهاز بانتظار الإرسال` : 'الحضور والتسميع يُحفظان على الجهاز ويُرسلان لاحقًا'}`}</Link>}
    <main className="px-4 pb-28 pt-6 lg:px-8 lg:pb-12">{children}</main>
    <nav className="no-print fixed inset-x-0 bottom-0 z-20 flex border-t bg-sheet pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="التنقل الرئيسي">{dock.map((s) => { const [label, Icon] = s.menu!; return <NavLink key={s.path} to={s.path} end={s.path === '/'} className={({ isActive }) => `relative flex h-16 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-semibold ${isActive ? 'text-leaf' : 'text-soft'}`}><Icon className="size-5" />{SHORT[s.path] ?? label}{n(s) > 0 && <span className="absolute end-1/4 top-2 size-2 rounded-full bg-saffron" />}</NavLink> })}<button className="flex h-16 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-semibold text-soft" onClick={() => setOpen(true)}><Menu className="size-5" />المزيد</button></nav>
    {open && <Drawer title={me.full_name} onClose={() => setOpen(false)}>{menu(false)}</Drawer>}
  </div>
}

function Guard({ s }: { s: Screen }) {
  const me = useMe(), View = s.view
  if (!s.allow(me)) return <div className="py-16 text-center"><h1>هذه الشاشة ليست ضمن صلاحياتك</h1><Link className="btn btn-main mt-4" to="/">العودة إلى اليوم</Link></div>
  return <View />
}
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  override render() { return this.state.failed ? <div className="py-16 text-center"><h1>تعذّر عرض هذه الشاشة</h1><p className="mt-2 text-soft">قد يكون صدر تحديث جديد. أعد تحميل الصفحة، وما حفظته لم يُفقد.</p><button className="btn btn-main mt-4" onClick={() => location.reload()}>إعادة التحميل</button></div> : this.props.children }
}
const Splash = ({ children }: { children: ReactNode }) => <div className="grid min-h-dvh place-items-center bg-cover p-6 text-center text-white"><div><p className="font-head text-2xl font-semibold">دار المناجاة</p><div className="mt-3 text-[#cfe3db]">{children}</div></div></div>

function Private() {
  const a = useAuth(), { pathname } = useLocation()
  if (a.state === 'loading') return <Splash>جارٍ الفتح…</Splash>
  if (a.state === 'error') return <Splash><p>{a.message}</p><button className="btn mt-4 border-white/40" onClick={a.reload}>إعادة المحاولة</button></Splash>
  if (a.state === 'out') return <Navigate to={pathname === '/' ? '/welcome' : '/login'} replace />
  if (a.state === 'unlinked') return <Navigate to="/join" replace />
  return <Shell key={a.me.id}><Boundary key={pathname}><Suspense fallback={<Loading />}><Routes>{SCREENS.map((s) => <Route key={s.path} path={s.path} element={<Guard s={s} />} />)}<Route path="*" element={<Navigate to="/" replace />} /></Routes></Suspense></Boundary></Shell>
}
export const App = () => <BrowserRouter><Routes>
  <Route path="/welcome" element={<Pub.Welcome />} /><Route path="/apply" element={<Pub.Apply />} /><Route path="/visit" element={<Pub.Visit />} /><Route path="/contact" element={<Pub.Contact />} /><Route path="/track" element={<Pub.Track />} />
  <Route path="/verify" element={<Pub.Verify />} /><Route path="/verify/:code" element={<Pub.Verify />} /><Route path="/login" element={<Pub.Login />} /><Route path="/join" element={<Pub.Join />} /><Route path="*" element={<Private />} />
</Routes><Toasts /></BrowserRouter>
