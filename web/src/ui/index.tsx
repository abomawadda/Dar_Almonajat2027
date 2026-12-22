import { X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useCommand, useRead } from '@/core/data'
import { fold } from '@/core/format'
import type { Circle, Labels, Student, Tone } from '@/core/models'
import { JUZ, UNITS, juzCoverage, label, parseRange, parseRanges, surahOf, toPick, toPortion, unitCount, SURAHS, covered, type Pick, type Portion, type Unit } from '@/domain/quran'

export { toast } from './toast'

// ── Page furniture ──────────────────────────────────────────────────────────
export function Page({ title, sub, actions, children }: { title: string; sub?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  useEffect(() => { document.title = `${title} | دار المناجاة` }, [title])
  return <div className="mx-auto max-w-5xl space-y-5">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0"><h1>{title}</h1>{sub && <p className="text-soft">{sub}</p>}</div>
      {actions && <div className="flex flex-wrap gap-2 no-print">{actions}</div>}
    </header>
    {children}
  </div>
}
export function Section({ title, action, children, bare }: { title?: ReactNode; action?: ReactNode; children: ReactNode; bare?: boolean }) {
  return <section>
    {title && <div className="mb-2 flex min-h-9 items-center justify-between gap-3"><h2>{title}</h2>{action}</div>}
    {bare ? children : <div className="sheet overflow-hidden">{children}</div>}
  </section>
}
const TONES: Record<Tone, string> = { leaf: 'bg-leaf-soft text-cover', saffron: 'bg-saffron-soft text-saffron-ink', rose: 'bg-rose-soft text-rose', sky: 'bg-sky-soft text-sky', mute: 'bg-page text-soft' }
export const Tag = ({ tone = 'mute', children }: { tone?: Tone; children: ReactNode }) => <span className={`tag ${TONES[tone]}`}>{children}</span>
export const StatusTag = ({ of, value }: { of: Labels; value: string }) => { const [t, tone] = of[value] ?? [value, 'mute']; return <Tag tone={tone}>{t}</Tag> }

export const Empty = ({ children, action }: { children: ReactNode; action?: ReactNode }) => <div className="px-4 py-9 text-center text-soft"><p className="mx-auto max-w-md">{children}</p>{action && <div className="mt-3">{action}</div>}</div>
export const Loading = () => <div className="space-y-3 p-4" aria-label="جارٍ التحميل" aria-busy="true">{[70, 90, 55].map((w) => <div key={w} className="h-4 animate-pulse rounded bg-line" style={{ width: `${w}%` }} />)}</div>
/** Loading → error → empty → content, the same way everywhere. */
export function Show({ q, empty, children }: { q: { loading: boolean; error: string | null }; empty?: ReactNode; children: ReactNode }) {
  if (q.loading) return <Loading />
  if (q.error) return <p className="p-5 text-center text-rose" role="alert">{q.error}</p>
  return empty ? <Empty>{empty}</Empty> : children
}
export function Figures({ items }: { items: { label: string; value: ReactNode; to?: string; tone?: 'rose' }[] }) {
  return <dl className="sheet grid grid-cols-2 overflow-hidden sm:grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))]">
    {items.map((i) => <div key={i.label} className="-m-px border p-4 max-sm:last:odd:col-span-2">
      <dt className="text-sm text-soft">{i.to ? <Link to={i.to} className="underline decoration-line underline-offset-4 hover:text-leaf">{i.label}</Link> : i.label}</dt>
      <dd className={`num font-head text-xl font-semibold ${i.tone === 'rose' ? 'text-rose' : ''}`}>{i.value}</dd></div>)}
  </dl>
}

/** Tabs live in the URL (?tab=) so notifications can link straight to one. */
export function useTab<T extends string>(first: T): [T, (t: T) => string] {
  const [p] = useSearchParams()
  return [(p.get('tab') as T) ?? first, (t) => (t === first ? '?' : `?tab=${t}`)]
}
export function Tabs<T extends string>({ items, first }: { items: [T, string, number?][]; first: T }) {
  const [tab, to] = useTab<T>(first)
  return <nav className="tabs no-print">{items.map(([k, t, n]) => <Link key={k} to={to(k)} replace aria-current={k === tab ? 'page' : undefined}>{t}{n ? <span className="ms-1.5 rounded bg-saffron px-1.5 text-xs text-ink">{n}</span> : null}</Link>)}</nav>
}
export function Choice<T extends string>({ value, onChange, options, label: name }: { value: T | null; onChange: (v: T) => void; options: [T, string, string?][]; label: string }) {
  return <div className="choice" role="group" aria-label={name}>{options.map(([k, t, tone]) => <button key={k} type="button" aria-pressed={k === value} style={tone ? { ['--tone' as string]: `var(--color-${tone})` } : undefined} onClick={() => onChange(k)}>{t}</button>)}</div>
}

// ── The khatma strip ────────────────────────────────────────────────────────
export function Khatma({ memorized, lastNew, weak = [], height, title }: { memorized: string | null | undefined; lastNew?: string | null; weak?: number[]; height?: string; title?: string }) {
  const set = parseRanges(memorized), cover = juzCoverage(set), fresh = parseRange(lastNew)
  const whole = cover.filter((c) => c > 0.999).length
  return <div className="khatma" style={{ ['--h' as string]: height }} role="img" aria-label={title ?? `محفوظ ${whole} من 30 جزءًا`}>
    {cover.map((c, i) => <i key={i} title={`الجزء ${i + 1}: ${Math.round(c * 100)}%`} data-weak={weak.includes(i + 1) || undefined} data-new={(c < 0.999 && fresh && covered([fresh], JUZ[i]!) > 0) || undefined} style={{ ['--p' as string]: `${c && Math.max(8, c * 100)}%` }} />)}
  </div>
}

// ── Portion picker: always lists built on the mushaf, never free typing ─────
export function PortionPicker({ value, onChange }: { value: Portion | null; onChange: (p: Portion | null) => void }) {
  const [k, setK] = useState<Pick>(() => (value ? toPick(value) : { unit: 'ayahs', surah: 114, a: 1, b: 1 }))
  const seen = useRef(value)
  useEffect(() => { if (value && (value.from !== seen.current?.from || value.to !== seen.current?.to)) { seen.current = value; setK(toPick(value)) } }, [value])
  const set = (n: Pick) => { setK(n); const p = toPortion(n); seen.current = p; onChange(p) }
  const options = Array.from({ length: unitCount(k.unit, k.surah) }, (_, i) => <option key={i} value={i + 1}>{k.unit === 'surah' ? `${i + 1}. ${SURAHS[i]!.name}` : i + 1}</option>)
  const changeUnit = (unit: Unit) => {
    const at = value?.from ?? 6231
    if (unit === 'ayahs') { const s = surahOf(at); return set({ unit, surah: s.n, a: at - s.first + 1, b: Math.min(s.ayahs, at - s.first + 10) }) }
    const n = Array.from({ length: unitCount(unit) }, (_, i) => i + 1).find((x) => { const p = toPortion({ unit, a: x, b: x })!; return p.from <= at && p.to >= at })!
    set({ unit, a: n, b: n })
  }
  return <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
    <select className="input" aria-label="وحدة المقدار" value={k.unit} onChange={(e) => changeUnit(e.target.value as Unit)}>{Object.entries(UNITS).map(([u, t]) => <option key={u} value={u}>{t}</option>)}</select>
    {k.unit === 'ayahs' && <select className="input" aria-label="السورة" value={k.surah} onChange={(e) => set({ unit: 'ayahs', surah: +e.target.value, a: 1, b: Math.min(10, unitCount('ayahs', +e.target.value)) })}>{SURAHS.map((s) => <option key={s.n} value={s.n}>{s.n}. {s.name}</option>)}</select>}
    <select className="input" aria-label="من" value={k.a} onChange={(e) => set({ ...k, a: +e.target.value, b: Math.max(+e.target.value, k.b) })}>{options}</select>
    <select className="input" aria-label="إلى" value={k.b} onChange={(e) => set({ ...k, b: +e.target.value, a: Math.min(+e.target.value, k.a) })}>{options}</select>
  </div>
}
export const portionText = (range: string | null | undefined) => { const p = parseRange(range); return p ? label(p) : '—' }

// ── Drawer & forms ──────────────────────────────────────────────────────────
export function Drawer({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close() }, [])
  return <dialog ref={ref} className="drawer" aria-label={title} onCancel={(e) => { e.preventDefault(); onClose() }} onMouseDown={(e) => { if (e.target === ref.current) onClose() }}>
    <header className="flex items-center justify-between gap-3 border-b bg-sheet px-5 py-3"><h2>{title}</h2><button type="button" className="btn btn-text btn-sm" aria-label="إغلاق" onClick={onClose}><X /></button></header>
    <div className="flex-1 overflow-y-auto p-5">{children}</div>
    {footer && <footer className="flex gap-2 border-t bg-sheet px-5 py-3">{footer}</footer>}
  </dialog>
}

export interface FieldSpec {
  name: string; label: string; hint?: string; required?: boolean; value?: unknown; placeholder?: string
  type?: 'text' | 'textarea' | 'number' | 'date' | 'time' | 'datetime-local' | 'month' | 'tel' | 'email' | 'select' | 'check' | 'days' | 'multi' | 'file' | 'portion' | 'student' | 'password'
  options?: [string, string][] | string[]; min?: number | string; max?: number | string
  when?: (v: Values) => boolean
}
export type Values = Record<string, any>
const opts = (o: FieldSpec['options']): [string, string][] => (o ?? []).map((x) => (typeof x === 'string' ? [x, x] : x))

export function FieldInput({ f, v, set }: { f: FieldSpec; v: any; set: (v: any) => void }) {
  if (f.type === 'check') return <label className="flex cursor-pointer items-start gap-3 py-1"><input type="checkbox" className="mt-1 size-5 accent-leaf" checked={!!v} onChange={(e) => set(e.target.checked)} /><span><b className="font-semibold">{f.label}</b>{f.hint && <small className="block text-soft">{f.hint}</small>}</span></label>
  if (f.type === 'multi' || f.type === 'days') {
    const list = (f.type === 'days' ? opts(f.options).map(([k, t]) => [Number(k), t] as const) : opts(f.options)) as readonly (readonly [string | number, string])[]
    const cur: (string | number)[] = v ?? []
    return <fieldset><legend className="mb-1.5 text-sm font-semibold">{f.label}</legend><div className="flex flex-wrap gap-2">{list.map(([k, t]) => { const on = cur.includes(k); return <button key={k} type="button" aria-pressed={on} onClick={() => set(on ? cur.filter((x) => x !== k) : [...cur, k])} className={`rounded-md border px-3 py-1.5 text-sm font-semibold ${on ? 'border-leaf bg-leaf text-white' : 'bg-white'}`}>{t}</button> })}</div></fieldset>
  }
  if (f.type === 'portion') return <fieldset><legend className="mb-1.5 text-sm font-semibold">{f.label}</legend><PortionPicker value={v ?? null} onChange={set} /></fieldset>
  const common = { className: 'input', required: f.required, name: f.name, value: v ?? '', placeholder: f.placeholder, onChange: (e: { target: { value: string } }) => set(e.target.value) }
  return <label className="field"><span>{f.label}{!f.required && f.type !== 'select' && <span className="font-normal text-soft"> (اختياري)</span>}</span>
    {f.type === 'textarea' ? <textarea {...common} />
      : f.type === 'select' ? <select {...common}>{(!f.required || v == null || v === '') && <option value="">{f.required ? 'اختر…' : f.placeholder ?? 'بدون'}</option>}{opts(f.options).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
      : f.type === 'student' ? <StudentPicker value={v ?? ''} onChange={set} required={f.required} />
      : f.type === 'file' ? <input type="file" className="input" accept="image/*,application/pdf" onChange={(e) => set(e.target.files?.[0] ?? null)} />
      : <input {...common} type={f.type ?? 'text'} min={f.min} max={f.max} step={f.type === 'number' ? 'any' : undefined} dir={['tel', 'email', 'password', 'number'].includes(f.type ?? '') ? 'ltr' : undefined} style={['tel', 'email', 'number'].includes(f.type ?? '') ? { textAlign: 'right' } : undefined} />}
    {f.hint && <small>{f.hint}</small>}
  </label>
}

/** Values as the API wants them: numbers as numbers, blanks as null. */
export const clean = (fields: FieldSpec[], v: Values): Values => Object.fromEntries(fields.filter((f) => !f.when || f.when(v)).map((f) => {
  const x = v[f.name]
  return [f.name, f.type === 'check' ? !!x : f.type === 'days' || f.type === 'multi' ? x ?? [] : x === '' || x === undefined ? null : f.type === 'number' ? Number(x) : x]
}))
export const initial = (fields: FieldSpec[]): Values => Object.fromEntries(fields.map((f) => [f.name, f.value]))

export function FormDrawer({ title, intro, fields, submit = 'حفظ', onSubmit, onClose, extra }: {
  title: string; intro?: ReactNode; fields: FieldSpec[]; submit?: string; onClose: () => void; extra?: (v: Values) => ReactNode
  /** Return true once done; the drawer closes. */
  onSubmit: (v: Values) => Promise<unknown>
}) {
  const [v, setV] = useState<Values>(() => initial(fields))
  const [busy, setBusy] = useState(false)
  const go = async () => { setBusy(true); try { if (await onSubmit(clean(fields, v))) onClose() } finally { setBusy(false) } }
  return <Drawer title={title} onClose={onClose}>
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void go() }}>
      {intro && <div className="text-soft">{intro}</div>}
      {fields.filter((f) => !f.when || f.when(v)).map((f) => <FieldInput key={f.name} f={f} v={v[f.name]} set={(x) => setV((o) => ({ ...o, [f.name]: x }))} />)}
      {extra?.(v)}
      <div className="flex gap-2 pt-2"><button className="btn btn-main flex-1" disabled={busy}>{busy ? 'لحظة…' : submit}</button><button type="button" className="btn btn-line" onClick={onClose}>إلغاء</button></div>
    </form>
  </Drawer>
}

/** Button + drawer + command in one: the shape of most actions in the system. */
export function Action({ button, cls = 'btn btn-line', title, intro, fields = [], fn, args, done, submit, icon, prepare, after }: {
  button: ReactNode; cls?: string; title: string; intro?: ReactNode; fields?: FieldSpec[]; fn: string; done: string; submit?: string; icon?: ReactNode
  args?: (v: Values) => Record<string, unknown>; prepare?: (v: Values) => Promise<Values>; after?: (value: any) => void
}) {
  const [open, setOpen] = useState(false)
  const { run } = useCommand()
  return <><button type="button" className={cls} onClick={() => setOpen(true)}>{icon}{button}</button>
    {open && <FormDrawer title={title} intro={intro} fields={fields} submit={submit ?? (typeof button === 'string' ? button : 'حفظ')} onClose={() => setOpen(false)} onSubmit={async (v) => {
      const x = prepare ? await prepare(v) : v
      const r = await run(fn, args ? args(x) : Object.fromEntries(Object.entries(x).map(([k, y]) => [`p_${k}`, y])), done)
      if (r) after?.(r.value)
      return r
    }} />}</>
}

// ── Shared lookups ──────────────────────────────────────────────────────────
export function useRoster(activeOnly = true) {
  const s = useRead<Student>('students', { order: 'full_name', ...(activeOnly ? { eq: { status: 'active' } } : {}) })
  const c = useRead<Circle>('circle_overview', { order: 'name' })
  const byId = useMemo(() => new Map(s.rows.map((x) => [x.id, x])), [s.rows])
  const circles = useMemo(() => new Map(c.rows.map((x) => [x.id, x])), [c.rows])
  return { students: s.rows, circles: c.rows, student: (id: string) => byId.get(id), name: (id: string) => byId.get(id)?.full_name ?? '—', circle: (id: string | null | undefined) => (id ? circles.get(id) : undefined), loading: s.loading || c.loading, error: s.error }
}
export const search = (q: string, ...texts: (string | null | undefined)[]) => !q || texts.some((t) => t && fold(t).includes(fold(q)))

function StudentPicker({ value, onChange, required }: { value: string; onChange: (id: string) => void; required?: boolean }) {
  const { students, circle } = useRoster()
  return <select className="input" value={value} required={required} onChange={(e) => onChange(e.target.value)}><option value="">اختر الطالب…</option>
    {students.map((s) => <option key={s.id} value={s.id}>{s.full_name}{circle(s.circle_id) ? ` (${circle(s.circle_id)!.name})` : ''}</option>)}</select>
}
