import { Minus, Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useCommand, useMe, useRead } from '@/core/data'
import { firstName, today } from '@/core/format'
import type { Assignment, Recitation, Student } from '@/core/models'
import { MASTERY, TRACKS, TRACK_ORDER, suggestFar, suggestMastery, suggestNear, suggestNew, type Mastery, type ProgressRow, type ReviewRow, type Track } from '@/domain/hifz'
import { label, parseRange, size, type Portion } from '@/domain/quran'
import { Choice, Khatma, Page, PortionPicker, Section, Show, Tag } from '@/ui'

interface Part { on: boolean; portion: Portion | null; memory: number; tajweed: number; vowels: number; mastery: Mastery | null }
const TONE: Record<Mastery, string> = { excellent: 'leaf', good: 'sky', average: 'saffron-ink', weak: 'rose' }

export function Recite() {
  const { id } = useParams()
  // A teacher reads the whole class, exactly as the home screen did, so any student opens without a connection.
  const mine = useMe().role === 'teacher', one = mine ? {} : { eq: { student_id: id! } }
  const only = <R extends { student_id?: string }>(q: { rows: R[]; loading: boolean; error: string | null }) => ({ ...q, rows: q.rows.filter((x) => x.student_id === id) })
  const all = useRead<Student>('students', mine ? { order: 'full_name', eq: { status: 'active' } } : { eq: { id: id! } }), s = { ...all, rows: all.rows.filter((x) => x.id === id) }
  const p = only(useRead<ProgressRow>('hifz_progress', one)), r = only(useRead<ReviewRow>('juz_reviews', one)), a = only(useRead<Assignment>('assignments', one))
  const t = only(useRead<Recitation>('recitations', { eq: { ...(mine ? {} : { student_id: id! }), date: today(), voided_at: null } }))
  const loading = s.loading || p.loading || r.loading || a.loading || t.loading
  return <Page title={s.rows[0] ? `تسميع ${s.rows[0].full_name}` : 'تسميع'}>
    <Show q={{ loading, error: s.error ?? p.error }} empty={!loading && (!s.rows[0] || !p.rows[0]) && 'الطالب غير موجود ضمن حلقاتك.'}>
      {s.rows[0] && p.rows[0] && <Session key={id} s={s.rows[0]} p={p.rows[0]} reviews={r.rows} due={a.rows} already={t.rows} />}
    </Show>
  </Page>
}

function Session({ s, p, reviews, due, already }: { s: Student; p: ProgressRow; reviews: ReviewRow[]; due: Assignment[]; already: Recitation[] }) {
  const go = useNavigate()
  const { run, busy } = useCommand()
  const session = useRef(crypto.randomUUID()) // one id for this sitting, however many times it is sent
  // What the teacher asked for last time wins; otherwise the engine proposes.
  const [parts, setParts] = useState<Record<Track, Part>>(() => {
    const engine = { new: suggestNew(p), near: suggestNear(p), far: suggestFar(p, reviews, today()) }
    return Object.fromEntries(TRACK_ORDER.map((t) => {
      const asked = parseRange(due.find((d) => d.track === t)?.ayahs), portion = asked ?? (engine[t] && { from: engine[t].from, to: engine[t].to })
      return [t, { on: !!portion && (due.length ? !!asked : t !== 'far'), portion, memory: 0, tajweed: 0, vowels: 0, mastery: null }]
    })) as unknown as Record<Track, Part>
  })
  const [next, setNext] = useState<Record<Track, Portion | null | undefined>>({ new: undefined, near: undefined, far: undefined })
  const [note, setNote] = useState('')
  const set = (t: Track, x: Partial<Part>) => setParts((o) => ({ ...o, [t]: { ...o[t], ...x } }))
  const grade = (x: Part) => x.mastery ?? suggestMastery(x.memory + x.vowels + Math.floor(x.tajweed / 2))
  const chosen = TRACK_ORDER.filter((t) => parts[t].on && parts[t].portion)
  const repeat = parts.new.on && parts.new.memory > p.max_mistakes

  // The next new portion follows from today's result until the teacher changes it.
  const auto = (() => {
    if (!parts.new.on || !parts.new.portion) return null
    if (repeat) return parts.new.portion
    const n = parts.new.portion
    return suggestNew({ ...p, pending_repeat: null, memorized: merge(p.memorized, n) })
  })()
  const nextOf = (t: Track) => (next[t] !== undefined ? next[t]! : t === 'new' && auto ? { from: auto.from, to: auto.to } : null)

  const save = async () => {
    const r = await run('record_session', {
      p_session: session.current, p_student: s.id, p_date: today(), p_note: note || null,
      p_parts: chosen.map((t) => ({ track: t, ...parts[t].portion!, memory: parts[t].memory, tajweed: parts[t].tajweed, vowels: parts[t].vowels, mastery: grade(parts[t]) })),
      p_next: TRACK_ORDER.filter((t) => nextOf(t)).map((t) => ({ track: t, ...nextOf(t)! }))
    }, `سُجّل تسميع ${firstName(s.full_name)}`)
    if (r) go(-1)
  }
  return <div className="space-y-5 pb-24">
    <div className="sheet p-4"><Khatma memorized={p.memorized} lastNew={p.last_new} weak={reviews.filter((r) => r.weak).map((r) => r.juz)} height="1.75rem" />
      {p.pending_repeat && <p className="mt-3"><Tag tone="saffron">يُعاد</Tag> {label(parseRange(p.pending_repeat)!)}: لم يُقبل في المرة السابقة.</p>}
      {already.length > 0 && <p className="mt-3 text-saffron-ink">سمّع اليوم بالفعل: {already.map((x) => label(parseRange(x.ayahs)!)).join('، ')}. الحفظ الآن يضيف جلسة ثانية.</p>}</div>
    {TRACK_ORDER.map((t) => { const x = parts[t]; return <section key={t} className="sheet p-4">
      <label className="flex cursor-pointer items-center gap-3"><input type="checkbox" className="size-5 accent-leaf" checked={x.on} onChange={(e) => set(t, { on: e.target.checked, portion: x.portion ?? { from: 6231, to: 6236 } })} /><h2>{TRACKS[t]}</h2>{x.portion && <span className="ms-auto text-sm text-soft">{label(x.portion)} ({size(x.portion)} آية)</span>}</label>
      {x.on && <div className="mt-4 space-y-4">
        <PortionPicker value={x.portion} onChange={(portion) => set(t, { portion })} />
        <div className="grid gap-3 sm:grid-cols-3">
          <Counter name="أخطاء الحفظ" track={TRACKS[t]} value={x.memory} set={(memory) => set(t, { memory })} />
          <Counter name="أخطاء التشكيل" track={TRACKS[t]} value={x.vowels} set={(vowels) => set(t, { vowels })} />
          <Counter name="أخطاء التجويد" track={TRACKS[t]} value={x.tajweed} set={(tajweed) => set(t, { tajweed })} />
        </div>
        <Choice label={`تقدير ${TRACKS[t]}`} value={grade(x)} onChange={(mastery) => set(t, { mastery })} options={(Object.keys(MASTERY) as Mastery[]).map((m) => [m, MASTERY[m], TONE[m]])} />
        {t === 'new' && repeat && <p className="rounded-md bg-rose-soft px-3 py-2 text-rose">أكثر من {p.max_mistakes} أخطاء حفظ: لا يُضاف للمحفوظ ويُعاد في الحصة القادمة.</p>}
      </div>}
    </section> })}
    <Section title="المطلوب للحصة القادمة">
      {TRACK_ORDER.map((t) => { const v = nextOf(t); return <div key={t} className="border-t p-4 first:border-0"><label className="mb-2 flex cursor-pointer items-center gap-3"><input type="checkbox" className="size-5 accent-leaf" checked={!!v} onChange={(e) => setNext((o) => ({ ...o, [t]: e.target.checked ? parts[t].portion ?? { from: 6231, to: 6236 } : null }))} /><b className="font-semibold">{TRACKS[t]}</b></label>{v && <PortionPicker value={v} onChange={(q) => setNext((o) => ({ ...o, [t]: q }))} />}</div> })}
    </Section>
    <label className="field"><span>ملاحظة لولي الأمر <span className="font-normal text-soft">(اختياري)</span></span><textarea className="input" value={note} onChange={(e) => setNote(e.target.value)} /></label>
    <div className="fixed inset-x-0 bottom-16 z-10 border-t bg-sheet p-3 lg:bottom-0 lg:ps-60"><div className="mx-auto flex max-w-5xl gap-2 lg:px-6"><button className="btn btn-main flex-1" disabled={busy || !chosen.length} onClick={save}>{chosen.length ? 'حفظ التسميع' : 'اختر ما سمّعه الطالب'}</button><button className="btn btn-line" onClick={() => go(-1)}>رجوع</button></div></div>
  </div>
}
function merge(set: string, n: Portion) {
  const all = [...set.matchAll(/\[(\d+),(\d+)\)/g)].map((m) => [+m[1]!, +m[2]!] as [number, number]).concat([[n.from, n.to + 1]]).sort((a, b) => a[0] - b[0])
  return `{${all.map(([a, b]) => `[${a},${b})`).join(',')}}`
}
function Counter({ name, track, value, set }: { name: string; track: string; value: number; set: (n: number) => void }) {
  const ref = useRef<HTMLOutputElement>(null)
  useEffect(() => { ref.current?.animate?.([{ transform: 'scale(1.25)' }, { transform: 'scale(1)' }], 120) }, [value])
  return <div><span className="mb-1 block text-sm text-soft">{name}</span><div className="flex items-center rounded-lg border border-[#b7c8c1]">
    <button type="button" className="grid size-11 place-items-center disabled:opacity-30" disabled={!value} aria-label={`أنقص ${name} (${track})`} onClick={() => set(value - 1)}><Minus className="size-4" /></button>
    <output ref={ref} className="num flex-1 text-center text-lg font-semibold">{value}</output>
    <button type="button" className="grid size-11 place-items-center rounded-e-lg bg-leaf-soft" aria-label={`زد ${name} (${track})`} onClick={() => set(Math.min(99, value + 1))}><Plus className="size-4" /></button>
  </div></div>
}
