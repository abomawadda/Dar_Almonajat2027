import { useState } from 'react'
import { useCommand, useFn, useMe, useRead } from '@/core/data'
import { firstName, month, monthName, num, shortDate, today } from '@/core/format'
import { REQUEST } from '@/core/models'
import { Action, Choice, Page, Section, Show, StatusTag, Tabs, Tag, useRoster, useTab, type FieldSpec } from '@/ui'

type T = 'board' | 'rewards' | 'competitions'
export function Honor() {
  const [tab] = useTab<T>('board')
  return <Page title="لوحة الشرف"><Tabs<T> first="board" items={[['board', 'الترتيب'], ['rewards', 'الجوائز'], ['competitions', 'المسابقات']]} />{tab === 'board' ? <Board /> : tab === 'rewards' ? <Rewards /> : <Competitions />}</Page>
}

function Board() {
  const r = useRoster(), [span, setSpan] = useState<'month' | 'all'>('month'), [circle, setCircle] = useState('')
  const q = useFn<{ student_id: string; name: string; circle: string; score: number; rank: number }[]>('honor_board', { p_month: span === 'month' ? month() : null, p_circle: circle || null })
  const mine = new Set(r.students.map((s) => s.id)), family = r.students.length < 10, rows = q.data ?? [], top = rows[0]?.score ?? 1
  return <><div className="flex flex-wrap gap-2"><Choice label="المدة" value={span} onChange={setSpan} options={[['month', monthName(month())], ['all', 'كل الوقت']]} /><select className="input w-auto" aria-label="الحلقة" value={circle} onChange={(e) => setCircle(e.target.value)}><option value="">كل الحلقات</option>{r.circles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
    <Section><Show q={q} empty={!rows.length && 'لا توجد نقاط في هذه المدة بعد.'}>{rows.map((x) => <div key={x.student_id} className={`row ${family && mine.has(x.student_id) ? 'bg-saffron-soft' : ''}`}><span className={`num w-8 text-center font-head text-lg font-semibold ${x.rank <= 3 ? 'text-saffron-ink' : 'text-soft'}`}>{x.rank}</span><span className="min-w-0 flex-1"><span className="flex justify-between gap-2"><b className="font-semibold">{x.name}</b><b className="num">{num(x.score)}</b></span><span className="mt-1 block h-1.5 rounded bg-page"><span className={`block h-full rounded ${x.rank <= 3 ? 'bg-saffron' : 'bg-leaf'}`} style={{ width: `${(x.score / top) * 100}%` }} /></span><span className="text-sm text-soft">{x.circle}</span></span></div>)}</Show></Section></>
}

interface Reward { id: string; name: string; cost: number; stock: number | null; active: boolean }
interface Redemption { id: string; student_id: string; reward_name: string; cost: number; status: string; created_at: string }
function Rewards() {
  const me = useMe(), r = useRoster(), { run, busy } = useCommand(), manage = me.can('rewards.manage'), family = me.role === 'parent' || me.role === 'student'
  const q = useRead<Reward>('rewards', { order: 'cost' }), { rows: reqs } = useRead<Redemption>('redemptions', { order: 'created_at.desc', limit: 100 })
  const { rows: points } = useRead<{ student_id: string; delta: number }>('points_ledger', { columns: 'student_id, delta', limit: 5000 }, family)
  const balance = (id: string) => points.filter((p) => p.student_id === id).reduce((n, p) => n + p.delta, 0)
  const fields = (w?: Reward): FieldSpec[] => [{ name: 'name', label: 'الجائزة', required: true, value: w?.name }, { name: 'cost', label: 'التكلفة بالنقاط', type: 'number', min: 1, required: true, value: w?.cost }, { name: 'stock', label: 'الكمية', type: 'number', min: 0, value: w?.stock, hint: 'اتركها فارغة إن كانت غير محدودة.' }, { name: 'active', label: 'متاحة للطلب', type: 'check', value: w?.active ?? true }]
  const shown = q.rows.filter((w) => manage || w.active)
  return <>{family && r.students.map((s) => <p key={s.id}>رصيد {s.full_name}: <b className="num font-head text-lg">{num(balance(s.id))}</b> نقطة</p>)}
    <Section title="الجوائز" action={manage && <Action button="إضافة جائزة" cls="btn btn-text btn-sm" title="جائزة جديدة" fn="save_reward" fields={fields()} args={(v) => ({ p_id: null, p_name: v.name, p_cost: v.cost, p_stock: v.stock, p_active: v.active })} done="أُضيفت الجائزة" />}><Show q={q} empty={!shown.length && 'لا توجد جوائز بعد.'}>{shown.map((w) => <div key={w.id} className="row flex-wrap"><span className="min-w-36 flex-1"><b className="font-semibold">{w.name}</b>{!w.active && <> <Tag>موقوفة</Tag></>}<span className="block text-sm text-soft">{w.stock == null ? 'متوفرة' : w.stock ? `المتبقي ${w.stock}` : 'نفدت'}</span></span><b className="num">{num(w.cost)} نقطة</b>
      {manage && <Action button="تعديل" cls="btn btn-text btn-sm" title={w.name} fn="save_reward" fields={fields(w)} args={(v) => ({ p_id: w.id, p_name: v.name, p_cost: v.cost, p_stock: v.stock, p_active: v.active })} done="حُفظت الجائزة" />}
      {family && r.students.map((s) => <button key={s.id} className="btn btn-line btn-sm" disabled={busy || w.stock === 0 || balance(s.id) < w.cost} onClick={() => run('request_reward', { p_reward: w.id, p_student: s.id }, 'أُرسل الطلب للإدارة')}>طلب{r.students.length > 1 && ` لـ${firstName(s.full_name)}`}</button>)}</div>)}</Show></Section>
    {reqs.length > 0 && <Section title="الطلبات">{reqs.map((x) => { const act = (a: string, t: string, done: string, cls: string) => <button className={`btn btn-sm ${cls}`} disabled={busy} onClick={() => run('decide_redemption', { p_id: x.id, p_action: a }, done)}>{t}</button>
      return <div key={x.id} className="row flex-wrap"><span className="min-w-40 flex-1"><b className="font-semibold">{x.reward_name}</b><span className="block text-sm text-soft">{r.name(x.student_id)}، {num(x.cost)} نقطة، {shortDate(x.created_at)}</span></span>{manage && x.status === 'pending' ? <>{act('approve', 'موافقة', 'تمت الموافقة وخُصمت النقاط', 'btn-main')}{act('reject', 'رفض', 'رُفض الطلب', 'btn-bad')}</> : manage && x.status === 'approved' ? act('deliver', 'تسليم', 'سُجّل التسليم', 'btn-line') : <StatusTag of={REQUEST} value={x.status} />}</div> })}</Section>}</>
}

interface Competition { id: string; title: string; description: string | null; starts_on: string; ends_on: string; status: string }
interface Entry { competition_id: string; student_id: string; score: number | null; rank: number | null }
function Competitions() {
  const me = useMe(), r = useRoster(), { run, busy } = useCommand(), manage = me.can('rewards.manage')
  const q = useRead<Competition>('competitions', { order: 'starts_on.desc' }), { rows: en } = useRead<Entry>('competition_entries')
  const canJoin = manage || me.role === 'teacher' || me.role === 'parent' || me.role === 'student'
  return <><div className="flex justify-end">{manage && <Action button="مسابقة جديدة" title="مسابقة جديدة" fn="save_competition" done="نُشرت المسابقة" args={(v) => ({ p_id: null, p_title: v.title, p_description: v.description, p_starts: v.starts, p_ends: v.ends })} fields={[{ name: 'title', label: 'العنوان', required: true }, { name: 'description', label: 'الشروط والتفاصيل', type: 'textarea' }, { name: 'starts', label: 'تبدأ', type: 'date', required: true, value: today() }, { name: 'ends', label: 'تنتهي', type: 'date', required: true }]} />}</div>
    <Show q={q} empty={!q.rows.length && 'لا توجد مسابقات الآن.'}>{q.rows.map((c) => { const list = en.filter((e) => e.competition_id === c.id).sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99)), out = r.students.filter((s) => !list.some((e) => e.student_id === s.id)), open = c.status === 'open'
      return <Section key={c.id} title={c.title} action={open && manage && list.length > 0 && <Action button="رصد وإغلاق" cls="btn btn-text btn-sm" title={`نتائج ${c.title}`} intro="يُرتَّب المشاركون وتُمنح نقاط المراكز الثلاثة الأولى. اترك الدرجة فارغة لمن لم يحضر." fn="close_competition" done="أُعلنت النتائج" fields={list.map((e) => ({ name: e.student_id, label: r.name(e.student_id), type: 'number', min: 0 }))} args={(v) => ({ p_id: c.id, p_scores: Object.fromEntries(Object.entries(v).filter(([, x]) => x != null)) })} />}>
        <div className="row flex-wrap"><p className="min-w-52 flex-1">{c.description}<span className="block text-sm text-soft">من {shortDate(c.starts_on)} إلى {shortDate(c.ends_on)}</span></p>{open && canJoin && out.length > 0 && (out.length <= 3 ? out.map((s) => <button key={s.id} className="btn btn-main btn-sm" disabled={busy} onClick={() => run('join_competition', { p_id: c.id, p_student: s.id }, 'سُجّلت المشاركة')}>اشتراك {firstName(s.full_name)}</button>) : <Action button="تسجيل طالب" cls="btn btn-line btn-sm" title="تسجيل في المسابقة" fn="join_competition" done="سُجّلت المشاركة" fields={[{ name: 'student', label: 'الطالب', type: 'select', required: true, options: out.map((s) => [s.id, s.full_name]) }]} args={(v) => ({ p_id: c.id, p_student: v.student })} />)}{!open && <Tag>انتهت</Tag>}</div>
        {list.map((e) => <div key={e.student_id} className="row"><span className="flex-1">{r.name(e.student_id)}</span>{e.rank && <Tag tone={e.rank <= 3 ? 'saffron' : 'mute'}>المركز {e.rank}</Tag>}{e.score != null && <b className="num">{e.score}</b>}</div>)}
      </Section> })}</Show></>
}
