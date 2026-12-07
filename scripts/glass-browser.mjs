import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { captureBrowserRuntimeErrors } from './browser-runtime-errors.mjs'
import { installLoopbackRequestGuard, resolveE2EBaseUrl } from './loopback-url.mjs'

const BASE = resolveE2EBaseUrl()
const VIEWPORT = { width: 1280, height: 800 }
const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist'] })
const context = await browser.newContext({ viewport: VIEWPORT, serviceWorkers: 'block' })
const guard = await installLoopbackRequestGuard(context)
const page = await context.newPage()
const runtimeErrors = captureBrowserRuntimeErrors(page)

const glassStyles = () =>
  page.evaluate(() =>
    [...document.styleSheets].some(sheet =>
      [...sheet.cssRules].some(rule =>
        rule.cssText.includes('[data-glass-host][data-glass-ready]'),
      ),
    ),
  )

try {
  await page.goto(`${BASE}/guestbook`, { waitUntil: 'networkidle' })
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')
    const info = gl?.getExtension('WEBGL_debug_renderer_info')
    return info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'none'
  })
  const hardware = !/swiftshader|llvmpipe|softpipe|software|^none$/i.test(renderer)
  await page.locator('button[data-glass-host]:visible').first().hover()

  if (!hardware) {
    await page.waitForTimeout(1500)
    assert.equal(await glassStyles(), false, 'a software renderer must keep the CSS look')
    console.log('PASS  glass stays off on a software renderer')
  } else {
    await page.waitForFunction(() =>
      [...document.styleSheets].some(sheet =>
        [...sheet.cssRules].some(rule =>
          rule.cssText.includes('[data-glass-host][data-glass-ready]'),
        ),
      ),
    )
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
    const dialog = await page.evaluate(() => {
      const element = document.createElement('dialog')
      element.dataset.glassHost = ''
      element.style.cssText = 'width: 300px; height: 200px; margin: auto'
      document.body.append(element)
      element.showModal()
      const box = element.getBoundingClientRect()
      const result = {
        scrolled: scrollY > 0,
        position: getComputedStyle(element).position,
        top: Math.round(box.top),
        bottom: Math.round(box.bottom),
      }
      element.close()
      element.remove()
      return result
    })
    assert.ok(dialog.scrolled, 'the page must be scrolled before the dialog opens')
    assert.equal(dialog.position, 'fixed', 'a modal glass dialog must stay in the top layer')
    assert.ok(
      dialog.top >= 0 && dialog.bottom <= VIEWPORT.height,
      `a modal glass dialog must open inside the viewport, found ${dialog.top}..${dialog.bottom}px`,
    )
    console.log('PASS  modal glass dialogs stay in the viewport on a scrolled page')
  }
  runtimeErrors.assertClean('glass browser')
} finally {
  guard.assertSafe()
  await context.close()
  await browser.close()
}
