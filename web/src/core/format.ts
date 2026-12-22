const L = 'ar-EG-u-nu-latn', TZ = 'Africa/Cairo'

/** Today in Cairo, whatever the device clock's zone. */
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date())
export const addDays = (date: string, n: number) => new Date(Date.parse(date) + n * 864e5).toISOString().slice(0, 10)
export const month = () => today().slice(0, 7)

const asDate = (v: string) => new Date(v.length === 10 ? `${v}T12:00:00Z` : v)
const f = (o: Intl.DateTimeFormatOptions) => { const x = new Intl.DateTimeFormat(L, { timeZone: TZ, ...o }); return (v: string | null | undefined) => (v ? x.format(asDate(v)) : '—') }
export const day = f({ weekday: 'long', day: 'numeric', month: 'long' })
export const date = f({ day: 'numeric', month: 'long', year: 'numeric' })
export const shortDate = f({ day: 'numeric', month: 'short' })
export const clock = f({ hour: 'numeric', minute: '2-digit' })
export const dateTime = f({ day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })
export const monthName = (m: string) => f({ month: 'long', year: 'numeric' })(`${m}-15`)
/** '16:00:00' → '4:00 م' */
export const time = (t: string | null) => (t ? new Intl.DateTimeFormat(L, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(new Date(`2000-01-01T${t}Z`)) : '')
export function ago(v: string) {
  const m = Math.round((Date.now() - Date.parse(v)) / 6e4)
  if (m < 1) return 'الآن'
  if (m < 60) return `منذ ${m} د`
  return m < 1440 ? `منذ ${Math.round(m / 60)} س` : shortDate(v)
}
export const money = (n: number) => `\u200e${new Intl.NumberFormat(L, { maximumFractionDigits: 2 }).format(n || 0)} ج.م`
export const num = (n: number | null | undefined) => (n == null ? '—' : new Intl.NumberFormat(L).format(n))
export const pct = (n: number | null | undefined) => (n == null ? '—' : `\u200e${n}%`)
/** 'عبد الرحمن طارق' → 'عبد الرحمن', not 'عبد' (same rule as app.first_name) */
export const firstName = (full: string) => full.match(/^(عبد|أبو|أم)\s+\S+|^\S+/)?.[0] ?? full
/** Arabic counting: count(3, 'طالب', 'طالبان', 'طلاب', 'طالبًا') → '3 طلاب' */
export function count(n: number, one: string, two: string, few: string, many: string) {
  if (n === 1) return `${one} واحد`
  if (n === 2) return two
  const r = n % 100
  return `${num(n)} ${r >= 3 && r <= 10 ? few : n === 0 ? few : many}`
}
export const students = (n: number) => count(n, 'طالب', 'طالبان', 'طلاب', 'طالبًا')
export const age = (birth: string | null) => (birth ? Math.floor((Date.parse(today()) - Date.parse(birth)) / (365.25 * 864e5)) : null)
export const whatsapp = (phone: string, text: string) => `https://wa.me/20${phone.replace(/\D/g, '').replace(/^(20)?0?/, '')}?text=${encodeURIComponent(text)}`
/** For search boxes: ignores diacritics and the usual spelling variants. */
export const fold = (s: string) => s.normalize('NFKD').replace(/[\u064B-\u065F\u0670\u0640\u0653-\u0655]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, '').toLowerCase()
