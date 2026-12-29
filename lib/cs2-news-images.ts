import type { Story } from './cs2-bulletin-stories.ts'

const imageHosts = new Set([
  'cdn.wmpvp.com',
  'static.pwesports.cn',
  'img-cdn.hltv.org',
  'img.hltv.org',
  'clan.fastly.steamstatic.com',
  'clan.akamai.steamstatic.com',
  'shared.fastly.steamstatic.com',
  'media.steampowered.com',
  'cdn.cloudflare.steamstatic.com',
  'pbs.twimg.com',
  'i.imgur.com',
  'images.dust2.us',
  'media.esportslord.com',
  'i2.hoopchina.com.cn',
  'i1.hoopchina.com.cn',
])

export function newsImageUrl(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048 || !URL.canParse(value)) return
  const url = new URL(value)
  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    !imageHosts.has(url.hostname)
  )
    return
  return url.href
}

function articleUrl(value: string | undefined) {
  if (!value || value.length > 2048 || !URL.canParse(value)) return
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return
  const article = url.origin + url.pathname
  return /^https:\/\/(?:www\.hltv\.org\/news\/\d+\/|bbs\.hupu\.com\/\d+\.html$|www\.esportslord\.com\/cs2\/news\/)/.test(
    article,
  )
    ? article
    : undefined
}

async function articleImage(article: string, signal: AbortSignal) {
  const hupu = new URL(article).hostname === 'bbs.hupu.com'
  const page = await fetch(article, { signal, redirect: 'manual' })
  if (!page.ok || !page.body) {
    await page.body?.cancel()
    return
  }
  const reader = page.body.getReader()
  const decoder = new TextDecoder()
  let head = ''
  try {
    while (head.length < 65536) {
      const { value, done } = await reader.read()
      if (done) break
      head += decoder.decode(value, { stream: true })
      const url = hupu
        ? /class="thread-content-detail"[^]{0,4096}?<img\s+src="(https:\/\/i[12]\.hoopchina\.com\.cn\/newsPost\/[^"]+)"/.exec(
            head,
          )?.[1]
        : /<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']/i.exec(head)?.[1]
      if (url) return newsImageUrl(url.replaceAll('&amp;', '&'))
      if (!hupu && head.includes('</head>')) break
    }
  } finally {
    await reader.cancel()
  }
  return undefined
}

async function availableImage(url: string, signal: AbortSignal) {
  const response = await fetch(url, {
    signal,
    redirect: 'manual',
    headers: { accept: 'image/*,*/*;q=0.8' },
  })
  await response.body?.cancel()
  const size = Number(response.headers.get('content-length') ?? 1)
  return (
    response.ok &&
    size > 0 &&
    size <= 10485760 &&
    /^image\/(jpeg|png|webp|gif)\b/i.test(response.headers.get('content-type') ?? '')
  )
}

export async function bulletinImage(stories: readonly Story[]) {
  const deadline = Date.now() + 6500
  const checked = new Set<string>()
  let attempts = 0
  for (const story of stories) {
    const direct = newsImageUrl(story.imageUrl)
    for (const source of [direct, articleUrl(story.url)]) {
      if (!source || checked.has(source)) continue
      const remaining = deadline - Date.now()
      if (remaining <= 0 || attempts >= 4) return
      attempts++
      checked.add(source)
      const signal = AbortSignal.timeout(Math.min(remaining, source === direct ? 1800 : 3600))
      try {
        const url = source === direct ? source : await articleImage(source, signal)
        if (!url || (url !== source && checked.has(url))) continue
        checked.add(url)
        if (await availableImage(url, signal)) return url
      } catch {
        continue
      }
    }
  }
  return undefined
}
