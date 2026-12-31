import type { Story } from './cs2-bulletin-stories.ts'
import { detectImageContentType, MAX_INLINE_IMAGE_BYTES } from './qq-announce-payload.ts'

export interface InlineBulletinImage {
  bytes: Uint8Array
  contentType: string
}

export interface BulletinMediaBucket {
  get(key: string): Promise<unknown>
  put(
    key: string,
    value: ArrayBuffer | Uint8Array,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>
}

export type BulletinImageResult =
  | { kind: 'bytes'; bytes: Uint8Array; source: 'inline' | 'r2'; key?: string; storyKey: string }
  | { kind: 'url'; url: string; storyKey: string }

interface ImageFailure {
  storyKey: string
  host: string
  stage: 'media' | 'article' | 'image'
  reason: string
  status?: number
  contentType?: string
  size?: number
}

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

const mediaExtensions: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
}

const mediaKeyPattern = /^cs2-bulletin\/[a-f0-9]{64}\.(?:jpg|png|gif|webp)$/

export function isBulletinMediaKey(value: unknown): value is string {
  return typeof value === 'string' && mediaKeyPattern.test(value)
}

export async function storeBulletinImage(
  media: BulletinMediaBucket,
  image: InlineBulletinImage,
): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(image.bytes)))
  const hash = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
  const ext = mediaExtensions[image.contentType] ?? 'img'
  const key = `cs2-bulletin/${hash}.${ext}`
  await media.put(key, image.bytes, { httpMetadata: { contentType: image.contentType } })
  return key
}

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

function urlHost(url: string) {
  try {
    return new URL(url).hostname
  } catch {
    return 'unknown'
  }
}

function errorReason(error: unknown) {
  const name = error instanceof Error || error instanceof DOMException ? error.name : ''
  return name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'fetch_error'
}

function recordFailure(
  failures: ImageFailure[],
  storyKey: string,
  host: string,
  stage: ImageFailure['stage'],
  reason: string,
  extra?: Partial<Pick<ImageFailure, 'status' | 'contentType' | 'size'>>,
) {
  const failure: ImageFailure = { storyKey, host, stage, reason, ...extra }
  failures.push(failure)
  console.warn('[cs2-news] bulletin image candidate failed', JSON.stringify(failure))
}

async function articleImage(
  article: string,
  storyKey: string,
  signal: AbortSignal,
  failures: ImageFailure[],
) {
  const host = urlHost(article)
  const hupu = host === 'bbs.hupu.com'
  let page: Response
  try {
    page = await fetch(article, { signal, redirect: 'manual' })
  } catch (error) {
    recordFailure(failures, storyKey, host, 'article', errorReason(error))
    return undefined
  }
  if (!page.ok || !page.body) {
    await page.body?.cancel()
    recordFailure(failures, storyKey, host, 'article', 'http_status', { status: page.status })
    return undefined
  }
  const reader = page.body.getReader()
  const decoder = new TextDecoder()
  let head = ''
  try {
    while (head.length < 131072) {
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
  } catch (error) {
    recordFailure(failures, storyKey, host, 'article', errorReason(error))
    return undefined
  } finally {
    await reader.cancel()
  }
  recordFailure(failures, storyKey, host, 'article', 'no_image_found')
  return undefined
}

async function availableImage(
  url: string,
  storyKey: string,
  signal: AbortSignal,
  failures: ImageFailure[],
) {
  const host = urlHost(url)
  let response: Response
  try {
    response = await fetch(url, {
      signal,
      redirect: 'manual',
      headers: { accept: 'image/*,*/*;q=0.8' },
    })
  } catch (error) {
    recordFailure(failures, storyKey, host, 'image', errorReason(error))
    return false
  }
  await response.body?.cancel()
  if (!response.ok) {
    recordFailure(failures, storyKey, host, 'image', 'http_status', { status: response.status })
    return false
  }
  const size = Number(response.headers.get('content-length') ?? 1)
  if (!Number.isFinite(size) || size <= 0 || size > 10485760) {
    recordFailure(failures, storyKey, host, 'image', 'invalid_size', { size })
    return false
  }
  const contentType = response.headers.get('content-type') ?? ''
  if (!/^image\/(jpeg|png|webp|gif)\b/i.test(contentType)) {
    recordFailure(failures, storyKey, host, 'image', 'invalid_content_type', {
      contentType: contentType.slice(0, 64),
    })
    return false
  }
  return true
}

async function readStoredImage(
  media: BulletinMediaBucket | undefined,
  storyKey: string,
  imageKey: string,
  failures: ImageFailure[],
) {
  if (!media) {
    recordFailure(failures, storyKey, 'r2', 'media', 'media_binding_missing')
    return undefined
  }
  try {
    const object = (await media.get(imageKey)) as {
      arrayBuffer?: () => Promise<ArrayBuffer>
    } | null
    if (!object || typeof object.arrayBuffer !== 'function') {
      recordFailure(failures, storyKey, 'r2', 'media', 'r2_not_found')
      return undefined
    }
    const bytes = new Uint8Array(await object.arrayBuffer())
    if (!bytes.byteLength || bytes.byteLength > MAX_INLINE_IMAGE_BYTES) {
      recordFailure(failures, storyKey, 'r2', 'media', 'invalid_size', { size: bytes.byteLength })
      return undefined
    }
    if (!detectImageContentType(bytes)) {
      recordFailure(failures, storyKey, 'r2', 'media', 'invalid_content_type')
      return undefined
    }
    return bytes
  } catch {
    recordFailure(failures, storyKey, 'r2', 'media', 'r2_error')
    return undefined
  }
}

export async function bulletinImage(
  stories: readonly Story[],
  options?: {
    media?: BulletinMediaBucket
    inlineImages?: ReadonlyMap<string, InlineBulletinImage>
  },
): Promise<BulletinImageResult | undefined> {
  if (!stories.length) return undefined
  const failures: ImageFailure[] = []
  for (const story of stories) {
    const inline = options?.inlineImages?.get(story.key)
    if (inline) {
      return { kind: 'bytes', bytes: inline.bytes, source: 'inline', storyKey: story.key }
    }
    if (isBulletinMediaKey(story.imageKey)) {
      const bytes = await readStoredImage(options?.media, story.key, story.imageKey, failures)
      if (bytes) {
        return { kind: 'bytes', bytes, source: 'r2', key: story.imageKey, storyKey: story.key }
      }
    }
  }
  const deadline = Date.now() + 6500
  const checked = new Set<string>()
  let attempts = 0
  for (const story of stories) {
    const direct = newsImageUrl(story.imageUrl)
    for (const source of [direct, articleUrl(story.url)]) {
      if (!source || checked.has(source)) continue
      const remaining = deadline - Date.now()
      if (remaining <= 0 || attempts >= 4) {
        console.warn(
          '[cs2-news] bulletin image unavailable; falling back to text',
          JSON.stringify({ storyCount: stories.length, failures }),
        )
        return undefined
      }
      attempts++
      checked.add(source)
      const signal = AbortSignal.timeout(Math.min(remaining, source === direct ? 1800 : 3600))
      const url =
        source === direct ? source : await articleImage(source, story.key, signal, failures)
      if (!url || (url !== source && checked.has(url))) continue
      checked.add(url)
      if (await availableImage(url, story.key, signal, failures)) {
        return { kind: 'url', url, storyKey: story.key }
      }
    }
  }
  console.warn(
    '[cs2-news] bulletin image unavailable; falling back to text',
    JSON.stringify({ storyCount: stories.length, failures }),
  )
  return undefined
}
