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

const articles =
  /^https:\/\/(?:www\.hltv\.org\/news\/\d+\/|bbs\.hupu\.com\/\d+\.html$|www\.esportslord\.com\/cs2\/news\/)/

async function articleImage(article: string, signal: AbortSignal) {
  if (!articles.test(article)) return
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

export async function bulletinImage(stories: Story[]) {
  const signal = AbortSignal.timeout(6500)
  const checked = new Set<string>()
  for (const story of stories) {
    if (signal.aborted || checked.size >= 4) break
    if (!story.imageUrl && !articles.test(story.url ?? '')) continue
    const key = story.imageUrl ?? story.url!
    if (checked.has(key)) continue
    checked.add(key)
    try {
      const url = newsImageUrl(story.imageUrl) ?? (await articleImage(story.url ?? '', signal))
      if (!url) continue
      const response = await fetch(url, {
        signal,
        redirect: 'manual',
        headers: { accept: 'image/*,*/*;q=0.8' },
      })
      await response.body?.cancel()
      const size = Number(response.headers.get('content-length') ?? 1)
      if (
        response.ok &&
        size > 0 &&
        size <= 10485760 &&
        /^image\/(jpeg|png|webp|gif)\b/i.test(response.headers.get('content-type') ?? '')
      )
        return url
    } catch {
      continue
    }
  }
  return undefined
}
