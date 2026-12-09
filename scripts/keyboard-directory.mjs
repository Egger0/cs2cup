const widths = { desktop: 961, mobile: 960 }
const viewport = size => ({ width: widths[size], height: 760 })

export async function checkDirectoryFocus(page, base, check) {
  const initialViewport = page.viewportSize()
  const desktop = page.locator('button[aria-controls="site-menu"][aria-expanded]')
  const mobile = page.getByRole('button', { name: '更多', exact: true })
  const trigger = size => (size === 'mobile' ? mobile : desktop)
  const menu = page.locator('#site-menu')

  await page.goto(`${base}/tournaments`, { waitUntil: 'domcontentloaded' })

  for (const from of Object.keys(widths)) {
    for (const to of Object.keys(widths)) {
      for (const dismiss of ['Escape', 'click']) {
        await page.setViewportSize(viewport(from))
        await trigger(from).click()
        await page.waitForFunction(() =>
          document.querySelector('#site-menu')?.contains(document.activeElement),
        )
        await page.setViewportSize(viewport(to))
        if (dismiss === 'Escape') await page.keyboard.press('Escape')
        else await desktop.click()
        await menu.waitFor({ state: 'hidden' })
        const returnedVisible = await trigger(to).evaluate(element => {
          const { left, top, right, bottom } = element.getBoundingClientRect()
          return (
            element === document.activeElement &&
            left >= 0 &&
            top >= 0 &&
            right <= innerWidth &&
            bottom <= innerHeight
          )
        })
        await page.keyboard.press('Tab')
        const next = await page.evaluate(() => ({
          onPage: Boolean(document.activeElement?.closest('main')),
          tag: document.activeElement?.tagName,
          href: document.activeElement?.getAttribute('href'),
        }))
        check(
          `Directory returns focus and advances to the page (${from} to ${to}, ${dismiss})`,
          returnedVisible && next.onPage,
          returnedVisible && next.onPage ? '' : JSON.stringify({ returnedVisible, next }),
        )
      }
    }
  }

  if (initialViewport) await page.setViewportSize(initialViewport)
}
