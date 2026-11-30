// دليل الاستخدام: the guide for the signed-in role (others available from the chips).
import { useState } from 'react'
import { useAuth } from '@/context/AuthProvider'
import { Page } from '@/components/layout/AppShell'
import { Card, Chips, Section } from '@/components/ui'
import { GUIDE } from '@/config/guide'
import { isStaffRole } from '@/config/roles'

export default function HelpPage() {
  const { actor } = useAuth()
  const mine = GUIDE[actor.role] ? actor.role : 'student'
  const [role, setRole] = useState(mine)
  const others = isStaffRole(actor.role) ? ['admin', 'teacher', 'accountant', 'secretary', 'parent', 'student'] : [mine]
  const g = GUIDE[role]
  return (
    <Page title="دليل الاستخدام">
      {others.length > 1 && <Chips value={role} onChange={setRole} options={others.map((r) => [r, GUIDE[r].title])} />}
      {g.sections.map(([title, steps]) => (
        <Section key={title} title={title}>
          <Card className="p-4">
            <ol className="space-y-2.5 list-decimal pr-4 text-[13.5px] leading-7 text-ink-soft">{steps.map((s) => <li key={s}>{s}</li>)}</ol>
          </Card>
        </Section>
      ))}
    </Page>
  )
}
