import { newsImageUrl } from './cs2-news-images.ts'
import type { IdentityDatabase } from './identity/internal/contracts.ts'

export const CS2_NEWS_FEED = 'https://store.steampowered.com/feeds/news/app/730/?l=schinese'
const KEEP = 40
const SUMMARY_LENGTH = 120
const DAY_MS = 86_400_000

export interface Cs2News {
  id: string
  title: string
  summary: string
  url: string
  imageUrl?: string | null
  publishedAt: number
}

const entities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

function decode(value: string) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, name: string) => {
    if (name[0] !== '#') return entities[name.toLowerCase()] ?? match
    const code = name[1] === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1))
    return Number.isSafeInteger(code) && code > 0 && code <= 0x10ffff
      ? String.fromCodePoint(code)
      : match
  })
}

function field(item: string, tag: string) {
  const raw = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(item)?.[1] ?? ''
  const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(raw)
  return cdata ? cdata[1]! : decode(raw)
}

function plainText(html: string) {
  return decode(
    html.replace(/<(?:script|style)[\s\S]*?<\/(?:script|style)>/gi, ' ').replace(/<[^>]+>/g, ' '),
  )
    .replace(/\[[^\]]{1,24}\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function clip(value: string, length: number) {
  const characters = [...value]
  return characters.length > length ? `${characters.slice(0, length - 1).join('')}…` : value
}

export function parseCs2News(xml: string): Cs2News[] {
  const news: Cs2News[] = []
  for (const [, item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const url = field(item!, 'link').trim()
    const id = /^https:\/\/store\.steampowered\.com\/news\/app\/730\/view\/(\d{1,24})$/.exec(
      url,
    )?.[1]
    const title = clip(plainText(field(item!, 'title')), 150)
    const publishedAt = Date.parse(field(item!, 'pubDate'))
    if (!id || !title || !Number.isFinite(publishedAt)) continue
    const description = field(item!, 'description')
    const imageUrl = newsImageUrl(/<img\b[^>]*?\ssrc=["']([^"']+)["']/i.exec(description)?.[1])
    news.push({
      ...(imageUrl ? { imageUrl } : {}),
      id,
      title,
      summary: clip(plainText(description), SUMMARY_LENGTH),
      url,
      publishedAt,
    })
  }
  return news
}

export async function syncCs2News(
  database: IdentityDatabase,
  fetcher: (input: string, init?: RequestInit) => Promise<Response>,
  now = Date.now(),
) {
  const response = await fetcher(CS2_NEWS_FEED, {
    headers: { 'user-agent': 'CS2Cup-News-Sync/1.0', accept: 'application/rss+xml' },
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) throw new Error(`CS2 news feed answered ${response.status}`)
  return storeCs2News(database, parseCs2News(await response.text()), now)
}

export async function storeCs2News(database: IdentityDatabase, news: Cs2News[], now: number) {
  if (!news.length) return { saved: 0 }
  await database.batch([
    ...news.map(item =>
      database
        .prepare(
          `INSERT INTO cs2_official_news (id, title, summary, url, published_at, synced_at, image_url)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET title = excluded.title, summary = excluded.summary,
             published_at = excluded.published_at, synced_at = excluded.synced_at, image_url = excluded.image_url
           WHERE title<>excluded.title OR summary<>excluded.summary OR url<>excluded.url
           OR published_at<>excluded.published_at OR image_url IS NOT excluded.image_url`,
        )
        .bind(
          item.id,
          item.title,
          item.summary,
          item.url,
          item.publishedAt,
          now,
          item.imageUrl ?? null,
        ),
    ),
    database
      .prepare(
        `DELETE FROM cs2_official_news WHERE id NOT IN
           (SELECT id FROM cs2_official_news ORDER BY published_at DESC LIMIT ?)`,
      )
      .bind(KEEP),
  ])
  return { saved: news.length }
}

export async function listCs2News(
  database: IdentityDatabase,
  { limit = 6, days = 30, now = Date.now() } = {},
) {
  const { results } = await database
    .prepare(
      `SELECT id, title, summary, url, image_url AS imageUrl, published_at AS publishedAt
       FROM cs2_official_news WHERE published_at > ? ORDER BY published_at DESC LIMIT ?`,
    )
    .bind(now - days * DAY_MS, limit)
    .all<Cs2News>()
  return results
}
