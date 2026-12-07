import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { captureBrowserRuntimeErrors } from './browser-runtime-errors.mjs'
import { BROWSER_USERS } from './identity-browser-users.mjs'
import { installLoopbackRequestGuard, resolveE2EBaseUrl } from './loopback-url.mjs'

const BASE = resolveE2EBaseUrl()
const browser = await chromium.launch()
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  serviceWorkers: 'block',
  reducedMotion: 'reduce',
  extraHTTPHeaders: { 'x-real-ip': '198.51.100.71' },
})
const guard = await installLoopbackRequestGuard(context)
const page = await context.newPage()
const runtimeErrors = captureBrowserRuntimeErrors(page)

async function markDocument() {
  await page.evaluate(() => {
    window.__navigationDocument = true
    window.__navigationHeader = document.querySelector('header')
  })
}

async function assertSameDocument(label) {
  const state = await page.evaluate(() => ({
    document: window.__navigationDocument === true,
    header: window.__navigationHeader?.isConnected === true,
    mains: document.querySelectorAll('main').length,
  }))
  assert.deepEqual(state, { document: true, header: true, mains: 1 }, label)
}

async function follow(from, to) {
  await page.goto(BASE + from, { waitUntil: 'networkidle' })
  await markDocument()
  await Promise.all([
    page.waitForURL(url => url.pathname === to),
    page.locator(`a[href="${to}"]:visible`).first().click(),
  ])
  await page.getByRole('heading', { level: 1 }).waitFor()
  await assertSameDocument(`${from} -> ${to} keeps the document and the site header`)
}

try {
  await page.goto(`${BASE}/tournaments/2026-nlc/schedule?state=all`, { waitUntil: 'networkidle' })
  await markDocument()
  await page.evaluate(() => scrollTo(0, 240))
  await Promise.all([
    page.waitForURL(url => url.searchParams.get('team') === 'FLC'),
    page.getByLabel('按战队筛选').selectOption('FLC'),
  ])
  await page.waitForLoadState('networkidle')
  await assertSameDocument('The schedule team filter updates in place')
  const scrollAfter = await page.evaluate(() => scrollY)
  assert.ok(scrollAfter > 0, `The team filter keeps the reader in place, scrollY ${scrollAfter}`)

  await page.goto(`${BASE}/search`, { waitUntil: 'networkidle' })
  await markDocument()
  await page.getByLabel('搜索内容').fill('NLC')
  await Promise.all([
    page.waitForURL(url => url.searchParams.get('q') === 'NLC'),
    page.getByLabel('搜索内容').press('Enter'),
  ])
  await page.getByRole('status').filter({ hasText: 'NLC' }).waitFor()
  await assertSameDocument('Search results load in place')

  await page.goto(`${BASE}/login?redirectKey=workspaces`)
  await page.getByLabel('用户名').fill(BROWSER_USERS.owner.username)
  await page.getByLabel('密码', { exact: true }).fill(BROWSER_USERS.owner.password)
  await Promise.all([
    page.waitForURL(url => url.pathname !== '/login'),
    page.getByRole('button', { name: '使用账号密码登录' }).click(),
  ])

  await follow('/tournaments', '/me')
  await follow('/me', '/account')
  await follow('/account', '/tournaments')

  await follow('/tournaments', '/me')
  await page.getByRole('heading', { name: '我的赛事', level: 1 }).waitFor()
  await Promise.all([
    page.waitForURL(url => url.pathname === '/'),
    page.getByRole('button', { name: '退出' }).click(),
  ])
  await page.goBack()
  await page.waitForLoadState('networkidle')
  assert.notEqual(new URL(page.url()).pathname, '/me', 'Back after sign-out leaves /me')
  assert.equal(
    await page.getByText(BROWSER_USERS.owner.displayName).count(),
    0,
    'Back after sign-out shows no private account content',
  )

  runtimeErrors.assertClean('navigation')
  guard.assertSafe()
  console.log(
    'PASS  public and account pages share one document; sign-out leaves nothing behind Back',
  )
} finally {
  await browser.close()
}
