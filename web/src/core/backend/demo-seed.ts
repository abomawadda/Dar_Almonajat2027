// Two weeks of believable activity, created through the same functions people use.
import { suggestFar, suggestNear, suggestNew, type Mastery, type ProgressRow, type ReviewRow } from '@/domain/hifz'
import { parseRanges, toPortion } from '@/domain/quran'
import type { PgRunner } from './pg'

export async function seedDemo(pg: PgRunner) {
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const ids: Record<string, string> = {}
  const user = async (k: string) => (ids[k] = (await pg.db.query<{ id: string }>('insert into auth.users (email) values ($1) returning id', [k])).rows[0]!.id)
  const one = async <T>(sql: string, p: unknown[] = []) => Object.values((await pg.db.query<Record<string, T>>(sql, p)).rows[0]!)[0]!
  await user('admin')
  const call = <T = string>(who: string, fn: string, args: Record<string, unknown> = {}) => pg.call<T>(ids[who]!, fn, args)
  const join = async (k: string, code: unknown) => { await user(k); await call(k, 'claim_invite', { p_code: code }) }
  await call('admin', 'claim_invite', { p_code: await one(`select app.first_admin_invite('محمود العراقي')`) })
  const staff = async (role: string, name: string) => join(role, await call('admin', 'create_invite', { p_role: role, p_name: name }))
  await staff('supervisor', 'خالد الشافعي'); await staff('accountant', 'هشام عبد الحميد'); await staff('secretary', 'منى السيد')
  const teacher = (n: string, s: string, ph: string) => call('admin', 'save_teacher', { p_id: null, p_name: n, p_specialization: s, p_phone: ph })
  const T = [await teacher('الشيخ سعد المنشاوي', 'تحفيظ وتجويد', '01001110001'), await teacher('الشيخ عبد الله الحصري', 'تحفيظ', '01001110002'), await teacher('الشيخ يوسف عبد الباسط', 'تأسيس ونور البيان', '01001110003')]
  await join('teacher', await call('admin', 'create_invite', { p_role: 'teacher', p_link: T[0] }))
  const X = await teacher('الشيخ أحمد الرفاعي', 'لجنة اختبارات', '01001110004')
  await join('examiner', await call('admin', 'create_invite', { p_role: 'examiner', p_link: X }))
  const circle = (n: string, l: string, t: string, room: string, days: number[], a: string, b: string) =>
    call('admin', 'save_circle', { p_id: null, p_name: n, p_level: l, p_teacher: t, p_capacity: 15, p_room: room, p_days: days, p_starts: a, p_ends: b })
  const C = [await circle('حلقة الإتقان', 'متقدم', T[0]!, 'القاعة 1', [0, 1, 2, 3, 4, 5], '16:00', '18:00'), await circle('حلقة النور', 'متوسط', T[1]!, 'القاعة 2', [0, 2, 4], '16:00', '18:00'), await circle('حلقة البراعم', 'مبتدئ', T[2]!, 'القاعة 3', [1, 3, 5], '10:00', '12:00')]
  const roster: [string, string, string, number, number, string, string?][] = [
    ['محمد طارق الشناوي', 'طارق الشناوي', '01012345678', 0, 6, '2014-04-02'], ['إبراهيم عادل الزيات', 'عادل الزيات', '01112345671', 0, 14, '2012-01-11'],
    ['ياسين هاني مراد', 'هاني مراد', '01112345672', 0, 9, '2013-06-19'], ['عمر حسام الدين', 'حسام الدين علي', '01212345673', 0, 4, '2014-11-05'],
    ['سيف كريم البنا', 'كريم البنا', '01512345674', 0, 11, '2012-09-23'], ['آدم وليد نصار', 'وليد نصار', '01012345675', 0, 3, '2015-02-14'],
    ['يوسف محمود الجندي', 'محمود الجندي', '01012345676', 1, 5, '2014-07-20'], ['زياد ناصر الدسوقي', 'ناصر الدسوقي', '01112345677', 1, 2, '2014-03-15'],
    ['مريم أشرف حلمي', 'أشرف حلمي', '01212345679', 1, 7, '2013-12-01', 'female'], ['عبد الرحمن طارق الشناوي', 'طارق الشناوي', '01012345678', 2, 0, '2018-06-01'],
    ['لينا سامح فوزي', 'سامح فوزي', '01512345680', 2, 1, '2017-10-10', 'female'], ['حمزة إيهاب سالم', 'إيهاب سالم', '01012345681', 2, 0, '2018-01-28']
  ]
  const S: string[] = []
  for (const [n, g, ph, c, juz, birth, gender] of roster) S.push(await call('admin', 'add_student', { p_name: n, p_birth: birth, p_gender: gender ?? 'male', p_guardian_name: g, p_guardian_phone: ph, p_circle: C[c], p_juz: juz }))
  await join('parent', await call('admin', 'create_invite', { p_role: 'parent', p_link: await one(`select guardian_id from public.students where id = $1`, [S[0]]) }))
  await join('student', await call('admin', 'create_invite', { p_role: 'student', p_link: S[0] }))

  const today = await one<string>('select app.today()::text')
  const day = (n: number) => new Date(Date.parse(today) + n * 864e5).toISOString().slice(0, 10)
  for (let d = -13; d <= 0; d++) {
    const date = day(d)
    if (new Date(date).getUTCDay() === 5) continue // Friday
    const marks: Record<string, string> = {}
    for (const [i, s] of S.entries()) {
      if (d === 0 && i % 3 === 0) continue // today is still in progress
      const r = rnd()
      marks[s] = i === 7 && d > -5 ? 'absent' : r < 0.85 ? 'present' : r < 0.93 ? 'late' : 'absent'
    }
    await call('admin', 'save_attendance', { p_date: date, p_marks: marks })
    for (const [i, s] of S.entries()) {
      if (!marks[s] || marks[s] === 'absent' || rnd() < 0.2 || (d === 0 && i % 2)) continue
      const p = (await pg.read<ProgressRow>(ids.admin!, 'hifz_progress', { eq: { student_id: s } }))[0]!
      const rv = await pg.read<ReviewRow>(ids.admin!, 'juz_reviews', { eq: { student_id: s } })
      const skill = [0.9, 0.95, 0.8, 0.6, 0.9, 0.7, 0.8, 0.35, 0.95, 0.7, 0.8, 0.6][i]!
      const grade = () => { const m = Math.floor(rnd() * (1 - skill) * 14); return { memory: m, tajweed: Math.floor(rnd() * 3), mastery: (m <= 1 ? 'excellent' : m <= 3 ? 'good' : m <= 5 ? 'average' : 'weak') as Mastery } }
      const parts = Object.entries({ new: suggestNew(p), near: suggestNear(p), far: suggestFar(p, rv, date) }).filter(([, x]) => x).map(([track, x]) => ({ track, from: x!.from, to: x!.to, ...grade() }))
      const nw = suggestNew({ ...p, memorized: `{${[...parseRanges(p.memorized), parts[0]!].sort((a, b) => a.from - b.from).map((r) => `[${r.from},${r.to + 1})`).join(',')}}`, pending_repeat: null })
      await call('admin', 'record_session', { p_session: crypto.randomUUID(), p_student: s, p_parts: parts, p_next: nw ? [{ track: 'new', from: nw.from, to: nw.to }] : [], p_date: date })
    }
  }
  await call('teacher', 'add_behavior', { p_student: S[0], p_kind: 'positive', p_category: 'تعاون وتميّز', p_description: 'ساعد زميله في مراجعة سورة الملك', p_points: 5 })
  await call('teacher', 'add_behavior', { p_student: S[3], p_kind: 'warning', p_category: 'أدب وسلوك', p_description: 'الحديث أثناء تسميع زملائه', p_points: 2 })
  for (const [n, c, k] of [['مصحف التجويد', 150, 6], ['كرة قدم', 220, 2], ['قسيمة مكتبة', 90, 10]] as const) await call('admin', 'save_reward', { p_id: null, p_name: n, p_cost: c, p_stock: k })
  const comp = await call('supervisor', 'save_competition', { p_id: null, p_title: 'مسابقة سورة الكهف', p_description: 'حفظ سورة الكهف كاملة مع أحكام التجويد.', p_starts: today, p_ends: day(20) })
  for (const s of [S[0], S[1], S[4], S[8]]) await call('admin', 'join_competition', { p_id: comp, p_student: s })

  const amma = toPortion({ unit: 'juz', a: 30, b: 30 })!
  const ex = await call('supervisor', 'create_exam', { p_kind: 'official', p_title: 'امتحان جزء عمّ', p_circle: C[0], p_date: day(-3), p_from: amma.from, p_to: amma.to, p_examiners: [X], p_certificate: 'حفظ جزء عمّ' })
  for (const [i, s] of S.slice(0, 6).entries()) await call('examiner', 'grade_entry', { p_exam: ex, p_student: s, p_scores: { hifz: [57, 58, 52, 30, 55, 48][i], tajweed: [18, 19, 16, 9, 17, 15][i], makharij: 9, waqf: 8 } })
  await call('examiner', 'publish_exam', { p_id: ex })
  await call('supervisor', 'create_exam', { p_kind: 'official', p_title: 'امتحان الأجزاء الخمسة', p_circle: C[0], p_date: day(4), p_examiners: [X, T[1]], p_certificate: 'حفظ خمسة أجزاء' })

  const plan = await call('accountant', 'save_fee_plan', { p_id: null, p_name: 'الاشتراك الشهري', p_amount: 300 })
  for (const [i, s] of S.entries()) await call('accountant', 'set_billing', { p_student: s, p_plan: plan, p_discount: i === 9 ? 25 : i === 10 ? 50 : 0, p_reason: i === 9 ? 'أخوة' : i === 10 ? 'ظروف خاصة' : null })
  await call('accountant', 'generate_invoices', { p_period: today.slice(0, 7) })
  const inv = await pg.read<{ id: string; amount: number }>(ids.accountant!, 'invoice_status')
  for (const [i, v] of inv.entries()) if (i % 3) await call('accountant', 'record_payment', { p_invoice: v.id, p_amount: i % 4 === 1 ? 100 : v.amount, p_method: i % 2 ? 'cash' : 'instapay' })
  await call('accountant', 'add_donation', { p_donor: 'فاعل خير', p_amount: 5000, p_purpose: 'general' })
  await call('accountant', 'add_expense', { p_category: 'أدوات ومصاحف', p_amount: 840, p_vendor: 'مكتبة الأزهر' })
  await call('accountant', 'add_expense', { p_category: 'كهرباء ومياه', p_amount: 465 })
  for (const [i, t] of T.entries()) await call('accountant', 'set_salary', { p_teacher: t, p_amount: 2500 - i * 250 })

  const news = (t: string, b: string, a: string, ack = false) => call('admin', 'publish_news', { p_title: t, p_body: b, p_audience: a, p_needs_ack: ack })
  await news('حفل تكريم الحفّاظ', 'يسر الدار دعوتكم لحضور حفل تكريم من أتمّوا حفظ أجزائهم هذا الفصل.', 'all')
  await news('مواعيد الحلقات خلال الامتحانات المدرسية', 'تُقدَّم الحلقات ساعة واحدة خلال فترة الامتحانات. نرجو الإقرار بالاطلاع.', 'families', true)
  await call('supervisor', 'save_event', { p_id: null, p_title: 'حفل تكريم الحفّاظ', p_type: 'celebration', p_date: day(9), p_time: '18:00', p_place: 'المصلى' })
  await call('supervisor', 'save_event', { p_id: null, p_title: 'لقاء أولياء الأمور', p_type: 'meeting', p_date: day(15), p_time: '17:00', p_place: 'القاعة 1' })
  await call('parent', 'send_message', { p_guardian: null, p_teacher: T[0], p_body: 'السلام عليكم يا شيخ، كيف حال محمد في المراجعة هذا الأسبوع؟' })
  await call('parent', 'submit_excuse', { p_student: S[9], p_from: day(1), p_to: day(2), p_reason: 'سفر' })
  const anon = (fn: string, args: object) => pg.call(null, fn, args as Record<string, unknown>)
  await anon('submit_application', { p: { full_name: 'نور الدين أحمد صبري', birth_date: '2015-08-12', gender: 'male', guardian_name: 'أحمد صبري', relation: 'الأب', phone: '01098765432', level: 'متوسط', juz_count: 2, school_stage: 'الابتدائية', notes: 'يفضّل الفترة المسائية' } })
  await anon('submit_application', { p: { full_name: 'جنى مصطفى كامل', birth_date: '2017-03-30', gender: 'female', guardian_name: 'مصطفى كامل', relation: 'الأب', phone: '01198765433', level: 'مبتدئ', juz_count: 0 } })
  await anon('book_visit', { p_name: 'سمير عبد العزيز', p_phone: '01298765434', p_purpose: 'التعرف على الدار', p_date: day(1), p_slot: '4:00 – 6:00 مساءً' })
  await anon('send_inquiry', { p_type: 'inquiry', p_name: 'هالة فتحي', p_phone: '01598765435', p_message: 'هل توجد حلقات للسيدات في الفترة الصباحية؟' })
  return ids
}
