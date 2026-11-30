// Visitors: public visit bookings, the front-desk visitor log (walk-ins), and inquiries / complaints /
// suggestions with a reference code the sender can follow up with.
import { db } from '@/lib/backend'
import { op } from '@/lib/db/ops'
import { COL } from '@/config/constants'
import { todayKey } from '@/lib/format'
import { newVerifyCode } from './certificates'

export const VISIT_PURPOSES = ['التعرف على الدار', 'التقديم لطالب', 'مقابلة المدير', 'مقابلة محفظ', 'تبرع أو كفالة', 'أخرى']
export const VISIT_SLOTS = ['9:00 – 11:00 صباحًا', '11:00 – 1:00 ظهرًا', '4:00 – 6:00 مساءً', '6:00 – 8:00 مساءً']
export const VISIT_STATUS = {
  requested: { label: 'طلب جديد', tone: 'warn' }, confirmed: { label: 'مؤكد', tone: 'info' },
  inside: { label: 'داخل الدار', tone: 'ok' }, done: { label: 'انتهت', tone: 'muted' }, cancelled: { label: 'ملغاة', tone: 'bad' }
}
export const INQUIRY_TYPES = { inquiry: 'استفسار', complaint: 'شكوى', suggestion: 'اقتراح' }
export const INQUIRY_STATUS = { open: { label: 'جديد', tone: 'warn' }, in_progress: { label: 'قيد المتابعة', tone: 'info' }, closed: { label: 'مغلق', tone: 'ok' } }

const phoneOk = (p) => /^01[0125]\d{8}$/.test(String(p || '').replace(/\D/g, ''))
const clean = (s, max) => String(s || '').trim().slice(0, max)

// ── Visits ─────────────────────────────────────────────────────────────────
/** Public booking (no sign-in). */
export function bookVisit({ name, phone, purpose, date, slot, people = 1, note = '' }) {
  if (clean(name, 80).length < 3) throw new Error('اكتب الاسم')
  if (!phoneOk(phone)) throw new Error('رقم الهاتف غير صحيح (مثال: 01012345678)')
  if (!VISIT_PURPOSES.includes(purpose)) throw new Error('اختر الغرض')
  if (!date || date < todayKey()) throw new Error('اختر تاريخًا قادمًا')
  if (!VISIT_SLOTS.includes(slot)) throw new Error('اختر الموعد')
  return db().add(COL.VISITS, {
    kind: 'booking', status: 'requested', name: clean(name, 80), phone: String(phone).replace(/\D/g, ''), purpose, date, slot,
    people: Math.min(10, Math.max(1, Number(people) || 1)), note: clean(note, 300), createdAt: op.now()
  })
}

/** Front desk: register a walk-in visitor (checked in now). */
export function registerWalkIn({ name, phone = '', purpose, host = '', note = '' }, actor) {
  if (clean(name, 80).length < 3) throw new Error('اكتب اسم الزائر')
  if (!VISIT_PURPOSES.includes(purpose)) throw new Error('اختر الغرض')
  return db().add(COL.VISITS, {
    kind: 'walkin', status: 'inside', name: clean(name, 80), phone: String(phone).replace(/\D/g, ''), purpose, host: clean(host, 80),
    date: todayKey(), checkInAt: new Date().toISOString(), note: clean(note, 300), by: actor.uid, createdAt: op.now()
  })
}

const NEXT = { confirm: ['requested', 'confirmed'], checkin: ['confirmed', 'inside'], checkout: ['inside', 'done'], cancel: [null, 'cancelled'] }
export function moveVisit(visit, action, actor) {
  const [from, to] = NEXT[action] || []
  if (!to) throw new Error('إجراء غير معروف')
  if (from && visit.status !== from && !(action === 'checkin' && visit.status === 'requested')) throw new Error('لا يمكن تنفيذ هذا الإجراء الآن')
  if (action === 'cancel' && ['done', 'cancelled'].includes(visit.status)) throw new Error('لا يمكن الإلغاء')
  const patch = { status: to, [`${action}By`]: actor.uid }
  if (action === 'checkin') patch.checkInAt = new Date().toISOString()
  if (action === 'checkout') patch.checkOutAt = new Date().toISOString()
  return db().update(COL.VISITS, visit.id, patch)
}

export const subscribeVisits = (where, cb) =>
  db().subscribe(COL.VISITS, { where }, (r) => cb(r.sort((a, b) => (a.date === b.date ? ((a.checkInAt || a.slot || '') > (b.checkInAt || b.slot || '') ? 1 : -1) : a.date < b.date ? 1 : -1))))

// ── Inquiries ──────────────────────────────────────────────────────────────
/** Anyone may send (signed in or not). Returns the reference code. */
export async function sendInquiry({ type, name, phone, message }, actor = null) {
  if (!INQUIRY_TYPES[type]) throw new Error('اختر النوع')
  if (clean(name, 80).length < 3) throw new Error('اكتب الاسم')
  if (!phoneOk(phone)) throw new Error('رقم الهاتف غير صحيح (مثال: 01012345678)')
  if (clean(message, 1500).length < 10) throw new Error('اكتب الرسالة (10 أحرف على الأقل)')
  const ref = newVerifyCode(8)
  await db().set(COL.INQUIRIES, ref, {
    ref, type, name: clean(name, 80), phone: String(phone).replace(/\D/g, ''), message: clean(message, 1500),
    status: 'open', replies: [], userId: actor?.linkedId || actor?.uid || '', createdAt: op.now(), updatedAt: op.now()
  })
  notifyStaff(type, name)
  return ref
}
function notifyStaff(type, name) {
  return db().add(COL.NOTIFICATIONS, { userId: 'staff', type: 'inquiry', title: `${INQUIRY_TYPES[type]} جديد`, body: `من ${clean(name, 40)}`, isRead: false, createdAt: op.now() }).catch(() => {})
}

export function replyInquiry(inq, text, close, actor) {
  const t = clean(text, 1000)
  if (!t && !close) throw new Error('اكتب الرد')
  const patch = { status: close ? 'closed' : 'in_progress', updatedAt: op.now() }
  if (t) patch.replies = op.union({ text: t, by: actor.name || '', at: new Date().toISOString() })
  return db().update(COL.INQUIRIES, inq.id, patch).then(() => {
    if (inq.userId && t) return db().add(COL.NOTIFICATIONS, { userId: inq.userId, type: 'inquiry', title: `رد على ${INQUIRY_TYPES[inq.type]}`, body: t.slice(0, 120), isRead: false, createdAt: op.now() })
  })
}

/** Public follow-up: reference code + last 4 digits of the phone. */
export async function trackInquiry(ref, last4) {
  const r = await db().get(COL.INQUIRIES, String(ref || '').trim().toUpperCase())
  if (!r || r.phone.slice(-4) !== String(last4 || '').trim()) throw new Error('لا توجد رسالة بهذه البيانات')
  return { type: r.type, status: r.status, replies: r.replies || [], createdAt: r.createdAt }
}

export const subscribeInquiries = (cb) =>
  db().subscribe(COL.INQUIRIES, {}, (r) => cb(r.sort((a, b) => ((b.updatedAt || '') > (a.updatedAt || '') ? 1 : -1))))
