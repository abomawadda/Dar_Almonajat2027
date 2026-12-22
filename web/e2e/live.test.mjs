// The production build against a real Supabase stack (or anything that speaks its API):
//   LIVE_URL=<api url> LIVE_INVITE=<first_admin_invite> node --test e2e/live.test.mjs
// It creates its own people and records, so point it only at a disposable project.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium, serve, toastSays, visit, watch } from './helpers.mjs'

let browser, site
before(async () => { [browser, site] = await Promise.all([chromium.launch(), serve('dist')]) })
after(async () => { await browser?.close(); site?.stop() })

const person = async (viewport = { width: 1280, height: 900 }) => { const ctx = await browser.newContext({ viewport }), page = await ctx.newPage(); return { ctx, page, errors: watch(page) } }
const join = async (page, code, login) => {
  await page.goto(`${site.url}/join?code=${code}`)
  await page.getByLabel('البريد الإلكتروني أو رقم الهاتف').fill(login); await page.getByLabel('كلمة المرور').fill('a-long-password-1')
  await page.getByRole('button', { name: 'إنشاء الحساب وتفعيله' }).click()
  await page.getByRole('heading', { level: 1, name: /أهلًا/ }).waitFor()
}
const submit = (page, name) => page.locator('dialog form').getByRole('button', { name, exact: true }).click()

test('a school from its first admin to a parent reading the day', { timeout: 120_000 }, async () => {
  const run = Date.now().toString(36), admin = await person(), a = admin.page
  await join(a, process.env.LIVE_INVITE, `admin-${run}@dar.test.com`)

  await visit(a, '/settings?tab=staff'); await a.getByRole('button', { name: 'إضافة محفّظ' }).click()
  await a.getByLabel('الاسم').fill('الشيخ حسن علي'); await submit(a, 'إضافة محفّظ'); await toastSays(a, 'أُضيف المحفّظ')
  await a.getByRole('button', { name: 'دعوة كمحفّظ' }).click(); const teacherCode = await a.locator('dialog .tracking-widest').innerText(); await a.getByRole('button', { name: 'إغلاق' }).click()
  await visit(a, '/schedule'); await a.getByRole('button', { name: 'حلقة جديدة' }).click()
  await a.getByLabel('اسم الحلقة').fill('حلقة الفجر'); await a.getByLabel('المحفّظ').selectOption({ label: 'الشيخ حسن علي' }); await submit(a, 'حلقة جديدة'); await toastSays(a, 'أُضيفت الحلقة')
  await visit(a, '/students'); await a.getByRole('button', { name: 'إضافة طالب' }).click()
  await a.getByLabel('الاسم الكامل').fill('عبد الله سمير حسن'); await a.locator('dialog').getByLabel('الحلقة').selectOption({ index: 1 }); await a.getByLabel('الأجزاء المحفوظة').fill('2')
  await a.getByLabel('اسم ولي الأمر').fill('سمير حسن'); await a.getByLabel('هاتف ولي الأمر').fill('01055554444'); await submit(a, 'إضافة طالب'); await toastSays(a, 'أُضيف الطالب')
  await a.getByRole('link', { name: /عبد الله سمير/ }).click(); await a.getByRole('button', { name: 'دعوة ولي الأمر' }).click(); const parentCode = await a.locator('dialog .tracking-widest').innerText()

  // the teacher loses the connection in the middle of class
  const teacher = await person({ width: 390, height: 844 }), t = teacher.page
  await join(t, teacherCode, `010${String(Date.now()).slice(-8)}`)
  const row = t.locator('main .row', { hasText: 'عبد الله سمير' }); await row.waitFor(); await t.waitForTimeout(4000)   // the other screens arrive in the background
  await teacher.ctx.setOffline(true)
  await row.getByRole('button', { name: 'حاضر' }).click(); await toastSays(t, 'حُفظ على الجهاز')
  assert.equal(await row.getByRole('button', { name: 'حاضر' }).getAttribute('aria-pressed'), 'true')
  await row.getByRole('link', { name: 'تسميع' }).click(); await t.getByLabel('ملاحظة لولي الأمر').fill('سُجّلت بلا اتصال'); await t.getByRole('button', { name: 'حفظ التسميع' }).click()
  await t.getByText('2 عملية محفوظة على الجهاز').waitFor()
  await t.reload(); await row.getByRole('link', { name: 'سمّع' }).waitFor()                                                 // survives closing the app, still offline
  await teacher.ctx.setOffline(false); await toastSays(t, 'أُرسلت 2 عملية'); await t.getByText('محفوظة على الجهاز').waitFor({ state: 'detached' })

  const parent = await person({ width: 390, height: 844 }), p = parent.page
  await join(p, parentCode, `parent-${run}@dar.test.com`)
  await p.getByText('سُجّلت بلا اتصال').first().waitFor()
  await visit(p, '/finance'); await p.getByText('ليست ضمن صلاحياتك').waitFor()
  await visit(p, '/attendance'); await p.getByRole('button', { name: /عذر/ }).first().click()
  if (process.env.LIVE_STORAGE) await p.locator('dialog input[type=file]').setInputFiles('public/icon-192.png')
  const reason = p.locator('dialog select[name=reason]'); await reason.selectOption({ index: 1 }); await p.locator('dialog form button').first().click(); await p.locator('dialog').waitFor({ state: 'detached' })
  if (process.env.LIVE_STORAGE) { await visit(a, '/attendance?tab=excuses'); await a.reload(); const [file] = await Promise.all([a.waitForEvent('popup'), a.getByRole('button', { name: 'المرفق' }).click()]); 
    await file.waitForURL(/\/attachments\//)                       // the tab opens blank, then receives the signed link
    const got = await fetch(file.url()); assert.equal(got.status, 200); assert.match(got.headers.get('content-type'), /image\/png/) }

  // sign out and back in with the same details
  await visit(p, '/settings'); await p.getByRole('button', { name: 'تسجيل الخروج' }).click(); await p.waitForURL(/welcome|login/); await p.goto(`${site.url}/login`)
  await p.getByLabel('البريد الإلكتروني أو رقم الهاتف').fill(`parent-${run}@dar.test.com`); await p.getByLabel('كلمة المرور').fill('a-long-password-1'); await p.getByRole('button', { name: 'دخول', exact: true }).click()
  await p.getByRole('heading', { level: 1, name: /أهلًا/ }).waitFor()
  assert.deepEqual([...admin.errors, ...teacher.errors, ...parent.errors], [])
})
