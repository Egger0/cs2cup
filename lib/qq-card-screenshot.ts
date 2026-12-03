export interface ProMatchScreenshotBrowser {
  quickAction(
    action: 'screenshot',
    options: {
      html: string
      viewport: { width: number; height: number; deviceScaleFactor: number }
      screenshotOptions: { fullPage: boolean }
      gotoOptions: { waitUntil: 'networkidle0'; timeout: number }
    },
  ): Promise<Response>
}

type ScreenshotKind = 'today' | 'stardust' | 'accuracy'
const latestScreenshots = new Map<ScreenshotKind, { key: string; image: ArrayBuffer }>()

export type CardAssets = { fetch(request: Request): Promise<Response> }

export async function cardScreenshot(
  browser: ProMatchScreenshotBrowser | undefined,
  assets: CardAssets | undefined,
  base: string,
  kind: ScreenshotKind,
  key: string,
  markup: (font?: string) => string | Promise<string>,
) {
  if (!browser) return
  const cached = latestScreenshots.get(kind)
  if (cached?.key === key) return cached.image
  try {
    const asset = await assets?.fetch(new Request(`${base}/fonts/noto-serif-sc-display.woff2`))
    const font = asset?.ok ? Buffer.from(await asset.arrayBuffer()).toString('base64') : undefined
    const screenshot = await browser.quickAction('screenshot', {
      html: await markup(font),
      viewport: { width: 560, height: 320, deviceScaleFactor: 1.5 },
      screenshotOptions: { fullPage: true },
      gotoOptions: { waitUntil: 'networkidle0', timeout: 8000 },
    })
    if (!screenshot.ok || !screenshot.headers.get('content-type')?.startsWith('image/png')) {
      throw new Error(`Browser screenshot failed with HTTP ${screenshot.status}`)
    }
    const image = await screenshot.arrayBuffer()
    if (image.byteLength > 3_500_000) throw new Error('Match screenshot exceeds QQ upload limit')
    latestScreenshots.set(kind, { key, image })
    return image
  } catch (error) {
    console.warn(`[qq-bot] ${kind} match screenshot unavailable`, error)
    return undefined
  }
}
