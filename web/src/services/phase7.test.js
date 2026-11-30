import { describe, it, expect, beforeEach } from 'vitest'
import { setDb, db } from '@/lib/backend'
import { createMemoryAdapter } from '@/lib/db/memory'
import { seedDemo } from '@/data/seed'
import * as admissions from './admissions'
import { bookVisit, moveVisit, registerWalkIn, replyInquiry, sendInquiry, trackInquiry } from './visitors'
import { saveGroupSchedule, sessionsOn, createEvent } from './schedule'
import { commitImport, parseCsv, previewImport } from './studentsIO'
import { getPublicSite, savePublicSite } from './site'
import { addDays, todayKey } from '@/lib/format'

const admin = { uid: 'demo-admin', role: 'admin', linkedId: 'demo-admin', name: 'المدير' }
const sec = { uid: 'demo-secretary', role: 'secretary', linkedId: 'demo-secretary', name: 'الاستقبال' }
beforeEach(async () => { setDb(createMemoryAdapter()); await seedDemo(db()) })

describe('application tracking', () => {
  it('mirrors status changes for the public with code + phone check', async () => {
    const { id, trackCode } = await admissions.submitApplication({ fullName: 'سليم أحمد فؤاد', birthDate: '2016-01-01', guardianName: 'أحمد', phone: '01012345678' })
    expect(trackCode).toMatch(/^[A-Z2-9]{8}$/)
    expect((await admissions.trackApplication(trackCode.toLowerCase(), '5678'))).toMatchObject({ status: 'pending', firstName: 'سليم' })
    await admissions.startReview(id, sec)
    await admissions.scheduleInterview(id, new Date().toISOString(), '', sec)
    expect((await admissions.trackApplication(trackCode, '5678')).status).toBe('interview_scheduled')
    await admissions.reject(id, { reason: 'عدم استيفاء شروط السن' }, admin)
    expect((await admissions.trackApplication(trackCode, '5678'))).toMatchObject({ status: 'rejected', note: 'عدم استيفاء شروط السن' })
    // the mirror never exposes the application itself
    expect(Object.keys(await db().get('appStatus', trackCode)).sort()).not.toContain('guardianInfo')
    await expect(admissions.trackApplication(trackCode, '1111')).rejects.toThrow()
  })
})

describe('visits & inquiries', () => {
  it('booking → confirm → check-in → check-out; walk-ins; validation', async () => {
    expect(() => bookVisit({ name: 'أحمد علي', phone: '123', purpose: 'التعرف على الدار', date: todayKey(), slot: '9:00 – 11:00 صباحًا' })).toThrow('الهاتف')
    expect(() => bookVisit({ name: 'أحمد علي', phone: '01012345678', purpose: 'التعرف على الدار', date: todayKey(addDays(-1)), slot: '9:00 – 11:00 صباحًا' })).toThrow('تاريخ')
    const id = await bookVisit({ name: 'أحمد علي', phone: '01012345678', purpose: 'التعرف على الدار', date: todayKey(), slot: '9:00 – 11:00 صباحًا' })
    let v = { id, ...(await db().get('visits', id)) }
    expect(() => moveVisit(v, 'checkout', sec)).toThrow()
    await moveVisit(v, 'confirm', sec); v = { id, ...(await db().get('visits', id)) }
    await moveVisit(v, 'checkin', sec); v = { id, ...(await db().get('visits', id)) }
    expect(v.status).toBe('inside')
    await moveVisit(v, 'checkout', sec)
    expect((await db().get('visits', id))).toMatchObject({ status: 'done' })
    const w = await registerWalkIn({ name: 'زائر كريم', purpose: 'تبرع أو كفالة', host: 'المدير' }, sec)
    expect((await db().get('visits', w)).status).toBe('inside')
  })

  it('inquiry → reply → public follow-up; logged-in sender gets notified', async () => {
    await expect(sendInquiry({ type: 'complaint', name: 'ولي أمر', phone: '01112345678', message: 'قصير' })).rejects.toThrow('10')
    const ref = await sendInquiry({ type: 'complaint', name: 'طارق الشناوي', phone: '01112345678', message: 'تأخر بدء الحلقة يوم السبت ربع ساعة' }, { uid: 'P1', role: 'parent', linkedId: 'P1' })
    const inq = { id: ref, ...(await db().get('inquiries', ref)) }
    await replyInquiry(inq, 'نعتذر، تمت معالجة الأمر مع المحفظ', true, admin)
    const t = await trackInquiry(ref, '5678')
    expect(t).toMatchObject({ status: 'closed' })
    expect(t.replies[0].text).toMatch(/نعتذر/)
    expect(Object.keys(t)).not.toContain('phone')
    const n = await db().list('notifications', { where: [['userId', '==', 'P1'], ['type', '==', 'inquiry']] })
    expect(n).toHaveLength(1)
    await expect(trackInquiry(ref, '0000')).rejects.toThrow()
  })
})

describe('schedule & events', () => {
  it('refuses room clashes and lists sessions per day', async () => {
    const groups = await db().list('groups')
    const g2 = groups.find((g) => g.id === 'G2')
    // G1 uses القاعة 1 on Sat/Mon/Wed 16–18
    expect(() => saveGroupSchedule(g2, { days: ['السبت'], from: '17:00', to: '19:00', room: 'القاعة 1' }, groups)).toThrow('محجوزة')
    expect(() => saveGroupSchedule(g2, { days: ['السبت'], from: '18:00', to: '17:00', room: 'القاعة 3' }, groups)).toThrow()
    await saveGroupSchedule(g2, { days: ['السبت'], from: '18:00', to: '19:30', room: 'القاعة 1' }, groups) // back-to-back is fine
    const after = await db().list('groups')
    expect(sessionsOn('السبت', after).map((g) => g.id)).toEqual(['G3', 'G1', 'G2'])
    expect(() => createEvent({ title: 'x', type: 'trip', date: todayKey() }, admin)).toThrow()
  })
})

describe('students import', () => {
  it('parses CSV, previews errors, links parents by phone and updates group counts', async () => {
    expect(parseCsv('﻿a,"b, c"\r\n1,"x ""q"""\n')).toEqual([['a', 'b, c'], ['1', 'x "q"']])
    const groups = await db().list('groups')
    const existing = await db().list('students')
    const p1 = await db().get('parents', 'P1')
    const csv = [
      'اسم الطالب,تاريخ الميلاد,الجنس,الحلقة,اسم ولي الأمر,هاتف ولي الأمر,الأجزاء المحفوظة',
      `يوسف طارق الشناوي,5/3/2017,ذكر,${groups[0].name},طارق,${p1.phone},2`,
      `مريم سعيد عبدالله,2018-01-10,أنثى,${groups[1].name},سعيد,01099998888,0`,
      'اسم,2018-01-10,ذكر,حلقة غير موجودة,س,123,0',
      `${existing[0].personalInfo.fullName},,ذكر,${groups[0].name},x,01011112222,1`
    ].join('\n')
    const pv = previewImport(csv, groups, existing)
    expect(pv.map((p) => p.ok)).toEqual([true, true, false, false])
    expect(pv[0].data.birthDate).toBe('2017-03-05')
    expect(pv[2].errors.length).toBe(3)
    const before = (await db().get('groups', groups[0].id)).studentCount
    const r = await commitImport(pv, admin)
    expect(r).toEqual({ students: 2, newParents: 1 })
    expect((await db().get('parents', 'P1')).childrenIds.length).toBe(p1.childrenIds.length + 1)
    expect((await db().get('groups', groups[0].id)).studentCount).toBe(before + 1)
  })
})

describe('public site', () => {
  it('defaults then saves', async () => {
    expect((await getPublicSite()).name).toMatch(/دار المناجاة/)
    await savePublicSite({ ...(await getPublicSite()), phone: '0123', programs: [{ name: 'تجويد', time: 'الجمعة' }, { name: '' }] }, admin)
    const s = await getPublicSite()
    expect(s.programs).toEqual([{ name: 'تجويد', time: 'الجمعة' }])
  })
})
