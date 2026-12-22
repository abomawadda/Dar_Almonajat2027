import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { createRequire } from 'node:module'

export const { chromium } = createRequire(import.meta.url)('playwright')   // local install or NODE_PATH
export const ROLES = { admin: 'مدير الدار', supervisor: 'مشرف تعليمي', accountant: 'محاسب', secretary: 'سكرتارية', teacher: 'محفّظ', examiner: 'لجنة اختبار', parent: 'ولي أمر', student: 'طالب' }

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json' }
/** Static server with the same fallback and headers as vercel.json. */
export async function serve(dir) {
  const { headers } = JSON.parse(await readFile('vercel.json', 'utf8')), all = headers.filter((h) => h.source === '/(.*)').flatMap((h) => h.headers).filter((h) => h.key !== 'Strict-Transport-Security')
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)), file = path === '/' || !extname(path) ? '/index.html' : path
    for (const h of all) res.setHeader(h.key, process.env.LIVE_URL ? h.value.replace("connect-src 'self'", `connect-src 'self' ${process.env.LIVE_URL}`) : h.value)
    try { const body = await readFile(join(dir, file)); res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream'); res.end(body) } catch { res.statusCode = 404; res.end() }
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { url: `http://localhost:${server.address().port}`, stop: () => { server.closeAllConnections(); server.close() } }
}
/** Collects page errors so a test can fail on any of them. */
export function watch(page) {
  const errors = []
  page.setDefaultTimeout(30_000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push(m.text()) })
  return errors
}
/** Move inside the running app: a reload would reset the demo database. */
export const visit = (page, path) => page.evaluate((x) => { history.pushState({}, '', x); dispatchEvent(new PopStateEvent('popstate', { state: {} })) }, path)
export async function demoLogin(page, url, role) {
  if (url) await page.goto(`${url}/login`)
  // the first sign-in waits for a whole database to start inside the page, which is CPU-bound
  await page.getByRole('button', { name: ROLES[role] }).first().click()
  await page.getByRole('heading', { level: 1, name: /أهلًا/ }).waitFor({ timeout: 60_000 })
}
export async function demoSwitch(page, role) {
  await visit(page, '/settings'); await page.getByRole('button', { name: 'تسجيل الخروج' }).click()
  await page.getByRole('heading', { name: 'تسجيل الدخول' }).or(page.getByRole('link', { name: 'دخول' })).first().waitFor()
  await visit(page, '/login'); await demoLogin(page, null, role)
}
export const toastSays = (page, text) => page.locator('.toast', { hasText: text }).first().waitFor()
