import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useData } from '@/context/DataProvider'
import { Page } from '@/components/layout/AppShell'
import { Async, Avatar, Badge, Button, Card, Chips, ListItem, SearchInput, Sheet } from '@/components/ui'
import { useAuth } from '@/context/AuthProvider'
import { useAction } from '@/hooks/useAction'
import { commitImport, downloadTemplate, exportStudents, previewImport } from '@/services/studentsIO'

export default function StudentsPage() {
  const { students, groups } = useData()
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const [group, setGroup] = useState('all')
  const rows = (students || []).filter((s) =>
    (group === 'all' || s.academicInfo?.groupId === group) &&
    (!q || `${s.personalInfo.fullName} ${s.academicInfo?.groupName} ${s.academicInfo?.teacherName}`.includes(q.trim())))
  const { actor } = useAuth()
  const [importOpen, setImportOpen] = useState(false)
  const canManage = actor.role === 'admin' || actor.role === 'secretary'
  const usedGroups = (groups || []).filter((g) => (students || []).some((s) => s.academicInfo?.groupId === g.id))

  return (
    <Page title={`الطلبة${students ? ` (${students.length})` : ''}`} actions={canManage && students && (
      <div className="flex gap-1.5">
        <Button size="sm" variant="secondary" onClick={() => exportStudents(rows)}>تصدير</Button>
        {actor.role === 'admin' && <Button size="sm" onClick={() => setImportOpen(true)}>استيراد</Button>}
      </div>
    )}>
      {actor.role === 'admin' && <ImportSheet open={importOpen} onClose={() => setImportOpen(false)} groups={groups || []} students={students || []} actor={actor} />}
      {usedGroups.length > 1 && <Chips value={group} onChange={setGroup} options={[['all', 'كل الحلقات'], ...usedGroups.map((g) => [g.id, g.name])]} />}
      <SearchInput value={q} onChange={setQ} placeholder="بحث بالاسم أو الحلقة أو المحفظ…" />
      <Async data={students && rows} empty={q ? 'لا توجد نتائج' : 'لا يوجد طلبة بعد — يُضاف الطالب تلقائيًا عند قبول طلبه'} emptyIcon="users-group-rounded-bold">
        <Card className="mx-4 px-4">
          {rows.map((s) => (
            <ListItem key={s.id} onClick={() => nav(`/students/${s.id}`)} leading={<Avatar name={s.personalInfo.fullName} />}
              title={s.personalInfo.fullName} subtitle={`${s.academicInfo?.groupName || ''} • ${s.academicInfo?.teacherName || ''}`}
              trailing={<div className="text-center"><div className="text-sm font-extrabold text-gold-600">{s.academicInfo?.currentJuz || 0} جزء</div><div className="text-[10px] text-ink-muted">محفوظ</div></div>} />
          ))}
        </Card>
      </Async>
    </Page>
  )
}

function ImportSheet({ open, onClose, groups, students, actor }) {
  const [preview, setPreview] = useState(null)
  const [err, setErr] = useState('')
  const [run, busy] = useAction(() => commitImport(preview, actor), { success: (r) => `أُضيف ${r.students} طالب و${r.newParents} ولي أمر جديد` })
  const onFile = async (e) => {
    setErr(''); setPreview(null)
    const file = e.target.files?.[0]
    if (!file) return
    try { setPreview(previewImport(await file.text(), groups, students)) } catch (x) { setErr(x.message) }
  }
  const ok = preview?.filter((p) => p.ok).length || 0
  return (
    <Sheet open={open} title="استيراد الطلبة من Excel" onClose={onClose}>
      <p className="text-xs text-ink-soft leading-6 mb-2">احفظ ملف Excel بصيغة CSV (UTF-8). الأعمدة: اسم الطالب، تاريخ الميلاد، الجنس، الحلقة (باسمها كما في النظام)، اسم ولي الأمر، هاتف ولي الأمر، الأجزاء المحفوظة. يُربط ولي الأمر تلقائيًا إن كان رقمه مسجّلًا.</p>
      <Button size="sm" variant="secondary" block onClick={downloadTemplate}>تنزيل النموذج</Button>
      <input type="file" accept=".csv,text/csv" onChange={onFile} className="block w-full text-xs mt-3" />
      {err && <div className="text-bad text-sm font-bold mt-2">{err}</div>}
      {preview && (
        <>
          <div className="text-sm font-bold mt-3">صالح: <span className="text-ok">{ok}</span> • به أخطاء: <span className="text-bad">{preview.length - ok}</span></div>
          <div className="max-h-64 overflow-y-auto mt-2 space-y-1">
            {preview.map((p) => (
              <div key={p.data.line} className="text-xs flex justify-between gap-2 border-b py-1">
                <span>{p.data.line}. {p.data.fullName || '—'} <span className="text-ink-muted">{p.data.groupName}</span></span>
                {p.ok ? <Badge tone="ok">جاهز</Badge> : <span className="text-bad">{p.errors.join('، ')}</span>}
              </div>
            ))}
          </div>
          <Button block className="mt-3" busy={busy} disabled={!ok} onClick={async () => { if (await run()) { setPreview(null); onClose() } }}>استيراد {ok} طالب</Button>
        </>
      )}
    </Sheet>
  )
}
