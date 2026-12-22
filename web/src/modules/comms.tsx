import { Send } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { backend } from '@/core/backend'
import { queryClient, useCommand, useMe, useRead } from '@/core/data'
import { ago, clock, dateTime, firstName, shortDate } from '@/core/format'
import { AUDIENCES, type Conversation, type Guardian, type Message, type News as Item, type Notification } from '@/core/models'
import { Action, Empty, Page, Section, Show, Tag, toast, useRoster } from '@/ui'

export function News() {
  const me = useMe(), pub = me.can('news.publish'), { run, busy } = useCommand()
  const q = useRead<Item>('news', { order: ['pinned.desc', 'created_at.desc'], limit: 60 }), { rows: acks } = useRead<{ news_id: string; profile_id: string; name: string }>('news_acks', { limit: 5000 })
  return <Page title="الأخبار والتعميمات" actions={pub && <Action button="نشر خبر" cls="btn btn-main" title="خبر أو تعميم" submit="نشر" fn="publish_news" done="نُشر" fields={[{ name: 'title', label: 'العنوان', required: true }, { name: 'body', label: 'النص', type: 'textarea', required: true }, { name: 'audience', label: 'يصل إلى', type: 'select', required: true, value: 'all', options: Object.entries(AUDIENCES) }, { name: 'needs_ack', label: 'تعميم يلزم الإقرار بقراءته', type: 'check', hint: 'يظهر لك من أقرّ بالاطلاع.' }, { name: 'pinned', label: 'تثبيت في الأعلى', type: 'check' }]} />}>
    <Show q={q} empty={!q.rows.length && 'لا توجد أخبار بعد.'}><div className="space-y-4">{q.rows.map((n) => { const who = acks.filter((a) => a.news_id === n.id), mine = who.some((a) => a.profile_id === me.id)
      return <article key={n.id} className="sheet p-5"><div className="flex flex-wrap items-start justify-between gap-2"><h2 className="text-lg">{n.title}</h2><span className="flex gap-1.5">{n.pinned && <Tag tone="saffron">مثبّت</Tag>}{n.needs_ack && <Tag tone="sky">تعميم</Tag>}{pub && <Tag>{AUDIENCES[n.audience]}</Tag>}</span></div>
        <p className="mt-2 max-w-prose whitespace-pre-line">{n.body}</p><div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-soft"><span>{n.published_by_name}، {dateTime(n.created_at)}</span>
          {n.needs_ack && !pub && (mine ? <Tag tone="leaf">أقررت بالاطلاع</Tag> : <button className="btn btn-main btn-sm" disabled={busy} onClick={() => run('ack_news', { p_id: n.id }, 'سُجّل إقرارك')}>اطلعت على التعميم</button>)}
          {n.needs_ack && pub && <details><summary className="cursor-pointer">أقرّ بالاطلاع {who.length}</summary><p className="mt-1">{who.map((w) => w.name).join('، ') || 'لا أحد بعد'}</p></details>}
          {pub && <span className="ms-auto"><Action button="حذف" cls="btn btn-bad btn-sm" title="حذف الخبر" intro={`يُحذف «${n.title}» من شاشات الجميع.`} submit="حذف الخبر" fn="delete_news" args={() => ({ p_id: n.id })} done="حُذف الخبر" /></span>}</div></article> })}</div></Show>
  </Page>
}

export function Notifications() {
  const q = useRead<Notification>('notifications', { order: 'created_at.desc', limit: 100 }), { rows: reads } = useRead<{ notification_id: string }>('notification_reads', { limit: 5000 }), go = useNavigate()
  const seen = new Set(reads.map((r) => r.notification_id)), fresh = q.rows.filter((n) => !seen.has(n.id))
  const mark = async (ids: string[]) => { if (!ids.length) return; try { await backend.call('mark_notifications_read', { p_ids: ids }); await queryClient.invalidateQueries() } catch (e) { toast((e as Error).message, 'bad') } }
  return <Page title="الإشعارات" actions={fresh.length > 0 && <button className="btn btn-line" onClick={() => mark(fresh.map((n) => n.id))}>تحديد الكل كمقروء</button>}>
    <Section><Show q={q} empty={!q.rows.length && 'لا توجد إشعارات.'}>{q.rows.map((n) => <button key={n.id} className="row w-full items-start text-start" onClick={() => { void mark(seen.has(n.id) ? [] : [n.id]); if (n.link) go(n.link) }}><span className={`mt-2 size-2.5 shrink-0 rounded-full ${seen.has(n.id) ? '' : 'bg-saffron'}`} aria-label={seen.has(n.id) ? undefined : 'غير مقروء'} /><span className="min-w-0 flex-1"><b className="font-semibold">{n.title}</b><span className="block text-soft">{n.body}</span></span><span className="shrink-0 text-sm text-soft">{ago(n.created_at)}</span></button>)}</Show></Section>
  </Page>
}

const OFFICE = 'office'
export function Messages() {
  const me = useMe(), { id } = useParams(), family = me.role === 'parent', r = useRoster()
  const q = useRead<Conversation>('conversations', { order: 'last_at.desc' }), { rows: guardians } = useRead<Guardian>('guardians', { order: 'full_name' })
  const gName = (g: string) => guardians.find((x) => x.id === g)?.full_name ?? 'ولي أمر', tName = (t: string | null) => (t ? r.circles.find((c) => c.teacher_id === t)?.teacher_name ?? 'المحفّظ' : 'إدارة الدار')
  // thread address: <guardian>~<teacher|office>
  const people: [string, string, string][] = family
    ? [[`${me.guardian_id}~${OFFICE}`, 'إدارة الدار', ''], ...[...new Set(r.students.map((s) => r.circle(s.circle_id)?.teacher_id).filter(Boolean))].map((t) => [`${me.guardian_id}~${t}`, tName(t!), 'المحفّظ'] as [string, string, string])]
    : guardians.map((g) => [`${g.id}~${me.can('messages.office') ? OFFICE : me.teacher_id}`, g.full_name, r.students.filter((s) => s.guardian_id === g.id).map((s) => firstName(s.full_name)).join('، ')])
  const [g, t] = (id ?? '').split('~'), open = q.rows.find((c) => c.guardian_id === g && (c.teacher_id ?? OFFICE) === t)
  const rest = people.filter(([k]) => !q.rows.some((c) => `${c.guardian_id}~${c.teacher_id ?? OFFICE}` === k))
  return <Page title="الرسائل"><div className="grid grid-cols-1 gap-5 lg:grid-cols-[18rem_1fr]">
    <div className={id ? 'hidden lg:block' : ''}><Section><Show q={q}>{q.rows.map((c) => { const un = family ? c.guardian_unread : c.staff_unread, k = `${c.guardian_id}~${c.teacher_id ?? OFFICE}`; return <Link key={c.id} to={`/messages/${k}`} className={`row ${k === id ? 'bg-leaf-soft' : ''}`}><span className="min-w-0 flex-1"><b className="font-semibold">{family ? tName(c.teacher_id) : gName(c.guardian_id)}</b><span className="block truncate text-sm text-soft">{c.last_message}</span></span><span className="text-end text-xs text-soft">{ago(c.last_at)}{un > 0 && <b className="mt-1 block rounded bg-saffron px-1.5 text-center text-ink">{un}</b>}</span></Link> })}
      {rest.length > 0 && <details className="border-t" open={!q.rows.length}><summary className="cursor-pointer p-4 font-semibold text-leaf">محادثة جديدة</summary>{rest.map(([k, n, s]) => <Link key={k} to={`/messages/${k}`} className="row"><span><b className="font-semibold">{n}</b>{s && <span className="block text-sm text-soft">{s}</span>}</span></Link>)}</details>}</Show></Section></div>
    {id ? <Thread key={id} guardian={g!} teacher={t === OFFICE ? null : t!} conv={open} family={family} title={family ? tName(t === OFFICE ? null : t!) : gName(g!)} /> : <div className="sheet hidden lg:block"><Empty>اختر محادثة من القائمة.</Empty></div>}
  </div></Page>
}
function Thread({ guardian, teacher, conv, family, title }: { guardian: string; teacher: string | null; conv?: Conversation; family: boolean; title: string }) {
  const [text, setText] = useState(''), { run, busy } = useCommand(), end = useRef<HTMLDivElement>(null)
  const q = useQuery({ queryKey: ['read', 'messages', conv?.id], queryFn: () => backend.read<Message>('messages', { eq: { conversation_id: conv!.id }, order: 'created_at.desc', limit: 200 }), enabled: !!conv, refetchInterval: 10_000 })
  const rows = [...(q.data ?? [])].reverse(), unread = conv ? (family ? conv.guardian_unread : conv.staff_unread) : 0
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [rows.length])
  useEffect(() => { if (conv && unread) void backend.call('read_conversation', { p_id: conv.id }).then(() => queryClient.invalidateQueries(), () => {}) }, [conv?.id, unread])
  return <section className="sheet flex h-[68dvh] flex-col"><header className="flex items-center gap-3 border-b p-4"><Link to="/messages" className="btn btn-text btn-sm lg:hidden">رجوع</Link><h2>{title}</h2></header>
    <div className="flex-1 space-y-2 overflow-y-auto p-4">{rows.map((m, i) => { const mine = m.from_family === family, d = shortDate(m.created_at); return <div key={m.id}>{(!i || shortDate(rows[i - 1]!.created_at) !== d) && <p className="my-2 text-center text-xs text-soft">{d}</p>}<div className={`w-fit max-w-[85%] rounded-lg px-3.5 py-2 ${mine ? 'bg-leaf-soft' : 'ms-auto bg-page'}`}>{!mine && <span className="text-xs text-soft">{m.sender_name}</span>}<p className="whitespace-pre-line break-words">{m.body}</p><span className="text-xs text-soft">{clock(m.created_at)}</span></div></div> })}{!conv && <Empty>ابدأ المحادثة برسالة.</Empty>}<div ref={end} /></div>
    <form className="flex gap-2 border-t p-3" onSubmit={async (e) => { e.preventDefault(); if (text.trim() && await run('send_message', { p_guardian: guardian, p_teacher: teacher, p_body: text }, 'أُرسلت الرسالة')) setText('') }}><textarea className="input !min-h-11 flex-1 resize-none" rows={1} placeholder="اكتب رسالة" aria-label="الرسالة" value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} /><button className="btn btn-main" disabled={busy || !text.trim()} aria-label="إرسال"><Send className="-scale-x-100" /></button></form>
  </section>
}
