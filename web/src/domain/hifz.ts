// The daily plan: what should this student recite today? Pure functions over their progress.
//   new  الجديد         continues where they stopped (or repeats what was not accepted)
//   near الماضي القريب  the stretch memorised most recently
//   far  الماضي البعيد  the older juz that has waited longest, weak ones first
import { HIZB, JUZ, SURAHS, TOTAL_AYAHS, covered, juzCoverage, parseRange, parseRanges, size, surahOf, type Portion } from './quran'

export type Track = 'new' | 'near' | 'far'
export type Mastery = 'excellent' | 'good' | 'average' | 'weak'
export const TRACKS: Record<Track, string> = { new: 'الجديد', near: 'الماضي القريب', far: 'الماضي البعيد' }
export const TRACK_ORDER: Track[] = ['new', 'near', 'far']
export const MASTERY: Record<Mastery, string> = { excellent: 'ممتاز', good: 'جيد', average: 'متوسط', weak: 'ضعيف' }

export interface ProgressRow {
  student_id: string; direction: 'backward' | 'forward'; daily_new: number; near_window: number; max_mistakes: number
  baseline: string; memorized: string; total_ayahs: number; juz_done: number; last_new: string | null; pending_repeat: string | null; last_session: string | null
}
export interface ReviewRow { student_id?: string; juz: number; last_on: string; weak: boolean }

export const suggestMastery = (mistakes: number): Mastery => (mistakes <= 1 ? 'excellent' : mistakes <= 3 ? 'good' : mistakes <= 5 ? 'average' : 'weak')

const firstGap = (set: Portion[], p: Portion) => { let i = p.from; for (const r of set) if (r.from <= i && r.to >= i) i = r.to + 1; return i <= p.to ? i : null }

export function suggestNew(p: ProgressRow): (Portion & { repeat?: boolean }) | null {
  const again = parseRange(p.pending_repeat)
  if (again) return { ...again, repeat: true }
  const set = parseRanges(p.memorized)
  const order = p.direction === 'forward' ? SURAHS : [...SURAHS].reverse()
  for (const s of order) {
    const end = s.first + s.ayahs - 1
    const from = firstGap(set, { from: s.first, to: end })
    if (from) return { from, to: Math.min(end, from + p.daily_new - 1) }     // never crosses into another surah
  }
  return null
}

export function suggestNear(p: ProgressRow): Portion | null {
  const set = parseRanges(p.memorized)
  if (!set.length) return null
  const last = parseRange(p.last_new)
  const at = last ? (p.direction === 'backward' ? last.from : last.to) : p.direction === 'backward' ? set[0]!.from : set.at(-1)!.to
  const run = set.find((r) => r.from <= at && r.to >= at) ?? set.at(-1)!
  // Going backward through the mushaf, what was memorised before the latest portion comes after it.
  if (p.direction === 'backward') {
    const from = Math.max(run.from, surahOf(at).first)
    return { from, to: Math.min(run.to, from + p.near_window - 1) }
  }
  return { from: Math.max(run.from, at - p.near_window + 1), to: at }
}

export function suggestFar(p: ProgressRow, reviews: ReviewRow[], today: string): Portion | null {
  const set = parseRanges(p.memorized), near = suggestNear(p)
  const seen = new Map(reviews.map((r) => [r.juz, r]))
  const best = juzCoverage(set)
    .map((share, i) => ({ juz: i + 1, share, last: seen.get(i + 1)?.last_on ?? '', weak: seen.get(i + 1)?.weak ?? false }))
    .filter((j) => j.share > 0 && j.last !== today && !(near && covered([near], JUZ[j.juz - 1]!) > 0))
    .sort((a, b) => Number(b.weak) - Number(a.weak) || a.last.localeCompare(b.last) || a.juz - b.juz)[0]
  if (!best) return null
  // one hizb a day of that juz, alternating is left to the teacher
  const j = JUZ[best.juz - 1]!
  const part = set.map((r) => ({ from: Math.max(r.from, j.from), to: Math.min(r.to, j.to) })).filter((r) => r.to >= r.from).sort((a, b) => size(b) - size(a))[0]!
  const h = HIZB[(best.juz - 1) * 2]!
  return part.from === j.from && part.to === j.to ? h : part
}

/** Expected completion at the real pace of the last 30 days (null when there is no pace to go by). */
export function forecast(total: number, newAyahsLast30: number, today: string): string | null {
  if (total >= TOTAL_AYAHS || newAyahsLast30 <= 0) return null
  const days = Math.ceil((TOTAL_AYAHS - total) / (newAyahsLast30 / 30))
  return days > 365 * 25 ? null : new Date(Date.parse(today) + days * 864e5).toISOString().slice(0, 10)
}

// ── Reports ─────────────────────────────────────────────────────────────────
export interface StudentReport {
  student_id: string; name: string; circle_id: string | null; circle: string | null; teacher_id: string | null
  sessions: number; new_ayahs: number; review_ayahs: number; repeat_rate: number | null; mastery: number | null
  present: number; late: number; absent: number; excused: number; attendance_rate: number | null
  exams: number; exams_passed: number; exam_average: number | null; total_ayahs: number | null; juz_done: number | null; last_session: string | null
}
/** Why a student needs attention now; empty when all is well. */
export function concerns(r: StudentReport, today: string): string[] {
  const out: string[] = []
  if (r.attendance_rate != null && r.attendance_rate < 75) out.push(`حضور \u200e${r.attendance_rate}%`)
  if (r.absent >= 3) out.push(`${r.absent} أيام غياب`)
  const idle = r.last_session ? Math.round((Date.parse(today) - Date.parse(r.last_session)) / 864e5) : null
  if (idle == null) out.push('لم يسمّع بعد'); else if (idle >= 7) out.push(`بلا تسميع منذ ${idle} يومًا`)
  if (r.repeat_rate != null && r.repeat_rate >= 40) out.push(`يعيد \u200e${r.repeat_rate}% من الجديد`)
  if (r.mastery != null && r.mastery < 55) out.push('إتقان ضعيف')
  if (r.exams > r.exams_passed) out.push(`اختبارات لم تُجتز: ${r.exams - r.exams_passed}`)
  return out
}
const mean = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x != null); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null }
export function byCircle(rows: StudentReport[]) {
  const groups = new Map<string, StudentReport[]>()
  for (const r of rows) if (r.circle_id) groups.set(r.circle_id, [...(groups.get(r.circle_id) ?? []), r])
  return [...groups.values()].map((g) => ({
    id: g[0]!.circle_id!, name: g[0]!.circle!, students: g.length, new_ayahs: g.reduce((n, r) => n + r.new_ayahs, 0),
    mastery: mean(g.map((r) => r.mastery)), attendance: mean(g.map((r) => r.attendance_rate)), exams: mean(g.map((r) => r.exam_average))
  }))
}
