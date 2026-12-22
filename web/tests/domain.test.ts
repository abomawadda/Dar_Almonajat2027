import { describe, expect, test } from 'vitest'
import { HIZB, JUZ, PAGES, RUB, SURAHS, juzCoverage, juzOf, label, pageOf, parseRanges, surahOf, toPick, toPortion } from '../src/domain/quran'
import { concerns, forecast, suggestFar, suggestMastery, suggestNear, suggestNew, type ProgressRow, type StudentReport } from '../src/domain/hifz'
import { parseCsv, toCsv } from '../src/core/csv'

const progress = (over: Partial<ProgressRow> = {}): ProgressRow => ({
  student_id: 's', direction: 'backward', daily_new: 10, near_window: 100, max_mistakes: 3, baseline: '{}', memorized: '{}', total_ayahs: 0, juz_done: 0, last_new: null, pending_repeat: null, last_session: null, ...over
})

describe('mushaf', () => {
  test('divisions tile the mushaf with no gap or overlap', () => {
    for (const [list, n] of [[JUZ, 30], [HIZB, 60], [RUB, 240], [PAGES, 604]] as const) {
      expect(list).toHaveLength(n); expect(list[0]!.from).toBe(1); expect(list.at(-1)!.to).toBe(6236)
      list.slice(1).forEach((p, i) => { expect(p.from).toBe(list[i]!.to + 1); expect(p.to).toBeGreaterThanOrEqual(p.from) })
    }
  })
  test('known places', () => {
    expect(label(JUZ[29]!)).toBe('النبأ ← الناس'); expect(juzOf(262)).toBe(3)       // آية الكرسي
    expect(surahOf(262).name).toBe('البقرة'); expect(pageOf(262)).toBe(42); expect(pageOf(6236)).toBe(604)
  })
  test('labels', () => {
    expect(label({ from: 8, to: 12 })).toBe('البقرة 1–5'); expect(label({ from: 1, to: 7 })).toBe('الفاتحة')
    expect(label({ from: 293, to: 294 })).toBe('البقرة 286 ← آل عمران 1')
  })
  test('picks round-trip and reversed ends are fine', () => {
    expect(toPortion({ unit: 'juz', a: 30, b: 29 })).toEqual({ from: JUZ[28]!.from, to: 6236 })
    expect(toPortion({ unit: 'ayahs', surah: 1, a: 1, b: 8 })).toBeNull()
    for (const p of [JUZ[4]!, HIZB[7]!, RUB[10]!, { from: 10, to: 20 }]) expect(toPortion(toPick(p))).toEqual(p)
  })
  test('ranges from Postgres', () => {
    expect(parseRanges('{[1,8),[5673,6237)}')).toEqual([{ from: 1, to: 7 }, { from: 5673, to: 6236 }]); expect(parseRanges(null)).toEqual([])
    expect(juzCoverage(parseRanges('{[5673,6237)}'))[29]).toBe(1)
  })
})

describe('daily suggestions', () => {
  test('new: starts at الناس, stays within a surah, moves on, respects direction', () => {
    expect(label(suggestNew(progress())!)).toBe('الناس')
    expect(label(suggestNew(progress({ memorized: '{[6231,6237)}' }))!)).toBe('الفلق')
    expect(label(suggestNew(progress({ direction: 'forward', memorized: '{[1,8)}' }))!)).toBe('البقرة 1–10')
    expect(suggestNew(progress({ memorized: '{[1,6237)}' }))).toBeNull()
  })
  test('new: a portion that was not accepted comes back first', () => {
    expect(suggestNew(progress({ pending_repeat: '[100,111)' }))).toEqual({ from: 100, to: 110, repeat: true })
  })
  test('near: the recent side of what is memorised', () => {
    const from = SURAHS[77]!.first
    expect(suggestNear(progress({ memorized: `{[${from},6237)}`, last_new: `[${from},${from + 10})` }))).toEqual({ from, to: from + 99 })
    expect(suggestNear(progress({ direction: 'forward', memorized: '{[1,301)}', last_new: '[291,301)' }))).toEqual({ from: 201, to: 300 })
    expect(suggestNear(progress())).toBeNull()
  })
  test('far: weak first, then longest waiting; never what is already near or done today', () => {
    const p = progress({ memorized: `{[${JUZ[26]!.from},6237)}`, last_new: `[${JUZ[26]!.from},${JUZ[26]!.from + 5})` })
    const juz = (r: ReturnType<typeof suggestFar>) => juzOf(r!.from)
    expect(juz(suggestFar(p, [], '2026-01-10'))).toBe(28)
    expect(juz(suggestFar(p, [{ juz: 28, last_on: '2026-01-09', weak: false }, { juz: 29, last_on: '2026-01-02', weak: false }, { juz: 30, last_on: '2026-01-08', weak: true }], '2026-01-10'))).toBe(30)
    expect(juz(suggestFar(p, [{ juz: 28, last_on: '2026-01-10', weak: true }, { juz: 29, last_on: '2026-01-02', weak: false }, { juz: 30, last_on: '2026-01-03', weak: false }], '2026-01-10'))).toBe(29)
  })
  test('mastery and forecast', () => {
    expect([0, 3, 5, 9].map(suggestMastery)).toEqual(['excellent', 'good', 'average', 'weak'])
    expect(forecast(6236 - 300, 300, '2026-01-01')).toBe('2026-01-31'); expect(forecast(100, 0, '2026-01-01')).toBeNull()
  })
})

test('concerns name the reason', () => {
  const r = { attendance_rate: 60, absent: 4, last_session: '2026-01-01', repeat_rate: 50, mastery: 40, exams: 2, exams_passed: 1 } as StudentReport
  expect(concerns(r, '2026-01-10')).toHaveLength(6)
  expect(concerns({ ...r, attendance_rate: 95, absent: 0, last_session: '2026-01-09', repeat_rate: 0, mastery: 90, exams_passed: 2 }, '2026-01-10')).toEqual([])
})

test('CSV survives quotes, commas and Excel; formulas are defused', () => {
  const csv = toCsv([['الاسم', 'ملاحظة'], ['محمد', 'قال "نعم"، ثم, سكت'], ['=1+1', null]])
  expect(csv.startsWith('\uFEFF')).toBe(true)
  expect(parseCsv(csv)).toEqual([['الاسم', 'ملاحظة'], ['محمد', 'قال "نعم"، ثم, سكت'], ["'=1+1", '']])
  expect(parseCsv('a;b\r\n1;2\r\n')).toEqual([['a', 'b'], ['1', '2']])
})
