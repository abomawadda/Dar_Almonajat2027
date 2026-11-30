// Students import / export (Excel via CSV). Import validates every row first (preview), then creates
// students and links or creates parents by phone in one batch.
import { db } from '@/lib/backend'
import { op } from '@/lib/db/ops'
import { COL } from '@/config/constants'
import { downloadCsv } from './reports'

export const IMPORT_COLUMNS = ['اسم الطالب', 'تاريخ الميلاد', 'الجنس', 'الحلقة', 'اسم ولي الأمر', 'هاتف ولي الأمر', 'الأجزاء المحفوظة']

/** Minimal CSV parser (quotes, commas, CRLF, BOM). */
export function parseCsv(text) {
  const rows = []
  let row = [], cell = '', q = false
  const s = String(text || '').replace(/^﻿/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') q = false
      else cell += c
    } else if (c === '"') q = true
    else if (c === ',' || c === ';' || c === '\t') { row.push(cell.trim()); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++
      row.push(cell.trim()); cell = ''
      if (row.some((x) => x)) rows.push(row)
      row = []
    } else cell += c
  }
  row.push(cell.trim())
  if (row.some((x) => x)) rows.push(row)
  return rows
}

const normPhone = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.startsWith('20') && d.length === 12 ? '0' + d.slice(2) : d }
const normDate = (v) => {
  const t = String(v || '').trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t
  const m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/) // dd/mm/yyyy
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : ''
}

/** Validate rows against groups and existing students; returns [{ ok, errors, data }]. */
export function previewImport(text, groups, existingStudents = []) {
  const [header, ...rows] = parseCsv(text)
  if (!header) throw new Error('الملف فارغ')
  const idx = Object.fromEntries(IMPORT_COLUMNS.map((c) => [c, header.indexOf(c)]))
  const missing = ['اسم الطالب', 'الحلقة', 'هاتف ولي الأمر'].filter((c) => idx[c] < 0)
  if (missing.length) throw new Error(`أعمدة مطلوبة غير موجودة: ${missing.join('، ')}`)
  const seen = new Set(existingStudents.map((s) => s.personalInfo?.fullName?.trim()))
  const byName = Object.fromEntries(groups.map((g) => [g.name.trim(), g]))
  return rows.map((r, i) => {
    const get = (c) => (idx[c] >= 0 ? (r[idx[c]] || '').trim() : '')
    const data = {
      line: i + 2, fullName: get('اسم الطالب'), birthDate: normDate(get('تاريخ الميلاد')), gender: get('الجنس') || 'ذكر',
      group: byName[get('الحلقة')], groupName: get('الحلقة'), guardianName: get('اسم ولي الأمر'), phone: normPhone(get('هاتف ولي الأمر')),
      juz: Math.max(0, Math.min(30, Number(get('الأجزاء المحفوظة')) || 0))
    }
    const errors = []
    if (data.fullName.split(/\s+/).length < 3) errors.push('الاسم ثلاثي على الأقل')
    if (!data.group) errors.push(`حلقة غير موجودة: ${data.groupName || '—'}`)
    if (!/^01[0125]\d{8}$/.test(data.phone)) errors.push('هاتف غير صحيح')
    if (get('تاريخ الميلاد') && !data.birthDate) errors.push('تاريخ الميلاد (يوم/شهر/سنة)')
    if (seen.has(data.fullName)) errors.push('الطالب مسجّل مسبقًا')
    seen.add(data.fullName)
    return { ok: !errors.length, errors, data }
  })
}

export async function commitImport(preview, actor) {
  const good = preview.filter((p) => p.ok).map((p) => p.data)
  if (!good.length) throw new Error('لا توجد صفوف صالحة')
  if (good.length > 400) throw new Error('الحد الأقصى 400 طالب في المرة الواحدة')
  const parents = await db().list(COL.PARENTS, {})
  const parentByPhone = Object.fromEntries(parents.map((p) => [normPhone(p.phone), p.id]))
  const b = db().batch()
  const newParents = {}
  for (const d of good) {
    let pid = parentByPhone[d.phone] || newParents[d.phone]
    const sid = db().newId(COL.STUDENTS)
    if (!pid) {
      pid = db().newId(COL.PARENTS)
      newParents[d.phone] = pid
      b.set(COL.PARENTS, pid, { name: d.guardianName || 'ولي الأمر', phone: d.phone, relation: '', childrenIds: [sid], hasAccount: false, createdAt: op.now(), importedBy: actor.uid })
    } else {
      b.set(COL.PARENTS, pid, { childrenIds: op.union(sid) }, { merge: true })
    }
    b.set(COL.STUDENTS, sid, {
      status: 'active', parentId: pid, enrollType: 'quran', joinedAt: op.now(), createdAt: op.now(), importedBy: actor.uid,
      personalInfo: { fullName: d.fullName, birthDate: d.birthDate, gender: d.gender },
      guardianInfo: { name: d.guardianName, phone: d.phone },
      academicInfo: { groupId: d.group.id, groupName: d.group.name, teacherId: d.group.teacherId, teacherName: d.group.teacherName, level: d.group.level || '', currentJuz: d.juz, totalMemorized: 0 }
    })
    b.update(COL.GROUPS, d.group.id, { studentCount: op.inc(1) })
    b.set(COL.HIFZ_PROGRESS, sid, { studentId: sid, parentId: pid, totalMemorized: 0, lastUpdated: op.now() })
  }
  await b.commit()
  return { students: good.length, newParents: Object.keys(newParents).length }
}

export function exportStudents(students) {
  downloadCsv('الطلبة', students, [
    [(s) => s.personalInfo?.fullName, 'اسم الطالب'], [(s) => s.personalInfo?.birthDate, 'تاريخ الميلاد'], [(s) => s.personalInfo?.gender, 'الجنس'],
    [(s) => s.academicInfo?.groupName, 'الحلقة'], [(s) => s.academicInfo?.teacherName, 'المحفظ'], [(s) => s.guardianInfo?.name, 'اسم ولي الأمر'],
    [(s) => s.guardianInfo?.phone, 'هاتف ولي الأمر'], [(s) => s.academicInfo?.currentJuz, 'الأجزاء المحفوظة'], [(s) => s.academicInfo?.totalMemorized, 'الآيات المحفوظة'], ['status', 'الحالة']
  ])
}
export function downloadTemplate() {
  downloadCsv('نموذج-استيراد-الطلبة', [], IMPORT_COLUMNS.map((c) => [() => '', c]))
}
