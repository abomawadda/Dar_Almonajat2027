// The demo build in a real browser: every screen for every role, on desktop and phone.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { chromium, demoLogin, ROLES, serve, visit, watch } from './helpers.mjs'

let browser, site
before(async () => { [browser, site] = await Promise.all([chromium.launch(), serve('dist-demo')]) })
after(async () => { await browser?.close(); site?.stop() })

/** Ready means: titled, nothing loading, and unchanged for 150 ms (screens load in two steps). */
const settled = (page) => page.evaluate(async () => {
  const look = () => (document.querySelector('main h1') && !/جارٍ التحميل/.test(document.body.innerText) ? document.querySelector('main').innerText : null)
  for (let i = 0, last = null, same = 0; i < 200; i++) { await new Promise((r) => setTimeout(r, 50)); const now = look(); same = now !== null && now === last ? same + 1 : 0; last = now; if (same >= 3) return }
  throw new Error(`never settled: ${location.pathname}`)
})
async function check(page, at) {
  await settled(page)
  const r = await page.evaluate(() => { const main = document.querySelector('main'); return { title: main.querySelector('h1').innerText, text: main.innerText, over: document.documentElement.scrollWidth - innerWidth, unnamed: [...document.querySelectorAll('button, a, input, select, textarea')].filter((e) => e.offsetParent && !(e.textContent?.trim() || e.ariaLabel || e.labels?.length || e.placeholder || e.querySelector('[aria-label]'))).length } })
  assert.ok(r.over <= 0, `${at}: wider than the screen by ${r.over}px`)
  assert.doesNotMatch(r.text, /NaN|undefined|\bnull\b|\[object/, at)
  assert.doesNotMatch(r.title, /تعذّر|صلاحيات/, at)
  assert.equal(r.unnamed, 0, `${at}: controls without a name`)
}

describe('every screen, every role', { concurrency: 4 }, () => {
  for (const role of Object.keys(ROLES)) for (const [size, viewport] of [['desktop', { width: 1280, height: 860 }], ['phone', { width: 375, height: 800 }]])
    test(`${role} on ${size}`, async () => {
      const page = await browser.newPage({ viewport }), errors = watch(page)
      await demoLogin(page, site.url, role); await check(page, '/')
      if (size === 'phone') await page.getByRole('button', { name: 'المزيد' }).click()
      const links = await page.locator(size === 'phone' ? 'dialog nav a, dialog a[href^="/"]' : 'aside nav a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))
      if (size === 'phone') await page.getByRole('button', { name: 'إغلاق' }).click()
      assert.ok(links.length > 4)
      const queue = links.filter((l) => l !== '/'), kinds = new Set()
      while (queue.length) {
        const path = queue.shift()
        await visit(page, path); await check(page, path)
        for (const href of await page.locator('main .tabs a').evaluateAll((as) => as.slice(1).map((a) => a.getAttribute('href')))) { await visit(page, `${path}${href.slice(href.indexOf('?'))}`); await check(page, path + href) }
        await visit(page, path); await settled(page)
        for (const href of await page.locator('main a[href^="/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')))) { const kind = href.replace(/[0-9a-f-]{36}.*/, ':id').replace(/\?.*/, ''); if (kind.includes(':id') && !kinds.has(kind)) { kinds.add(kind); queue.push(href) } }
      }
      assert.deepEqual(errors, [])
      await page.close()
    })
})
