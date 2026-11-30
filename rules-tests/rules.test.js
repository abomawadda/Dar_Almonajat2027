// Security-rules tests against the Firestore emulator (run: npm test, inside emulators:exec).
import { test, before, after, beforeEach } from 'node:test'
import { readFileSync } from 'node:fs'
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing'
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, getDocs } from 'firebase/firestore'

let env
const users = {
  admin: { role: 'admin' },
  t1: { role: 'teacher', teacherId: 'T1' },
  t2: { role: 'teacher', teacherId: 'T2' },
  p1: { role: 'parent', parentId: 'P1' },
  p2: { role: 'parent', parentId: 'P2' },
  s1: { role: 'student', studentId: 'S1' },
  acc: { role: 'accountant' },
  sec: { role: 'secretary' }
}
const as = (uid) => env.authenticatedContext(uid).firestore()
const anon = () => env.unauthenticatedContext().firestore()

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-dar',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 }
  })
})
after(() => env.cleanup())
beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    for (const [uid, p] of Object.entries(users)) await setDoc(doc(db, 'users', uid), { ...p, isActive: true })
    await setDoc(doc(db, 'students', 'S1'), { parentId: 'P1', academicInfo: { groupId: 'G1', teacherId: 'T1' } })
    await setDoc(doc(db, 'conversations', 'P1__T1'), { participants: ['P1', 'T1'], parentId: 'P1', other: 'T1', unread: {} })
    await setDoc(doc(db, 'chatMessages', 'm1'), { convId: 'P1__T1', participants: ['P1', 'T1'], from: 'P1', text: 'السلام عليكم' })
    await setDoc(doc(db, 'certVerify', 'ABCDEFGH'), { serial: 'DAR-2026-0001', studentName: 'محمد', status: 'valid' })
    await setDoc(doc(db, 'examResults', 'E1_S1'), { examId: 'E1', studentId: 'S1', parentId: 'P1', published: false, total: 80 })
    await setDoc(doc(db, 'pointsLedger', 'L1'), { studentId: 'S1', parentId: 'P1', delta: 5 })
    await setDoc(doc(db, 'invoices', '2026-11_S1'), { studentId: 'S1', parentId: 'P1', amount: 200, paid: 0, status: 'due' })
    await setDoc(doc(db, 'payments', 'PAY1'), { studentId: 'S1', parentId: 'P1', amount: 200, status: 'valid' })
    await setDoc(doc(db, 'cashEntries', 'C1'), { direction: 'in', amount: 200 })
    await setDoc(doc(db, 'teachers', 'T1'), { name: 'الشيخ', salary: 3000 })
    await setDoc(doc(db, 'appStatus', 'ABCD2345'), { status: 'pending', phoneLast4: '5678' })
    await setDoc(doc(db, 'applications', 'A1'), { status: 'pending', trackCode: 'ABCD2345' })
    await setDoc(doc(db, 'inquiries', 'QWER2345'), { status: 'open', replies: [], phone: '01012345678', message: 'x' })
    await setDoc(doc(db, 'groups', 'G1'), { name: 'ح1', teacherId: 'T1' })
    await setDoc(doc(db, 'excuses', 'X1'), { studentId: 'S1', parentId: 'P1', teacherId: 'T1', status: 'pending' })
  })
})

test('messages: participants only; sender must be me; no edits', async () => {
  await assertSucceeds(getDoc(doc(as('p1'), 'conversations', 'P1__T1')))
  await assertSucceeds(getDoc(doc(as('t1'), 'conversations', 'P1__T1')))
  await assertFails(getDoc(doc(as('p2'), 'conversations', 'P1__T1')))
  await assertFails(getDoc(doc(as('t2'), 'conversations', 'P1__T1')))
  await assertSucceeds(getDocs(query(collection(as('t1'), 'conversations'), where('participants', 'array-contains', 'T1'))))
  await assertSucceeds(getDocs(query(collection(as('p1'), 'chatMessages'), where('convId', '==', 'P1__T1'), where('participants', 'array-contains', 'P1'))))
  await assertSucceeds(setDoc(doc(as('t1'), 'chatMessages', 'm2'), { convId: 'P1__T1', participants: ['P1', 'T1'], from: 'T1', text: 'وعليكم السلام' }))
  await assertFails(setDoc(doc(as('t1'), 'chatMessages', 'm3'), { convId: 'P1__T1', participants: ['P1', 'T1'], from: 'P1', text: 'انتحال' }))
  await assertFails(setDoc(doc(as('p2'), 'chatMessages', 'm4'), { convId: 'P1__T1', participants: ['P1', 'T1'], from: 'P2', text: 'x' }))
  await assertFails(updateDoc(doc(as('p1'), 'chatMessages', 'm1'), { text: 'تعديل' }))
  await assertFails(setDoc(doc(as('p1'), 'conversations', 'P1__T1'), { participants: ['P1', 'T2'] }, { merge: true }))
  await assertSucceeds(setDoc(doc(as('admin'), 'conversations', 'P1__staff'), { participants: ['P1', 'staff'], parentId: 'P1', other: 'staff' }))
  await assertFails(setDoc(doc(as('p2'), 'conversations', 'P1__staff2'), { participants: ['P1', 'staff'] }))
})

test('certificate verification is public; exam results hidden from parents until published', async () => {
  await assertSucceeds(getDoc(doc(anon(), 'certVerify', 'ABCDEFGH')))
  await assertFails(setDoc(doc(anon(), 'certVerify', 'X'), { status: 'valid' }))
  await assertFails(setDoc(doc(as('p1'), 'certVerify', 'X'), { status: 'valid' }))
  await assertFails(getDoc(doc(as('p1'), 'examResults', 'E1_S1')))
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'examResults', 'E1_S1'), { published: true }))
  await assertSucceeds(getDoc(doc(as('p1'), 'examResults', 'E1_S1')))
  await assertFails(getDoc(doc(as('p2'), 'examResults', 'E1_S1')))
  await assertFails(updateDoc(doc(as('t1'), 'examResults', 'E1_S1'), { total: 100 }))
})

test('points ledger is append-only; excuses decided by the group teacher only', async () => {
  await assertFails(updateDoc(doc(as('admin'), 'pointsLedger', 'L1'), { delta: 50 }))
  await assertFails(deleteDoc(doc(as('admin'), 'pointsLedger', 'L1')))
  await assertFails(setDoc(doc(as('p1'), 'pointsLedger', 'L2'), { studentId: 'S1', delta: 100 }))
  await assertSucceeds(setDoc(doc(as('t1'), 'pointsLedger', 'L3'), { studentId: 'S1', parentId: 'P1', delta: 2 }))
  await assertFails(updateDoc(doc(as('t2'), 'excuses', 'X1'), { status: 'approved' }))
  await assertFails(updateDoc(doc(as('p1'), 'excuses', 'X1'), { status: 'approved' }))
  await assertSucceeds(updateDoc(doc(as('t1'), 'excuses', 'X1'), { status: 'approved', decidedBy: 't1' }))
  await assertSucceeds(setDoc(doc(as('p1'), 'excuses', 'X2'), { studentId: 'S1', parentId: 'P1', status: 'pending' }))
  await assertFails(setDoc(doc(as('p1'), 'excuses', 'X3'), { studentId: 'S1', parentId: 'P1', status: 'approved' }))
})

test('push tokens: only my own keys', async () => {
  await assertSucceeds(setDoc(doc(as('p1'), 'pushTokens', 'tok1'), { uid: 'p1', keys: ['p1', 'P1'] }))
  await assertFails(setDoc(doc(as('p1'), 'pushTokens', 'tok2'), { uid: 'p1', keys: ['P2'] }))
  await assertFails(setDoc(doc(as('p1'), 'pushTokens', 'tok3'), { uid: 'p2', keys: ['p1'] }))
  await assertSucceeds(setDoc(doc(as('admin'), 'pushTokens', 'tok4'), { uid: 'admin', keys: ['admin', 'staff'] }))
  await assertFails(getDoc(doc(as('p1'), 'pushTokens', 'tok1')))
})

test('finance: accountant/admin only; parents see their own invoices & receipts; money records are append-only', async () => {
  await assertSucceeds(getDoc(doc(as('p1'), 'invoices', '2026-11_S1')))
  await assertFails(getDoc(doc(as('p2'), 'invoices', '2026-11_S1')))
  await assertFails(getDoc(doc(as('t1'), 'invoices', '2026-11_S1')))
  await assertSucceeds(getDoc(doc(as('p1'), 'payments', 'PAY1')))
  await assertFails(updateDoc(doc(as('p1'), 'invoices', '2026-11_S1'), { paid: 200 }))
  await assertSucceeds(updateDoc(doc(as('acc'), 'invoices', '2026-11_S1'), { paid: 200, status: 'paid' }))
  // receipts: only voidable, never edited or deleted
  await assertFails(updateDoc(doc(as('acc'), 'payments', 'PAY1'), { amount: 20 }))
  await assertFails(deleteDoc(doc(as('admin'), 'payments', 'PAY1')))
  await assertSucceeds(updateDoc(doc(as('acc'), 'payments', 'PAY1'), { status: 'voided', voidReason: 'مكرر', voidedBy: 'acc', voidedAt: 1 }))
  // cash book
  await assertFails(updateDoc(doc(as('admin'), 'cashEntries', 'C1'), { amount: 1 }))
  await assertFails(setDoc(doc(as('acc'), 'cashEntries', 'C2'), { direction: 'in', amount: -5 }))
  await assertSucceeds(setDoc(doc(as('acc'), 'cashEntries', 'C3'), { direction: 'out', amount: 50 }))
  await assertFails(getDoc(doc(as('t1'), 'cashEntries', 'C1')))
  // billing profile & salary, nothing else
  await assertSucceeds(updateDoc(doc(as('acc'), 'students', 'S1'), { fees: { planId: 'F1', discountPercent: 0 } }))
  await assertFails(updateDoc(doc(as('acc'), 'students', 'S1'), { parentId: 'P2' }))
  await assertSucceeds(updateDoc(doc(as('acc'), 'teachers', 'T1'), { salary: 3500, salaryUpdatedBy: 'acc' }))
  await assertFails(updateDoc(doc(as('acc'), 'teachers', 'T1'), { name: 'x' }))
})

test('public services: tracking by code only, bookings and inquiries from anyone, front desk manages', async () => {
  await assertSucceeds(getDoc(doc(anon(), 'appStatus', 'ABCD2345')))
  await assertFails(getDocs(collection(anon(), 'appStatus')))
  await assertFails(getDoc(doc(anon(), 'applications', 'A1')))
  await assertSucceeds(setDoc(doc(anon(), 'appStatus', 'ZXCV2345'), { status: 'pending' }))
  await assertFails(setDoc(doc(anon(), 'appStatus', 'ZXCV2346'), { status: 'approved' }))
  await assertFails(updateDoc(doc(anon(), 'appStatus', 'ABCD2345'), { status: 'approved' }))
  await assertSucceeds(updateDoc(doc(as('sec'), 'appStatus', 'ABCD2345'), { status: 'reviewing' }))
  // visits
  await assertSucceeds(setDoc(doc(anon(), 'visits', 'V1'), { kind: 'booking', status: 'requested', name: 'أحمد' }))
  await assertFails(setDoc(doc(anon(), 'visits', 'V2'), { kind: 'walkin', status: 'inside', name: 'x' }))
  await assertFails(getDoc(doc(anon(), 'visits', 'V1')))
  await assertSucceeds(updateDoc(doc(as('sec'), 'visits', 'V1'), { status: 'confirmed' }))
  await assertFails(updateDoc(doc(as('p1'), 'visits', 'V1'), { status: 'confirmed' }))
  // inquiries
  await assertSucceeds(setDoc(doc(anon(), 'inquiries', 'NEW23456'), { status: 'open', replies: [], message: 'استفسار عن المواعيد' }))
  await assertFails(setDoc(doc(anon(), 'inquiries', 'NEW23457'), { status: 'closed', replies: [], message: 'x' }))
  await assertSucceeds(getDoc(doc(anon(), 'inquiries', 'QWER2345')))
  await assertFails(getDocs(collection(anon(), 'inquiries')))
  await assertSucceeds(getDocs(collection(as('sec'), 'inquiries')))
  await assertFails(updateDoc(doc(anon(), 'inquiries', 'QWER2345'), { status: 'closed' }))
  // site & timetable
  await assertSucceeds(getDoc(doc(anon(), 'publicInfo', 'site')))
  await assertFails(setDoc(doc(as('sec'), 'publicInfo', 'site'), { name: 'x' }))
  await assertSucceeds(updateDoc(doc(as('admin'), 'groups', 'G1'), { schedule: { days: ['السبت'] } }))
  await assertFails(updateDoc(doc(as('t1'), 'groups', 'G1'), { schedule: { days: ['السبت'] } }))
  // secretary reads applications/students but cannot approve
  await assertSucceeds(getDoc(doc(as('sec'), 'applications', 'A1')))
  await assertFails(updateDoc(doc(as('sec'), 'applications', 'A1'), { status: 'approved' }))
  await assertSucceeds(getDoc(doc(as('sec'), 'students', 'S1')))
})

test('hardening: counters only move forward, teachers write only their own students, bounded points', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'counters', 'R_2026'), { value: 10 })
    await setDoc(doc(db, 'counters', 'certificates_2026'), { value: 3 })
    await setDoc(doc(db, 'pointsBalance', 'S1'), { studentId: 'S1', balance: 100 })
  })
  // counters
  await assertFails(updateDoc(doc(as('acc'), 'counters', 'R_2026'), { value: 1 }))       // rewind
  await assertSucceeds(updateDoc(doc(as('acc'), 'counters', 'R_2026'), { value: 11 }))
  await assertFails(updateDoc(doc(as('t1'), 'counters', 'R_2026'), { value: 12 }))       // teacher on receipts
  await assertSucceeds(updateDoc(doc(as('t1'), 'counters', 'certificates_2026'), { value: 5 })) // a batch of 2 certificates
  await assertFails(deleteDoc(doc(as('admin'), 'counters', 'R_2026')))
  // teachers: own students / own name only
  await assertSucceeds(setDoc(doc(as('t1'), 'hifzProgress', 'S1'), { studentId: 'S1', ranges: [] }))
  await assertFails(setDoc(doc(as('t2'), 'hifzProgress', 'S1'), { studentId: 'S1', ranges: [] }))
  await assertSucceeds(setDoc(doc(as('t1'), 'hifzRecords', 'H1'), { studentId: 'S1', teacherId: 'T1' }))
  await assertFails(setDoc(doc(as('t2'), 'hifzRecords', 'H2'), { studentId: 'S1', teacherId: 'T1' }))
  await assertFails(setDoc(doc(as('t2'), 'behavior', 'B1'), { studentId: 'S1', teacherId: 'T1', points: 5 }))
  // points: bounded steps
  await assertSucceeds(updateDoc(doc(as('t1'), 'pointsBalance', 'S1'), { balance: 110 }))
  await assertFails(updateDoc(doc(as('t1'), 'pointsBalance', 'S1'), { balance: 99999 }))
  await assertFails(setDoc(doc(as('t1'), 'pointsLedger', 'L9'), { studentId: 'S1', delta: 5000 }))
  // public booking size limits
  await assertFails(setDoc(doc(anon(), 'visits', 'V9'), { kind: 'booking', status: 'requested', name: 'أحمد', note: 'x'.repeat(301) }))
})
