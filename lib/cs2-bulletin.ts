import { formatSiteTime, siteDayKey } from './datetime.ts'
import type { ProFixture } from './pro-fixtures.ts'
import { fixtureCandidates } from './cs2-bulletin-fixtures.ts'
import {
  articleCandidate,
  concise,
  isArticleSource,
  relevant,
  isInterview,
  isRumor,
  rumorCandidate,
  type Candidate,
  type Story,
} from './cs2-bulletin-stories.ts'

export type { Story }
export type NewsEditor = (
  article: Readonly<Pick<Story, 'title' | 'summary' | 'source'>>,
) => Promise<string>

const slots = {
  morning: { name: '🌅 CS2 早报', limit: 8, min: 60 },
  noon: { name: '☀️ CS2 午报', limit: 8, min: 80 },
  evening: { name: '🌙 CS2 晚报', limit: 10, min: 60 },
}
export type Slot = keyof typeof slots
export function bulletinSlot(time: number): Slot | null {
  switch (formatSiteTime(time)) {
    case '09:00':
      return 'morning'
    case '14:00':
      return 'noon'
    case '23:59':
      return 'evening'
    default:
      return null
  }
}

function similar(a: string, b: string) {
  if (a === b) return true
  if (a.slice(0, 6) !== b.slice(0, 6)) return false
  const grams = (s: string) => new Set([...s.slice(6, -1)].map((_, i) => s.slice(6 + i, 8 + i)))
  const left = grams(a),
    right = grams(b)
  if (Math.min(left.size, right.size) < 8) return false
  const overlap = [...left].filter(pair => right.has(pair)).length
  return (2 * overlap) / (left.size + right.size) >= 0.84
}

function render(items: Candidate[], now: number, slot: Slot) {
  const date = siteDayKey(now)!
  const weekday = '日一二三四五六'[new Date(date).getUTCDay()]
  const lines = [slots[slot].name + '｜' + date.slice(5).replace('-', '月') + '日 周' + weekday]
  const events = new Set(
    items.flatMap(row => (row.event && row.section !== 'preview' ? [row.event] : [])),
  )
  for (const event of events) {
    const matches = items.filter(row => row.event === event && row.section !== 'preview')
    lines.push(['🏆 ' + event, ...matches.map(row => row.text)].join('\n'))
  }
  const headings = {
    news: '📰 今日要闻',
    transfer: '🔄 转会动态',
    roster: '👥 阵容调整',
    rumor: '🔎 转会传闻（未确认）',
    official: '🎮 官方更新',
    interview: '🎙️ 选手采访',
  } as const
  for (const section of ['news', 'transfer', 'roster', 'official', 'interview', 'rumor'] as const) {
    const rows = items.filter(item => item.section === section)
    if (rows.length)
      lines.push([headings[section], ...rows.map(item => '· ' + item.text)].join('\n'))
  }
  const previews = items.filter(item => item.section === 'preview').sort((a, b) => a.time - b.time)
  if (previews.length) {
    const heading = slot === 'evening' ? '📅 明日焦点' : '📅 今日焦点'
    const competitions = new Set(previews.map(row => row.event!))
    const calendar: string[] = [heading]
    for (const event of competitions) {
      if (competitions.size > 1) calendar.push(event)
      else if (!events.has(event)) calendar[0] = heading + ' · ' + event
      calendar.push(...previews.filter(item => item.event === event).map(item => item.text))
    }
    lines.push(calendar.join('\n'))
  }
  if (events.size || previews.length) lines.push('更多赛程请发送 /今日赛事')
  return lines.join('\n\n')
}

export async function composeBulletin(input: {
  stories: Story[]
  fixtures: ProFixture[]
  history: string[]
  now: number
  slot: Slot
  syncedAt: number | null
  links: boolean
  editor: NewsEditor | null
}) {
  const { stories, fixtures, history, now, slot, syncedAt, links, editor } = input
  const policy = slots[slot]
  const recent = stories.filter(
    item => item.time > now - 86400000 && item.time <= now && relevant(item),
  )
  const reports = recent.filter(item => !isRumor(item))
  const rumors = slot === 'noon' ? recent.filter(isRumor).flatMap(rumorCandidate) : []
  const { rows, used } = fixtureCandidates(
    fixtures,
    reports.filter(item => !isInterview(item)),
    now,
    slot,
    syncedAt,
  )
  const articles = reports
    .filter(item => !used.has(item.key))
    .flatMap(item => articleCandidate(item, slot === 'noon'))
  const candidates = [...rows, ...articles, ...rumors]
    .filter(row => row.score >= policy.min)
    .sort(
      (a, b) =>
        b.score - a.score ||
        Number(a.section === 'rumor') - Number(b.section === 'rumor') ||
        (a.section === 'preview' && b.section === 'preview' ? a.time - b.time : b.time - a.time),
    )
  const chosen: Candidate[] = []
  const seen = new Set(history)
  const isTitle = (key: string) => key.startsWith('title:') || key.startsWith('rumor:')
  const titles = history.filter(isTitle)
  for (const row of candidates) {
    if (
      row.keys.some(
        key => seen.has(key) || (isTitle(key) && titles.some(other => similar(key, other))),
      )
    )
      continue
    if (row.section === 'interview' && chosen.some(other => other.section === 'interview')) continue
    if (row.section === 'preview' && chosen.filter(r => r.section === 'preview').length >= 3)
      continue
    if (row.section === 'transfer' && chosen.filter(r => r.section === 'transfer').length >= 2)
      continue
    if (row.section === 'rumor' && chosen.filter(r => r.section === 'rumor').length >= 2) continue
    const item = row.article
    if (editor && item && row.section === 'news') {
      const { title, summary, source } = item
      try {
        row.text = concise(await editor({ title, summary, source })) || row.text
      } catch {
        console.warn('[cs2-news] editor unavailable')
      }
    }
    if (chosen.some(other => other.text === row.text && other.event === row.event)) continue
    if (links && item && isArticleSource(item.source) && item.url) row.text += '\n' + item.url
    if ([...render([...chosen, row], now, slot)].length > 420) continue
    chosen.push(row)
    for (const key of row.keys) {
      seen.add(key)
      if (isTitle(key)) titles.push(key)
    }
    if (chosen.length === policy.limit) break
  }
  if (!chosen.length) return null
  return { content: render(chosen, now, slot), keys: chosen.flatMap(row => row.keys) }
}
