// Regenerates docs/USER_GUIDE.md from src/config/guide.js (the same content as the in-app Help page).
import { writeFileSync } from 'node:fs'
import { GUIDE } from '../src/config/guide.js'

const roles = ['teacher', 'parent', 'student', 'admin', 'accountant', 'secretary']
let md = '# دليل الاستخدام — دار المناجاة\n\n> يُولَّد من `web/src/config/guide.js` (نفس محتوى صفحة «دليل الاستخدام» داخل التطبيق).\n\n'
for (const r of roles) {
  md += `## ${GUIDE[r].title}\n\n`
  for (const [title, steps] of GUIDE[r].sections) md += `### ${title}\n\n${steps.map((s) => `- ${s}`).join('\n')}\n\n`
}
writeFileSync(new URL('../../docs/USER_GUIDE.md', import.meta.url), md)
console.log('docs/USER_GUIDE.md updated')
