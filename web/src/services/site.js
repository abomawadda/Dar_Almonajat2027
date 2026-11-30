// Public site content (publicInfo/site) — readable without sign-in, edited by the admin.
import { db } from '@/lib/backend'
import { op } from '@/lib/db/ops'

export const DEFAULT_SITE = {
  name: 'دار المناجاة لتحفيظ القرآن الكريم',
  tagline: 'حفظ متقن • تجويد • تربية',
  about: 'دار لتحفيظ القرآن الكريم للبنين والبنات بمنهج يجمع الحفظ الجديد والمراجعة القريبة والبعيدة، مع متابعة يومية لأولياء الأمور عبر التطبيق.',
  programs: [{ name: 'حلقات التحفيظ', time: 'السبت – الخميس • 4 – 7 م' }, { name: 'نور البيان للمبتدئين', time: 'السبت – الأربعاء • 10 – 12 ص' }],
  address: '', phone: '', whatsapp: '', hours: 'يوميًا عدا الجمعة'
}
export const getPublicSite = () => db().get('publicInfo', 'site').then((s) => ({ ...DEFAULT_SITE, ...(s || {}) }))
export function savePublicSite(site, actor) {
  if (!String(site.name || '').trim()) throw new Error('اكتب اسم الدار')
  const programs = (site.programs || []).filter((p) => p.name?.trim()).map((p) => ({ name: p.name.trim(), time: (p.time || '').trim() }))
  return db().set('publicInfo', 'site', { ...site, programs, updatedBy: actor.uid, updatedAt: op.now() })
}
