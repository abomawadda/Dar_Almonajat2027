// Business rules, exercised end to end through the same functions the app calls.
import { beforeAll, describe, expect, test } from 'vitest'
import { world, type World } from './db'
import { JUZ_FIRST, SURAH_LIST } from '../src/domain/quran-data'

let w: World
beforeAll(async () => { w = await world() }, 60_000)
const uuid = () => crypto.randomUUID()
const points = async (s: string) => Number(await w.sql('select app.points_of($1)', [s]))
const progress = async (s: string) => (await w.admin.read('hifz_progress', { eq: { student_id: s } }))[0]
const inbox = async (uid: string, type: string) => (await w.as(uid).read('notifications', { eq: { type } })).length

test('Quran reference data in the database and the app agree', async () => {
  const s = await w.admin.read('surahs', { order: 'n' })
  expect(s.map((x) => [x.name, x.ayahs])).toEqual(SURAH_LIST)
  expect(s.at(-1).first_ayah + s.at(-1).ayahs - 1).toBe(6236)
  const j = await w.admin.read('juz', { order: 'n' })
  expect(j.map((x) => Number(x.ayahs.match(/\d+/)[0]))).toEqual(JUZ_FIRST)
})

describe('memorisation', () => {
  const part = (track: string, from: number, to: number, mastery = 'excellent', memory = 0) => ({ track, from, to, mastery, memory })
  const record = (s: string, parts: unknown[], extra = {}) => w.as(w.id.t1).call('record_session', { p_session: uuid(), p_student: s, p_parts: parts, ...extra })

  test('baseline juz are counted without being recitations', async () => {
    expect(await progress(w.S2)).toMatchObject({ juz_done: 2, total_ayahs: 6236 - JUZ_FIRST[28]! + 1 })
  })
  test('an accepted new portion extends what is memorised; overlap is not counted twice', async () => {
    await record(w.S1, [part('new', 6231, 6236)])
    await record(w.S1, [part('new', 6226, 6233)])
    expect(await progress(w.S1)).toMatchObject({ total_ayahs: 11, memorized: '{[6226,6237)}', pending_repeat: null })
    expect(await points(w.S1)).toBe(20)
  })
  test('too many mistakes in the new portion means repeating it', async () => {
    await record(w.S1, [part('new', 6222, 6225, 'weak', 4)])
    expect(await progress(w.S1)).toMatchObject({ total_ayahs: 11, pending_repeat: '[6222,6226)' })
    await record(w.S1, [part('new', 6222, 6225, 'good', 3)])
    expect(await progress(w.S1)).toMatchObject({ total_ayahs: 15, pending_repeat: null })
  })
  test('the tracks are judged separately', async () => {
    await record(w.S3, [part('new', 5673, 5680, 'excellent'), part('far', 6200, 6236, 'weak', 9)])
    expect(await progress(w.S3)).toMatchObject({ pending_repeat: null })
    expect(await w.admin.read('juz_reviews', { eq: { student_id: w.S3 } })).toMatchObject([{ juz: 30, weak: true }])
  })
  test('re-sending the same session (offline retry) changes nothing', async () => {
    const args = { p_session: uuid(), p_student: w.S1, p_parts: [part('near', 6226, 6236)] }
    await w.as(w.id.t1).call('record_session', args)
    const before = await points(w.S1)
    expect(await w.as(w.id.t1).call('record_session', args)).toEqual({ duplicate: true })
    expect(await points(w.S1)).toBe(before)
  })
  test('completing a juz earns the bonus; voiding the session takes everything back', async () => {
    const before = await points(w.S1), session = uuid()
    const r = await w.as(w.id.t1).call('record_session', { p_session: session, p_student: w.S1, p_parts: [part('new', 5673, 6221)] })
    expect(r).toMatchObject({ juz_completed: 1, points: 10 })
    expect(await points(w.S1)).toBe(before + 60)
    expect(await inbox(w.id.p1, 'achievement')).toBe(1)
    await w.as(w.id.t1).call('void_session', { p_session: session, p_reason: 'سُجّلت لطالب آخر' })
    expect(await progress(w.S1)).toMatchObject({ juz_done: 0, total_ayahs: 15 })
    expect(await points(w.S1)).toBe(before)
  })
  test('the next assignment is replaced each session and visible to the family', async () => {
    await record(w.S1, [part('near', 6226, 6236)], { p_next: [{ track: 'new', from: 6213, to: 6221 }] })
    expect(await w.as(w.id.p1).read('assignments', { eq: { student_id: w.S1 } })).toMatchObject([{ track: 'new', ayahs: '[6213,6222)' }])
    await record(w.S1, [part('near', 6226, 6236)])
    expect(await w.as(w.id.p1).read('assignments', { eq: { student_id: w.S1 } })).toEqual([])
  })
  test('nonsense is refused', async () => {
    await expect(record(w.S1, [])).rejects.toThrow('مقطعًا')
    await expect(record(w.S1, [part('new', 10, 5)])).rejects.toThrow('المقطع')
    await expect(record(w.S1, [part('new', 6230, 6237)])).rejects.toThrow('المقطع')
    await expect(record(w.S1, [part('new', 1, 7), part('new', 8, 9)])).rejects.toThrow('مكرر')
    await expect(record(w.S1, [part('new', 1, 7)], { p_date: w.day(1) })).rejects.toThrow('التاريخ')
  })
})

describe('attendance', () => {
  const mark = (date: string, status: string, s = w.S2) => w.as(w.id.t2).call('save_attendance', { p_date: date, p_marks: { [s]: status } })
  test('correcting a day moves only the difference in points', async () => {
    const p0 = await points(w.S2)
    await mark(w.day(-9), 'absent'); expect(await points(w.S2)).toBe(p0 - 3)
    await mark(w.day(-9), 'present'); expect(await points(w.S2)).toBe(p0 + 2)
    await mark(w.day(-9), 'present'); expect(await points(w.S2)).toBe(p0 + 2)
  })
  test('the third absence in a row alerts family, teacher and staff — once', async () => {
    for (const d of [-6, -5, -4]) await mark(w.day(d), 'absent')
    expect(await inbox(w.id.p2, 'absence_streak')).toBe(1)
    expect(await inbox(w.id.t2, 'absence_streak')).toBe(1)
    expect(await inbox(w.id.admin, 'absence_streak')).toBe(1)
    await mark(w.day(-3), 'absent')
    expect(await inbox(w.id.p2, 'absence_streak')).toBe(1)
  })
  test('an approved excuse refunds the absence but never overrides a presence', async () => {
    await mark(w.day(-2), 'present')
    const p0 = await points(w.S2)
    const e = await w.as(w.id.p2).call('submit_excuse', { p_student: w.S2, p_from: w.day(-3), p_to: w.day(-2), p_reason: 'مرض' })
    await expect(w.as(w.id.t1).call('decide_excuse', { p_id: e, p_approve: true })).rejects.toThrow('نطاقك')
    await w.as(w.id.t2).call('decide_excuse', { p_id: e, p_approve: true })
    expect(await points(w.S2)).toBe(p0 + 3)
    const days = await w.as(w.id.p2).read('attendance', { gte: { date: w.day(-3) }, order: 'date' })
    expect(days.map((d) => d.status)).toEqual(['excused', 'present'])
    await expect(w.as(w.id.t2).call('decide_excuse', { p_id: e, p_approve: false })).rejects.toThrow('مسبقًا')
  })
  test("a parent cannot excuse someone else's child", async () => {
    await expect(w.as(w.id.p1).call('submit_excuse', { p_student: w.S2, p_from: w.today, p_to: w.today, p_reason: 'سفر' })).rejects.toThrow('أبنائك')
  })
  test('QR check-in works once and only for the right teacher', async () => {
    const token = (await w.admin.read('students', { eq: { id: w.S1 } }))[0].qr_token
    await expect(w.as(w.id.t2).call('check_in', { p_token: token })).rejects.toThrow('نطاقك')
    expect(await w.as(w.id.t1).call('check_in', { p_token: token })).toMatchObject({ status: 'present', again: false })
    expect(await w.as(w.id.t1).call('check_in', { p_token: token })).toMatchObject({ again: true })
  })
  test('staff attendance', async () => {
    const t = w.as(w.id.t1)
    await expect(t.call('staff_check', { p_teacher: w.T1, p_kind: 'out' })).rejects.toThrow('الحضور أولًا')
    await t.call('staff_check', { p_teacher: w.T1, p_kind: 'in' }); await t.call('staff_check', { p_teacher: w.T1, p_kind: 'out' })
    await expect(t.call('staff_check', { p_teacher: w.T2, p_kind: 'in' })).rejects.toThrow('صلاحية')
    expect(await w.as(w.id.t2).read('staff_attendance')).toEqual([])
  })
})

describe('motivation', () => {
  test('rewards: balance is reserved by pending requests and deducted on approval', async () => {
    const r = await w.admin.call('save_reward', { p_id: null, p_name: 'مصحف', p_cost: 30, p_stock: 1 })
    await w.as(w.id.t1).call('grant_points', { p_student: w.S3, p_delta: 40, p_reason: 'مساعدة' })
    const bal = await points(w.S3)
    const q = await w.as(w.id.p1).call('request_reward', { p_reward: r, p_student: w.S3 })
    await expect(w.as(w.id.p1).call('request_reward', { p_reward: r, p_student: w.S3 })).rejects.toThrow('الرصيد المتاح')
    await w.admin.call('decide_redemption', { p_id: q, p_action: 'approve' })
    expect(await points(w.S3)).toBe(bal - 30)
    await expect(w.admin.call('decide_redemption', { p_id: q, p_action: 'approve' })).rejects.toThrow('لا يمكن')
    await expect(w.as(w.id.p1).call('request_reward', { p_reward: r, p_student: w.S1 })).rejects.toThrow('نفدت')
  })
  test('the ledger cannot be rewritten, even by the database owner', async () => {
    await expect(w.pg.db.query('update public.points_ledger set delta = 999')).rejects.toThrow('لا يُعدَّل')
  })
  test('private behaviour notes stay with the staff', async () => {
    await w.as(w.id.t1).call('add_behavior', { p_student: w.S1, p_kind: 'warning', p_category: 'أدب', p_description: 'خاصة', p_points: 5, p_shared: false })
    await w.as(w.id.t1).call('add_behavior', { p_student: w.S1, p_kind: 'positive', p_category: 'تعاون', p_description: 'عامة', p_points: 5 })
    expect((await w.as(w.id.p1).read('behavior_notes')).map((b) => b.description)).toEqual(['عامة'])
    expect((await w.as(w.id.t1).read('behavior_notes', { order: 'points' })).map((b) => b.points)).toEqual([-5, 5])
  })
  test('honour board shows names and scores to everyone signed in, and nobody else', async () => {
    const b = await w.as(w.id.p2).call<any[]>('honor_board', { p_month: null })
    expect(b.length).toBeGreaterThan(1); expect(b[0].rank).toBe(1)
    expect(await w.as(w.id.nobody).call('honor_board')).toEqual([])
  })
  test('competition ranks, ties share a rank, prizes follow', async () => {
    const c = await w.admin.call('save_competition', { p_id: null, p_title: 'مسابقة', p_description: '', p_starts: w.today, p_ends: w.day(5) })
    await w.as(w.id.p1).call('join_competition', { p_id: c, p_student: w.S1 }); await w.as(w.id.p1).call('join_competition', { p_id: c, p_student: w.S3 })
    await expect(w.as(w.id.p1).call('join_competition', { p_id: c, p_student: w.S2 })).rejects.toThrow('نطاقك')
    const p = await points(w.S1)
    await w.admin.call('close_competition', { p_id: c, p_scores: { [w.S1]: 95, [w.S3]: 90 } })
    expect(await points(w.S1)).toBe(p + 100)
  })
})

describe('exams & certificates', () => {
  const full = { hifz: 55, tajweed: 18, makharij: 9, waqf: 9 }, low = { hifz: 20, tajweed: 5, makharij: 5, waqf: 5 }
  test('official exam: committee grades, publishing issues certificates and points atomically', async () => {
    const make = (p: object) => w.admin.call('create_exam', { p_kind: 'official', p_title: 'امتحان جزء عم', p_circle: w.C1, p_date: w.today, p_from: 5673, p_to: 6236, p_certificate: 'حفظ جزء كامل', ...p })
    await expect(make({})).rejects.toThrow('لجنة')
    const e = await make({ p_examiners: [w.TX] })
    const ex = w.as(w.id.examiner), parent = w.as(w.id.p1)
    expect((await ex.read('students')).map((s) => s.id).sort()).toEqual([w.S1, w.S3].sort()) // only while on the committee
    await expect(w.as(w.id.t1).call('grade_entry', { p_exam: e, p_student: w.S1, p_scores: full })).rejects.toThrow('هذا الاختبار')
    await expect(ex.call('grade_entry', { p_exam: e, p_student: w.S1, p_scores: { ...full, hifz: 61 } })).rejects.toThrow('بين')
    expect(await ex.call('grade_entry', { p_exam: e, p_student: w.S1, p_scores: full })).toMatchObject({ percent: 91, grade: 'ممتاز', passed: true })
    await expect(ex.call('publish_exam', { p_id: e })).rejects.toThrow('عمر')
    await ex.call('grade_entry', { p_exam: e, p_student: w.S3, p_scores: low })
    expect(await parent.read('exam_entries')).toEqual([])
    const p = await points(w.S1)
    expect(await ex.call('publish_exam', { p_id: e })).toEqual({ passed: 1, total: 2 })
    expect(await points(w.S1)).toBe(p + 30)
    expect(await parent.read('exam_entries')).toHaveLength(2)
    await expect(ex.call('grade_entry', { p_exam: e, p_student: w.S3, p_scores: full })).rejects.toThrow('لا يمكن التعديل')
    const [c] = await parent.read('certificates')
    expect(c.serial).toMatch(/^DAR-\d{4}-0001$/)
    expect(await w.anon.call('verify_certificate', { p_code: c.verify_code.toLowerCase() })).toEqual({ serial: c.serial, student: 'محمد طارق', type: 'حفظ جزء كامل', grade: 'ممتاز', issued_on: w.today, valid: true })
    await w.admin.call('revoke_certificate', { p_id: c.id, p_reason: 'خطأ' })
    expect(await w.anon.call('verify_certificate', { p_code: c.verify_code })).toMatchObject({ valid: false })
    const r = await w.admin.call('create_retake', { p_exam: e, p_date: w.day(7) })
    expect((await w.admin.read('exam_entries', { eq: { exam_id: r } })).map((x) => x.student_id)).toEqual([w.S3])
  })
  test('a teacher runs periodic tests for their own circle only', async () => {
    const t = w.as(w.id.t1), base = { p_kind: 'periodic', p_title: 'أسبوعي', p_date: w.today }
    await expect(t.call('create_exam', { ...base, p_circle: w.C2 })).rejects.toThrow('حلقاتك')
    await expect(t.call('create_exam', { ...base, p_circle: w.C1, p_kind: 'official', p_examiners: [w.T1] })).rejects.toThrow('صلاحية')
    const e = await t.call('create_exam', { ...base, p_circle: w.C1 })
    await t.call('delete_exam', { p_id: e })
  })
})

describe('finance', () => {
  const acc = () => w.as(w.id.accountant)
  const month = () => w.today.slice(0, 7)
  test('monthly invoices are idempotent and honour discounts', async () => {
    const plan = await acc().call('save_fee_plan', { p_id: null, p_name: 'شهري', p_amount: 300 })
    await acc().call('set_billing', { p_student: w.S1, p_plan: plan, p_discount: 50, p_reason: 'يتيم' })
    await acc().call('set_billing', { p_student: w.S2, p_plan: plan })
    await acc().call('set_billing', { p_student: w.S3, p_plan: plan, p_discount: 100, p_reason: 'أخوة' })
    expect(await acc().call('generate_invoices', { p_period: month() })).toEqual({ created: 2, total: 450 })
    expect(await acc().call('generate_invoices', { p_period: month() })).toEqual({ created: 0, total: 0 })
    expect(await w.as(w.id.p1).read('invoice_status')).toHaveLength(1)
  })
  test('payment, overpayment, void: invoice and treasury always agree', async () => {
    const inv = (await acc().read('invoice_status', { eq: { student_id: w.S2 } }))[0]
    const p = await acc().call('record_payment', { p_invoice: inv.id, p_amount: 100 })
    expect(p).toMatchObject({ remaining: 200 }); expect(p.receipt_no).toMatch(/^R-\d{4}-00001$/)
    await expect(acc().call('record_payment', { p_invoice: inv.id, p_amount: 201 })).rejects.toThrow('المتبقي')
    await acc().call('record_payment', { p_invoice: inv.id, p_amount: 200, p_method: 'instapay' })
    expect((await acc().read('invoice_status', { eq: { id: inv.id } }))[0]).toMatchObject({ status: 'paid', remaining: 0 })
    await expect(acc().call('cancel_invoice', { p_id: inv.id, p_reason: 'x' })).rejects.toThrow('إيصالاتها')
    await acc().call('void_document', { p_kind: 'payment', p_id: p.id, p_reason: 'خطأ إدخال' })
    await expect(acc().call('void_document', { p_kind: 'payment', p_id: p.id, p_reason: 'مرة أخرى' })).rejects.toThrow('مسبقًا')
    expect((await acc().read('invoice_status', { eq: { id: inv.id } }))[0].remaining).toBe(100)
    expect(await acc().call('finance_summary', { p_month: month() })).toMatchObject({ due: 450, collected: 200, fees: 200, cash_box: 0, net: 200 })
    expect(await w.as(w.id.p2).read('payments')).toHaveLength(2)
    expect(await w.as(w.id.p1).read('payments')).toEqual([])
  })
  test('expenses, donations, payroll and the closing of the day', async () => {
    await acc().call('add_donation', { p_donor: '', p_amount: 5000 })
    await acc().call('add_expense', { p_category: 'إيجار', p_amount: 1000.5 })
    await acc().call('set_salary', { p_teacher: w.T1, p_amount: 2000 })
    expect(await acc().call('generate_payroll', { p_month: month() })).toBe(1)
    expect(await acc().call('generate_payroll', { p_month: month() })).toBe(0)
    const [slip] = await acc().read('payslips')
    await acc().call('update_payslip', { p_id: slip.id, p_bonus: 200, p_deductions: 100 })
    await expect(acc().call('update_payslip', { p_id: slip.id, p_bonus: 0, p_deductions: 9000 })).rejects.toThrow('الخصومات')
    await acc().call('pay_payslip', { p_id: slip.id })
    await expect(acc().call('pay_payslip', { p_id: slip.id })).rejects.toThrow('مسبقًا')
    expect(await w.as(w.id.t1).read('payslips')).toMatchObject([{ net: 2100 }]); expect(await w.as(w.id.t2).read('payslips')).toEqual([])
    expect(await acc().call('finance_summary', { p_month: month() })).toMatchObject({ donations: 5000, expenses: 1000.5, payroll: 2100, cash_box: 1899.5 })
    expect(await acc().call('close_day', { p_date: w.today, p_counted: 1890 })).toEqual({ expected: 1899.5, diff: -9.5 })
    await expect(acc().call('add_expense', { p_category: 'أخرى', p_amount: 5 })).rejects.toThrow('أُقفلت')
    await expect(w.pg.db.query('delete from public.cash_entries')).rejects.toThrow('لا يُعدَّل')
  })
})

describe('admissions & reception', () => {
  const form = (over = {}) => ({ p: { full_name: 'سارة محمود أحمد', birth_date: '2016-05-05', gender: 'female', guardian_name: 'محمود أحمد', phone: '٠١٢٢٢٢٢٢٢٢٢', juz_count: 3, ...over } })
  test('apply → track → interview → accept, all consistent', async () => {
    const code = await w.anon.call('submit_application', form())
    expect(await w.anon.call('track_application', { p_code: code, p_last4: '2222' })).toMatchObject({ name: 'سارة', status: 'pending' })
    expect(await w.anon.call('track_application', { p_code: code, p_last4: '0000' })).toBeNull()
    const [a] = await w.as(w.id.secretary).read('applications')
    await w.as(w.id.supervisor).call('move_application', { p_id: a.id, p_status: 'interview', p_at: `${w.day(2)}T10:00:00Z` })
    const r = await w.admin.call('approve_application', { p_id: a.id, p_circle: w.C1 })
    expect(r.invite).toHaveLength(10)
    expect(await progress(r.student_id)).toMatchObject({ juz_done: 3 })
    await expect(w.admin.call('approve_application', { p_id: a.id, p_circle: w.C1 })).rejects.toThrow('بالفعل')
  })
  test('a full circle refuses the acceptance and leaves nothing behind', async () => {
    await w.anon.call('submit_application', form({ full_name: 'ليلى حسن', phone: '01555555555' }))
    const [a] = await w.admin.read('applications', { eq: { full_name: 'ليلى حسن' } })
    await expect(w.admin.call('approve_application', { p_id: a.id, p_circle: w.C2 })).rejects.toThrow('اكتملت سعة')
    expect(await w.admin.read('guardians', { eq: { phone: '01555555555' } })).toEqual([])
  })
  test('siblings join the same guardian without a second invitation', async () => {
    await w.anon.call('submit_application', form({ full_name: 'هدى طارق علي', phone: '01012345678', guardian_name: 'أبو محمد' }))
    const [a] = await w.admin.read('applications', { eq: { full_name: 'هدى طارق علي' } })
    expect((await w.admin.call('approve_application', { p_id: a.id, p_circle: w.C1 })).invite).toBeNull()
    expect((await w.as(w.id.p1).read('students')).map((s) => s.full_name)).toContain('هدى طارق علي')
  })
  test('bad input and floods are refused', async () => {
    await expect(w.anon.call('submit_application', form({ phone: '123' }))).rejects.toThrow('الهاتف')
    await expect(w.anon.call('submit_application', form({ full_name: 'سارة' }))).rejects.toThrow('كاملًا')
    await expect(w.anon.call('submit_application', form({ national_id: '12' }))).rejects.toThrow('القومي')
    for (let i = 0; i < 3; i++) await w.anon.call('book_visit', { p_name: 'زائر كريم', p_phone: '01000000000', p_purpose: 'زيارة', p_date: w.day(1), p_slot: 'صباحًا' })
    await expect(w.anon.call('book_visit', { p_name: 'زائر كريم', p_phone: '01000000000', p_purpose: 'زيارة', p_date: w.day(1), p_slot: 'صباحًا' })).rejects.toThrow('طلبات كثيرة')
  })
  test('inquiry round trip', async () => {
    const ref = await w.anon.call('send_inquiry', { p_type: 'inquiry', p_name: 'سائل', p_phone: '01099999999', p_message: 'ما مواعيد الحلقات؟' })
    const [q] = await w.as(w.id.secretary).read('inquiries')
    await w.as(w.id.secretary).call('reply_inquiry', { p_id: q.id, p_text: 'من ٤ إلى ٧', p_close: true })
    expect(await w.anon.call('track_inquiry', { p_ref: ref, p_last4: '9999' })).toMatchObject({ status: 'closed', replies: [{ text: 'من ٤ إلى ٧' }] })
  })
  test('import is all or nothing and names the bad row', async () => {
    const row = (name: string, phone: string) => ({ name, birth: '', circle: 'حلقة أ', guardian: 'ولي', phone })
    const n = (await w.admin.read('students')).length
    await expect(w.admin.call('import_students', { p_rows: [row('أحمد علي', '01011111111'), row('خالد علي', '55')] })).rejects.toThrow('الصف 2')
    expect(await w.admin.read('students')).toHaveLength(n)
    expect(await w.admin.call('import_students', { p_rows: [row('أحمد علي', '01011111111'), row('خالد علي', '01011111111')] })).toBe(2)
  })
})

describe('communication', () => {
  test('conversations reach only their two sides', async () => {
    const p = w.as(w.id.p1), t = w.as(w.id.t1)
    const conv = await p.call('send_message', { p_guardian: null, p_teacher: w.T1, p_body: 'السلام عليكم' })
    await expect(p.call('send_message', { p_guardian: null, p_teacher: w.T2, p_body: 'x' })).rejects.toThrow('محفّظ أبنائك')
    await t.call('send_message', { p_guardian: w.G1, p_teacher: w.T1, p_body: 'وعليكم السلام' })
    await expect(t.call('send_message', { p_guardian: w.G2, p_teacher: w.T1, p_body: 'x' })).rejects.toThrow('حلقاتك')
    expect((await p.read('conversations'))[0]).toMatchObject({ id: conv, guardian_unread: 1, staff_unread: 0 })
    for (const other of [w.id.admin, w.id.t2, w.id.p2, w.id.s1]) expect(await w.as(other).read('messages')).toEqual([])
    await p.call('read_conversation', { p_id: conv })
    expect(await p.call('pulse')).toMatchObject({ messages: 0 })
    await p.call('send_message', { p_guardian: null, p_teacher: null, p_body: 'للإدارة' })
    expect(await w.as(w.id.secretary).read('messages')).toHaveLength(1)
  })
  test('news respects its audience and collects acknowledgements', async () => {
    const id = await w.admin.call('publish_news', { p_title: 'تعميم', p_body: 'نص', p_audience: 'parents', p_needs_ack: true })
    expect(await w.as(w.id.t1).read('news')).toEqual([])
    await expect(w.as(w.id.t1).call('ack_news', { p_id: id })).rejects.toThrow('غير موجود')
    expect(await w.as(w.id.p1).call('pulse')).toMatchObject({ acks: 1 })
    await w.as(w.id.p1).call('ack_news', { p_id: id })
    expect(await w.as(w.id.p1).call('pulse')).toMatchObject({ acks: 0 })
    expect(await w.admin.read('news_acks')).toHaveLength(1)
  })
  test('notifications sent before a parent had an account are waiting for them', async () => {
    const [s] = await w.admin.read('students', { eq: { full_name: 'سارة محمود أحمد' } })
    const code = await w.as(w.id.secretary).call('create_invite', { p_role: 'parent', p_link: s.guardian_id })
    await w.as(w.id.nobody).call('claim_invite', { p_code: code })
    expect(await w.as(w.id.nobody).read('notifications')).toMatchObject([{ type: 'admission' }])
  })
})

describe('insights', () => {
  test('reports cover only what the caller may see', async () => {
    const args = { p_from: w.day(-30), p_to: w.today }
    const mine = await w.as(w.id.t2).call<any[]>('report_students', args)
    expect(mine).toHaveLength(1)
    expect(mine[0]).toMatchObject({ student_id: w.S2, attendance_rate: 40, absent: 3, excused: 1 })
    expect((await w.admin.call<any[]>('report_students', args)).length).toBeGreaterThan(3)
  })
  test('day summary, daily progress and the evening digest', async () => {
    expect(await w.as(w.id.p1).call('day_summary', { p_student: w.S1 })).toMatchObject({ attendance: 'present' })
    expect((await w.as(w.id.p1).call<any>('day_summary', { p_student: w.S2 })).recitations).toEqual([])
    expect(await w.admin.call('daily_progress', { p_days: 7 })).toHaveLength(7)
    expect(Number(await w.sql('select app.send_daily_digest()'))).toBeGreaterThan(0)
    expect(Number(await w.sql('select app.send_daily_digest()'))).toBe(0)
  })
  test('sensitive changes are on the audit trail with who and what', async () => {
    await w.admin.call('update_student', { p_id: w.S2, p_name: 'زياد ناصر عمر', p_birth: '2015-01-01', p_gender: 'male', p_circle: w.C2, p_status: 'active' })
    const [a] = await w.admin.read('audit_log', { eq: { entity: 'students', action: 'update' }, order: 'at.desc', limit: 1 })
    expect(a).toMatchObject({ actor_name: 'المدير', before: { full_name: 'زياد ناصر' }, after: { full_name: 'زياد ناصر عمر' } })
    expect(await w.as(w.id.supervisor).read('audit_log')).toEqual([])
  })
  test('circles cannot share a room or a teacher at the same time', async () => {
    const c = (id: string, name: string, t: string, s: string, e: string) => w.admin.call('save_circle', { p_id: id, p_name: name, p_level: 'مبتدئ', p_teacher: t, p_capacity: 9, p_room: 'القاعة 1', p_days: [0, 2], p_starts: s, p_ends: e })
    await c(w.C1, 'حلقة أ', w.T1, '16:00', '18:00')
    await expect(c(w.C2, 'حلقة ب', w.T2, '17:00', '19:00')).rejects.toThrow('محجوزة')
    await c(w.C2, 'حلقة ب', w.T2, '18:00', '19:00')
  })
})
