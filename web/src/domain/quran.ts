// The mushaf as data. A portion is {from, to} over ayah numbers 1..6236, both ends included.
import { JUZ_FIRST, PAGE_FIRST, RUB_FIRST, SURAH_LIST } from './quran-data'

export const TOTAL_AYAHS = 6236
export interface Portion { from: number; to: number }
export interface Surah { n: number; name: string; ayahs: number; first: number }

export const SURAHS: Surah[] = (() => {
  let first = 1
  return SURAH_LIST.map(([name, ayahs], i) => { const s = { n: i + 1, name, ayahs, first }; first += ayahs; return s })
})()

const spans = (starts: number[]): Portion[] => starts.map((from, i) => ({ from, to: (starts[i + 1] ?? TOTAL_AYAHS + 1) - 1 }))
export const JUZ = spans(JUZ_FIRST)
export const RUB = spans(RUB_FIRST)
export const HIZB = spans(RUB_FIRST.filter((_, i) => i % 4 === 0))
export const PAGES = spans(PAGE_FIRST)

export const size = (p: Portion) => p.to - p.from + 1
const indexOf = (list: Portion[], ayah: number) => { let lo = 0, hi = list.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (list[m]!.from <= ayah) lo = m; else hi = m - 1 } return lo }
export const juzOf = (ayah: number) => indexOf(JUZ, ayah) + 1
export const pageOf = (ayah: number) => indexOf(PAGES, ayah) + 1
export const surahOf = (ayah: number): Surah => { for (let i = 113; ; i--) if (SURAHS[i]!.first <= ayah) return SURAHS[i]! }

/** 'البقرة 1–5', 'النبأ' for a whole surah, 'البقرة 280 ← آل عمران 9' across surahs. */
export function label(p: Portion): string {
  const a = surahOf(p.from), b = surahOf(p.to)
  const x = p.from - a.first + 1, y = p.to - b.first + 1
  if (a === b) return x === 1 && y === a.ayahs ? a.name : x === y ? `${a.name} ${x}` : `${a.name} ${x}–${y}`
  if (x === 1 && y === b.ayahs) return `${a.name} ← ${b.name}`
  return `${a.name} ${x} ← ${b.name} ${y}`
}

// ── How a teacher names a portion ───────────────────────────────────────────
export type Unit = 'ayahs' | 'surah' | 'page' | 'rub' | 'hizb' | 'juz'
export const UNITS: Record<Unit, string> = { ayahs: 'آيات', surah: 'سورة', page: 'صفحة', rub: 'ربع', hizb: 'حزب', juz: 'جزء' }
export interface Pick { unit: Unit; surah?: number; a: number; b: number }
const LISTS: Record<Exclude<Unit, 'ayahs'>, Portion[]> = { surah: SURAHS.map((s) => ({ from: s.first, to: s.first + s.ayahs - 1 })), page: PAGES, rub: RUB, hizb: HIZB, juz: JUZ }
export const unitCount = (u: Unit, surah = 1) => (u === 'ayahs' ? SURAHS[surah - 1]!.ayahs : LISTS[u].length)

/** Whichever end was chosen first, the portion runs in mushaf order. */
export function toPortion(k: Pick): Portion | null {
  const lo = Math.min(k.a, k.b), hi = Math.max(k.a, k.b)
  if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < 1 || hi > unitCount(k.unit, k.surah)) return null
  if (k.unit === 'ayahs') { const s = SURAHS[(k.surah ?? 0) - 1]; return s ? { from: s.first + lo - 1, to: s.first + hi - 1 } : null }
  const l = LISTS[k.unit]
  return { from: l[lo - 1]!.from, to: l[hi - 1]!.to }
}
/** The most natural way to show an existing portion in the picker. */
export function toPick(p: Portion): Pick {
  for (const unit of ['juz', 'hizb', 'rub', 'surah'] as const) {
    const a = LISTS[unit].findIndex((x) => x.from === p.from), b = LISTS[unit].findIndex((x) => x.to === p.to)
    if (a >= 0 && b >= a) return { unit, a: a + 1, b: b + 1 }
  }
  const s = surahOf(p.from)
  return { unit: 'ayahs', surah: s.n, a: p.from - s.first + 1, b: Math.min(p.to - s.first + 1, s.ayahs) }
}

// ── Postgres range text ⇄ portions ──────────────────────────────────────────
export const parseRanges = (text: string | null | undefined): Portion[] =>
  [...(text ?? '').matchAll(/\[(\d+),(\d+)\)/g)].map((m) => ({ from: Number(m[1]), to: Number(m[2]) - 1 }))
export const parseRange = (text: string | null | undefined): Portion | null => parseRanges(text)[0] ?? null

const overlap = (a: Portion, b: Portion) => Math.max(0, Math.min(a.to, b.to) - Math.max(a.from, b.from) + 1)
export const covered = (set: Portion[], p: Portion) => set.reduce((n, r) => n + overlap(r, p), 0)
/** Share memorised (0..1) of each juz. */
export const juzCoverage = (set: Portion[]) => JUZ.map((j) => covered(set, j) / size(j))
