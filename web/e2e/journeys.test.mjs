// Journeys that cross roles, in the demo build.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { chromium, demoLogin, demoSwitch, serve, toastSays, visit, watch } from './helpers.mjs'

let browser, site
before(async () => { [browser, site] = await Promise.all([chromium.launch(), serve('dist-demo')]) })
after(async () => { await browser?.close(); site?.stop() })

describe('journeys', { concurrency: 2 }, () => {
  test('a recitation reaches the parent the same evening', async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } }), errors = watch(page)
    await demoLogin(page, site.url, 'teacher')
    const row = page.locator('main .row', { hasText: 'محمد طارق الشناوي' })
    await row.getByRole('button', { name: 'حاضر' }).click(); await toastSays(page, 'محمد: حاضر')
    await row.getByRole('link', { name: 'تسميع' }).click()
    await page.getByRole('button', { name: /^زد أخطاء الحفظ/ }).first().click()
    await page.getByLabel('ملاحظة لولي الأمر').fill('أحسن اليوم، يراجع المدود')
    await page.getByRole('button', { name: 'حفظ التسميع' }).click(); await toastSays(page, 'سُجّل تسميع محمد')
    await row.getByRole('link', { name: 'سمّع' }).waitFor()
    await demoSwitch(page, 'parent')
    await page.getByText('أحسن اليوم، يراجع المدود').first().waitFor()
    assert.deepEqual(errors, []); await page.close()
  })

  test('from a public application to an activated parent account', async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = watch(page)
    await page.goto(`${site.url}/apply`)
    await page.getByLabel('اسم الطالب').fill('أنس كريم فؤاد'); await page.getByLabel('تاريخ الميلاد').fill('2016-04-10'); await page.getByLabel('النوع').selectOption('male')
    await page.getByLabel('اسم ولي الأمر').fill('كريم فؤاد'); await page.getByLabel('رقم الهاتف').fill('01099887766')
    await page.getByRole('button', { name: 'إرسال الطلب' }).click()
    const code = await page.locator('[role=status] .tracking-widest').innerText({ timeout: 60_000 })
    await visit(page, '/track'); await page.getByLabel('رمز المتابعة').fill(code); await page.getByLabel('آخر 4 أرقام').fill('7766'); await page.getByRole('button', { name: 'عرض الحالة' }).click()
    await page.getByText('طلب أنس').waitFor()
    await visit(page, '/login'); await demoLogin(page, null, 'admin'); await visit(page, '/admissions')
    await page.getByRole('button', { name: /أنس كريم فؤاد/ }).click()
    await page.getByRole('button', { name: 'قبول', exact: true }).click(); await page.locator('dialog form').getByRole('button', { name: 'قبول' }).click()
    const invite = await page.locator('dialog .tracking-widest').innerText()
    await page.getByRole('button', { name: 'إغلاق' }).click()
    await visit(page, '/settings'); await page.getByRole('button', { name: 'تسجيل الخروج' }).click(); await page.getByRole('link', { name: 'دخول' }).or(page.getByRole('heading', { name: 'تسجيل الدخول' })).first().waitFor()
    await visit(page, `/join?code=${invite}`)
    await page.getByLabel('رمز الدعوة').fill(invite); await page.getByLabel('البريد الإلكتروني أو رقم الهاتف').fill('01099887766'); await page.getByLabel('كلمة المرور').fill('parent-pass-1')
    await page.getByRole('button', { name: 'إنشاء الحساب وتفعيله' }).click()
    await page.getByRole('heading', { name: 'أهلًا، كريم فؤاد' }).waitFor(); await page.getByText('المطلوب للحصة القادمة').first().waitFor()
    assert.deepEqual(errors, []); await page.close()
  })

  test('the public page shows what the settings say, and a certificate can be verified', async () => {
    const page = await browser.newPage(), errors = watch(page)
    await page.goto(`${site.url}/welcome`); await page.getByRole('heading', { name: 'البرامج والمواعيد' }).waitFor({ timeout: 60_000 })
    await visit(page, '/verify/NOTACODE'); await page.getByText('لا توجد شهادة بهذا الرمز').waitFor()
    await visit(page, '/login'); await demoLogin(page, null, 'student'); await visit(page, '/certificates'); await page.locator('main a[href^="/certificates/"]').first().click()
    const link = await page.locator('a[href*="/verify/"]').first().getAttribute('href')
    await visit(page, new URL(link, site.url).pathname); await page.getByText('شهادة صحيحة').waitFor()
    assert.deepEqual(errors, []); await page.close()
  })

  test('money: collect, print the receipt, then void it', async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = watch(page)
    await demoLogin(page, site.url, 'accountant'); await visit(page, '/finance?tab=invoices')
    await page.getByRole('button', { name: 'تحصيل' }).first().click()
    await page.locator('dialog form').getByRole('button', { name: 'تحصيل' }).click()
    const receipt = page.locator('dialog .print'); await receipt.waitFor()
    const no = await receipt.locator('bdi').first().innerText()
    const pdf = await page.pdf({ preferCSSPageSize: true }); assert.ok(pdf.length > 5000)
    await page.getByRole('button', { name: 'إغلاق' }).click()
    const line = page.locator('main .row', { hasText: no })
    await line.getByRole('button', { name: 'إلغاء' }).click(); await page.getByLabel('السبب').fill('خطأ في المبلغ'); await page.getByRole('button', { name: 'إلغاء المستند' }).click()
    await line.getByText('ملغى').waitFor()
    assert.deepEqual(errors, []); await page.close()
  })
})
