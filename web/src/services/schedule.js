// Weekly halaqa schedule (stored on each group) and the events calendar.
import { db } from '@/lib/backend'
import { op } from '@/lib/db/ops'
import { COL } from '@/config/constants'
import { todayKey } from '@/lib/format'

export const WEEK = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة']
export const DEFAULT_ROOMS = ['القاعة 1', 'القاعة 2', 'القاعة 3', 'المصلى', 'قاعة الحضانة']
export const EVENT_TYPES = { celebration: 'حفل تكريم', competition: 'مسابقة', trip: 'رحلة', meeting: 'اجتماع أولياء أمور', lecture: 'درس / محاضرة', holiday: 'إجازة', other: 'أخرى' }
const toMin = (t) => { const [h, m] = String(t || '').split(':').map(Number); return h * 60 + (m || 0) }

/** Validate and save a group's weekly schedule; refuses a room double-booking. */
export function saveGroupSchedule(group, { days, from, to, room }, allGroups = []) {
  const d = WEEK.filter((x) => (days || []).includes(x))
  if (!d.length) throw new Error('اختر يومًا واحدًا على الأقل')
  if (!/^\d{2}:\d{2}$/.test(from) || !/^\d{2}:\d{2}$/.test(to) || toMin(to) <= toMin(from)) throw new Error('وقت النهاية بعد البداية')
  if (!room) throw new Error('اختر القاعة')
  const clash = allGroups.find((g) => g.id !== group.id && g.schedule?.room === room
    && g.schedule.days?.some((x) => d.includes(x)) && toMin(g.schedule.from) < toMin(to) && toMin(from) < toMin(g.schedule.to))
  if (clash) throw new Error(`القاعة محجوزة لـ ${clash.name} في نفس الوقت`)
  return db().update(COL.GROUPS, group.id, { schedule: { days: d, from, to, room } })
}

/** Sessions of a weekday, sorted by start time. */
export const sessionsOn = (day, groups) =>
  (groups || []).filter((g) => g.schedule?.days?.includes(day)).sort((a, b) => toMin(a.schedule.from) - toMin(b.schedule.from))

export function createEvent({ title, type, date, time = '', place = '', audience = 'all', description = '' }, actor) {
  if (String(title || '').trim().length < 3) throw new Error('اكتب عنوان الفعالية')
  if (!EVENT_TYPES[type]) throw new Error('اختر النوع')
  if (!date) throw new Error('اختر التاريخ')
  return db().add(COL.EVENTS, { title: title.trim(), type, date, time, place: place.trim(), audience, description: description.trim(), createdBy: actor.uid, createdAt: op.now() })
}
export const deleteEvent = (id) => db().remove(COL.EVENTS, id)
export const subscribeEvents = (cb, { upcomingOnly = false } = {}) =>
  db().subscribe(COL.EVENTS, upcomingOnly ? { where: [['date', '>=', todayKey()]] } : {}, (r) => cb(r.sort((a, b) => (a.date > b.date ? 1 : -1))))
