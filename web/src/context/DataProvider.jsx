// Live data shared across screens, subscribed once per session and scoped to the actor.
import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { useAuth } from './AuthProvider'
import { isStaffRole } from '@/config/roles'
import { subscribeStudents, subscribeGroups, subscribeTeachers } from '@/services/people'
import { subscribeNotifications, subscribeAnnouncements, subscribeCirculars } from '@/services/comms'
import { subscribeApplications } from '@/services/admissions'
import { subscribeExams } from '@/services/academic'
import { myKey, subscribeConversations } from '@/services/messages'
import { subscribeInquiries } from '@/services/visitors'

const DataCtx = createContext(null)
const EMPTY = { inquiries: [], conversations: [], students: null, groups: null, teachers: null, notifications: [], announcements: null, circulars: null, applications: null, exams: null }

export function DataProvider({ children }) {
  const { actor } = useAuth()
  const [data, setData] = useState(EMPTY)

  useEffect(() => {
    setData(EMPTY)
    if (!actor) return
    const put = (k) => (v) => setData((d) => ({ ...d, [k]: v }))
    const subs = [
      subscribeStudents(actor, put('students')),
      subscribeGroups(put('groups')),
      subscribeNotifications(actor, put('notifications')),
      subscribeAnnouncements(actor, put('announcements')),
      subscribeCirculars(actor, put('circulars')),
      subscribeExams(actor, put('exams')),
      subscribeConversations(actor, put('conversations'))
    ]
    if (isStaffRole(actor.role) || actor.role === 'teacher' || actor.role === 'accountant') subs.push(subscribeTeachers(put('teachers')))
    if (isStaffRole(actor.role) || actor.role === 'secretary') subs.push(subscribeApplications(put('applications')), subscribeInquiries(put('inquiries')))
    return () => subs.forEach((u) => u && u())
  }, [actor])

  // Students/parents only see exams for their own groups.
  const value = useMemo(() => {
    let exams = data.exams
    if (exams && data.students && actor && (actor.role === 'student' || actor.role === 'parent')) {
      const gids = data.students.map((s) => s.academicInfo?.groupId)
      const sids = data.students.map((s) => s.id)
      exams = exams.filter((e) => gids.includes(e.groupId) && (!e.studentIds || e.studentIds.some((id) => sids.includes(id))))
    }
    const unread = (data.notifications || []).filter((n) => !n.isRead).length
    const pendingAck = (data.circulars || []).filter((c) => c.requiresAck && !(c.acks || []).includes(actor?.uid)).length
    const pendingApps = (data.applications || []).filter((a) => a.status === 'pending').length
    const unreadMsgs = (data.conversations || []).reduce((n, c) => n + (c.unread?.[actor ? myKey(actor) : ''] || 0), 0)
    return { ...data, exams, badges: { inquiries: (data.inquiries || []).filter((q) => q.status === 'open').length, messages: unreadMsgs, notifications: unread, circulars: isStaffRole(actor?.role) ? 0 : pendingAck, applications: pendingApps } }
  }, [data, actor])

  return <DataCtx.Provider value={value}>{children}</DataCtx.Provider>
}

export const useData = () => useContext(DataCtx)
