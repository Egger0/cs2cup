import { formatSiteTime, siteDayKey } from './datetime.ts'
import type { IdentityDatabase } from './identity/internal/contracts.ts'
import { proEventLabel, proStageLabel } from './pro-fixture-labels.ts'
import type { ProFixture } from './pro-fixtures.ts'

export const CS2_NEWS_FEED = 'https://store.steampowered.com/feeds/news/app/730/?l=schinese'
const KEEP = 40
const SUMMARY_LENGTH = 120
const DAY_MS = 86_400_000

export interface Cs2News {
  id: string
  title: string
  summary: string
  url: string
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
    news.push({
      id,
      title,
      summary: clip(plainText(field(item!, 'description')), SUMMARY_LENGTH),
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
  const news = parseCs2News(await response.text())
  if (!news.length) return { saved: 0 }
  await database.batch([
    ...news.map(item =>
      database
        .prepare(
          `INSERT INTO cs2_official_news (id, title, summary, url, published_at, synced_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET title = excluded.title, summary = excluded.summary,
             published_at = excluded.published_at, synced_at = excluded.synced_at`,
        )
        .bind(item.id, item.title, item.summary, item.url, item.publishedAt, now),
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
      `SELECT id, title, summary, url, published_at AS publishedAt
       FROM cs2_official_news WHERE published_at > ? ORDER BY published_at DESC LIMIT ?`,
    )
    .bind(now - days * DAY_MS, limit)
    .all<Cs2News>()
  return results
}

export function cs2DailyBrief(fixtures: ProFixture[], news: Cs2News[], now = Date.now()) {
  const today = siteDayKey(new Date(now))
  const yesterday = siteDayKey(new Date(now - DAY_MS))
  return {
    results: fixtures.filter(
      match => match.status === 'finished' && siteDayKey(match.scheduled_at) === yesterday,
    ),
    today: fixtures.filter(
      match => match.status !== 'finished' && siteDayKey(match.scheduled_at) === today,
    ),
    news: news.filter(item => item.publishedAt > now - DAY_MS && item.publishedAt <= now),
  }
}

export type Cs2DailyBrief = ReturnType<typeof cs2DailyBrief>

const versus = (match: ProFixture, middle: string) =>
  `${match.teams[0].name} ${middle} ${match.teams[1].name}`

function matchPriority(match: ProFixture) {
  if (/^grand finals?$/i.test(match.tournament)) return 4
  if (/\bmajor\b/i.test(match.league)) return 3
  if (/\b(playoffs|finals?)\b/i.test(match.tournament)) return 2
  return 1
}

const headlineKey = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

function isMatchReport(title: string, match: ProFixture) {
  if (!match.score) return false
  const teams = match.teams.map(team => headlineKey(team.name))
  const key = headlineKey(title)
  const aliases: Record<string, string> = { natusvincere: 'navi', g2esports: 'g2' }
  if (
    !teams.every(
      team => team && (key.includes(team) || (aliases[team] && key.includes(aliases[team]))),
    )
  )
    return false
  const [left, right] = match.score
  return [...title.matchAll(/(?<!\d)(\d{1,2})\s*[-–—:：比]\s*(\d{1,2})(?!\d)/g)].some(
    ([, a, b]) =>
      (Number(a) === left && Number(b) === right) || (Number(a) === right && Number(b) === left),
  )
}

export function cs2BulletinHighlights(
  brief: Pick<Cs2DailyBrief, 'results' | 'news'>,
  transfer: string | null,
  perfectNews: Cs2News[],
  includePerfectLinks: boolean,
) {
  const updates = brief.news.slice(0, 2)
  const seenTitles = new Set(updates.map(item => headlineKey(item.title)))
  const perfect: { text: string; match?: ProFixture }[] = []
  const reported = new Set<ProFixture>()
  for (const item of perfectNews) {
    const key = headlineKey(item.title)
    if (!key || seenTitles.has(key)) continue
    const matches = brief.results.filter(candidate => isMatchReport(item.title, candidate))
    const match = matches.length === 1 ? matches[0] : undefined
    if (match && reported.has(match)) continue
    seenTitles.add(key)
    if (match) reported.add(match)
    perfect.push({
      text: `完美电竞｜${clip(item.title, 100)}${includePerfectLinks ? `\n${item.url}` : ''}`,
      match,
    })
    if (perfect.length === 2) break
  }
  const valve = updates.map(item => ({
    text: `Valve｜${item.title}${item.summary ? `：${clip(item.summary, 60)}` : ''}`,
  }))
  const chosen = [
    perfect[0],
    valve[0],
    transfer ? { text: transfer } : undefined,
    perfect[1],
    valve[1],
  ]
    .filter(item => item !== undefined)
    .slice(0, 3)
  const headlines = chosen.map(item => item.text)
  const covered = new Set(
    chosen.flatMap(item => ('match' in item && item.match ? [item.match] : [])),
  )
  const matches = brief.results
    .filter(match => !covered.has(match) && match.score && match.score[0] !== match.score[1])
    .sort(
      (a, b) =>
        matchPriority(b) - matchPriority(a) ||
        Date.parse(b.scheduled_at) - Date.parse(a.scheduled_at),
    )
    .slice(0, 3 - headlines.length)
  for (const match of matches) {
    const [left, right] = match.score!
    const [winner, loser] = left > right ? match.teams : [match.teams[1], match.teams[0]]
    const event = proEventLabel(match.league, match.series)
    const stage = proStageLabel(match.tournament)
    const label = event.includes(stage) ? event : `${event} ${stage}`
    headlines.push(
      `PandaScore｜${label}，${winner.name} ${Math.max(left, right)}:${Math.min(left, right)} 击败 ${loser.name}`,
    )
  }
  return headlines
}

export function cs2BriefMessage(brief: Cs2DailyBrief, origin: string) {
  const lines: string[] = []
  if (brief.results.length) {
    lines.push('【昨日赛果】')
    for (const match of brief.results.slice(0, 5))
      lines.push(
        `${versus(match, match.score?.join(' : ') ?? 'vs')} · ${proEventLabel(match.league, match.series)}`,
      )
    if (brief.results.length > 5) lines.push(`另有 ${brief.results.length - 5} 场`)
  }
  const first = brief.today[0]
  if (first)
    lines.push(
      `【今日赛程】${brief.today.length} 场 S 级比赛，首场 ${formatSiteTime(first.scheduled_at)} ${versus(first, 'vs')}`,
    )
  for (const item of brief.news.slice(0, 2))
    lines.push(`【官方更新】${item.title}${item.summary ? `：${clip(item.summary, 60)}` : ''}`)
  if (!lines.length) return null
  lines.push(`完整赛程和更新：${origin}/pro-matches`)
  return lines.join('\n')
}
