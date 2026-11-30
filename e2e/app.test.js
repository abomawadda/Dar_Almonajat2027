// End-to-end tests: drive the real app (production build, demo data mode) in Chromium.
// One scenario per role covering its critical daily flow. Each test gets a fresh browser context,
// so the demo data is re-seeded. Run: npm --prefix web run build:demo && npm --prefix e2e test
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'

const PORT = 4317
const BASE = `http://127.0.0.1:${PORT}`
let server, browser

before(async () => {
  server = spawn('npx', ['vite', 'preview', '--mode', 'demo', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: new URL('../web', import.meta.url).pathname, stdio: 'ignore' })
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(BASE)).ok) break } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 500))
  }
  browser = await chromium.launch()
})
after(async () => { await browser?.close(); server?.kill() })

async function page() {
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 }, locale: 'ar-EG' })
  const p = await ctx.newPage()
  p.errors = []
  p.on('pageerror', (e) => p.errors.push(e.message))
  p.on('dialog', (d) => d.accept())
  return p
}
async function login(p, role) {
  await p.goto(`${BASE}/login`)
  await p.getByText(role, { exact: true }).click()
  await p.getByText('تسجيل الدخول').click()
  await p.waitForURL(/dashboard/)
}
const toast = (p, re) => p.getByText(re).first().waitFor({ timeout: 5000 })
const noErrors = (p) => assert.deepEqual(p.errors, [], `page errors: ${p.errors.join(' | ')}`)

test('visitor: landing → apply → track the application → verify a certificate', async () => {
  const p = await page()
  await p.goto(BASE)
  await p.waitForURL(/welcome/)
  await p.getByText('طلب التحاق').first().click()
  await p.getByPlaceholder('الاسم الكامل').fill('سليم أحمد فؤاد حسن')
  await p.locator('input[type=date]').fill('2016-05-01')
  await p.getByText('التالي').click()
  await p.locator('label:has-text("اسم ولي الأمر") + * input, input').nth(0).waitFor()
  await p.getByText('اسم ولي الأمر').locator('..').locator('input').fill('أحمد فؤاد')
  await p.getByPlaceholder('010XXXXXXXX').fill('01012345678')
  await p.getByText('التالي').click()
  await p.getByText('التالي').click()
  await p.getByText('إرسال الطلب').click()
  const code = (await p.locator('.font-mono').first().textContent()).trim()
  assert.match(code, /^[A-Z2-9]{8}$/)
  await p.goto(`${BASE}/track?code=${code}`)
  await p.locator('input').nth(1).fill('5678')
  await p.getByText('عرض الحالة').click()
  await p.getByText('جديد').first().waitFor()
  await p.goto(`${BASE}/verify/DEMO2026`)
  await p.getByText('شهادة صحيحة').waitFor()
  noErrors(p)
})

test('teacher: attendance by tap, recitation with next-session assignment', async () => {
  const p = await page()
  await login(p, 'محفظ')
  await p.goto(`${BASE}/attendance`)
  await p.getByRole('button', { name: 'غائب' }).first().click()
  await p.getByText(/حفظ سجل الحضور/).click()
  await toast(p, /تم حفظ حضور/)
  await p.goto(`${BASE}/hifz/record`)
  await p.getByText('واجب الجلسة القادمة').waitFor()
  const switches = p.getByRole('switch')
  await switches.nth(5).click() // tomorrow: الماضي البعيد on
  await p.getByText('حفظ التسميع والواجب').click()
  await toast(p, /حُفظ التسميع/)
  noErrors(p)
})

test('parent: daily summary, excuse request, payments, message the teacher', async () => {
  const p = await page()
  await login(p, 'ولي أمر')
  await p.getByText('ملخص اليوم').waitFor()
  await p.goto(`${BASE}/attendance`)
  await p.getByText('تقديم عذر').click()
  await p.getByText('إرسال العذر').click()
  await toast(p, /تم إرسال العذر/)
  await p.goto(`${BASE}/payments`)
  await p.getByText('المستحق الآن').waitFor()
  await p.goto(`${BASE}/messages`)
  await p.getByText('رسالة جديدة').click()
  await p.getByText('إدارة الدار').click()
  await p.getByPlaceholder('اكتب رسالتك…').fill('السلام عليكم')
  await p.getByRole('button', { name: 'إرسال' }).click()
  await p.getByText('السلام عليكم').last().waitFor()
  // role guard: parents cannot open the treasury
  await p.goto(`${BASE}/finance`)
  await p.getByText('ليست لديك صلاحية').waitFor()
  noErrors(p)
})

test('accountant: issue the month invoices, collect a payment, get a receipt number', async () => {
  const p = await page()
  await login(p, 'محاسب')
  await p.goto(`${BASE}/finance`)
  await p.getByRole('button', { name: 'الرسوم والتحصيل' }).click()
  await p.getByText('إصدار فواتير الشهر').click()
  await toast(p, /أُنشئت \d+ فاتورة/)
  await p.locator('text=محمد طارق الشناوي').first().click()
  await p.getByText('تسجيل الدفع وإصدار إيصال').click()
  await p.getByText(/R-\d{4}-00001/).first().waitFor()
  noErrors(p)
})

test('admin: official exam → grade → publish → certificate issued; reports open', async () => {
  const p = await page()
  await login(p, 'مدير النظام')
  await p.goto(`${BASE}/exams/new`)
  await p.getByRole('button', { name: 'امتحان رسمي' }).click()
  await p.getByPlaceholder('مثال: امتحان إتمام جزء عمّ').fill('امتحان إتمام جزء عمّ')
  await p.getByText('الشيخ سعد المنشاوي').click()
  await p.locator('select').last().selectOption({ label: 'حفظ جزء كامل' })
  await p.getByText('حفظ الاختبار').click()
  await p.getByText('امتحان إتمام جزء عمّ').first().click()
  await p.getByText('رصد الدرجات').waitFor()
  const pending = await p.getByText('لم يُرصد').count()
  assert.ok(pending > 0, 'grading cards rendered')
  for (let i = 0; i < pending; i++) {
    if (i === 0) { for (let k = 0; k < 4; k++) await p.locator('select').nth(k).selectOption({ index: 1 }) } else await p.getByRole('switch').first().click()
    await p.getByText('حفظ الدرجة').first().click()
    await p.waitForFunction((n) => document.body.innerText.split('لم يُرصد').length - 1 <= n, pending - i - 1)
  }
  await p.getByText('نشر النتائج').click()
  await toast(p, /نُشرت النتائج/)
  await p.goto(`${BASE}/certificates`)
  await p.locator('button:has-text("حفظ جزء كامل")').first().waitFor()
  await p.goto(`${BASE}/reports`)
  await p.getByRole('button', { name: 'التنبيه المبكر' }).click()
  await p.getByText(/التنبيه المبكر —/).last().waitFor()
  noErrors(p)
})

test('secretary: register a walk-in visitor and check them out', async () => {
  const p = await page()
  await login(p, 'سكرتارية')
  await p.goto(`${BASE}/visitors`)
  await p.getByText('تسجيل زائر').click()
  await p.getByText('الاسم').locator('..').locator('input').first().fill('زائر كريم')
  await p.getByText('تسجيل الدخول', { exact: true }).last().click()
  await toast(p, /سُجّل دخول الزائر/)
  await p.getByRole('button', { name: 'خرج' }).first().click()
  await p.getByText('انتهت').first().waitFor()
  noErrors(p)
})
