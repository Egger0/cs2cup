import { groupReports, supportingDetails, urgent } from './cs2-news-editor.ts'
import { expandHistory } from './cs2-news-events.ts'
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
  flash: { name: '⚡ CS2 快讯', limit: 1, min: 0 },
  morning: { name: '🌅 CS2 早报', limit: 8, min: 60 },
  noon: { name: '☀️ CS2 午报', limit: 8, min: 80 },
  evening: { name: '🌙 CS2 晚报', limit: 10, min: 60 },
}
export type Slot = keyof typeof slots
export const editionTimes = { morning: '09:00', noon: '14:00', evening: '23:59' } as const
export function bulletinSlot(time: number): Slot | null {
  switch (formatSiteTime(time)) {
    case editionTimes.morning:
      return 'morning'
    case editionTimes.noon:
      return 'noon'
    case editionTimes.evening:
      return 'evening'
    default:
      return null
  }
}

export function similar(a: string, b: string) {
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
  if (slot === 'flash') {
    const row = items[0]!
    return [slots.flash.name + '｜' + formatSiteTime(now), row.event, row.text]
      .filter(Boolean)
      .join('\n')
  }
  const weekday = '日一二三四五六'[new Date(date).getUTCDay()]
  const lines = [slots[slot].name + '｜' + date.slice(5).replace('-', '月') + '日 周' + weekday]
  const events = new Set(
    items.flatMap(row => (row.event && row.section !== 'preview' ? [row.event] : [])),
  )
  const eventLines: string[] = []
  for (const event of events) {
    const matches = items.filter(row => row.event === event && row.section !== 'preview')
    eventLines.push(['🏆 ' + event, ...matches.map(row => row.text)].join('\n'))
  }
  const articlesFirst = items[0]?.article?.edition && !items[0].event
  if (!articlesFirst) lines.push(...eventLines)
  const headings = {
    news: '📰 今日要闻',
    transfer: '🔄 转会动态',
    roster: '👥 阵容调整',
    rumor: '🔎 转会传闻（未确认）',
    official: '🎮 官方更新',
    update: '🎮 游戏更新',
    interview: '🎙️ 选手采访',
  } as const
  const sections = [
    'news',
    'transfer',
    'roster',
    'official',
    'update',
    'interview',
    'rumor',
  ] as const
  const edited = items.flatMap(row =>
    row.article?.edition && row.article.section === row.section ? [row.article.section] : [],
  )
  for (const section of new Set([...edited, ...sections])) {
    const rows = items.filter(item => item.section === section)
    if (rows.length)
      lines.push([headings[section], ...rows.map(item => '· ' + item.text)].join('\n'))
  }
  if (articlesFirst) lines.push(...eventLines)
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

function reserve(row: Candidate, slot: Slot, min: number) {
  if (slot === 'flash') return 0
  if (
    slot === 'morning' &&
    (row.section === 'interview' || row.section === 'transfer' || row.score <= 65)
  )
    return 1
  if (row.score < min) return 1
  return 0
}

export async function composeBulletin(input: {
  stories: Story[]
  fixtures: ProFixture[]
  history: string[]
  now: number
  slot: Slot
  editionTime?: number
  syncedAt: number | null
  links: boolean
  editor: NewsEditor | null
}) {
  const { fixtures, history, now, slot, syncedAt, links, editor } = input
  const policy = slots[slot]
  const editionTime = input.editionTime ?? now
  const stories = input.stories.filter(
    item => !item.edition || (slot !== 'flash' && item.edition.time === editionTime),
  )
  const recent = stories.filter(
    item => item.time > now - 86400000 && item.time <= now && relevant(item),
  )
  const reports = recent.filter(item => !isRumor(item))
  const rumors = slot === 'noon' ? recent.filter(isRumor).flatMap(rumorCandidate) : []
  const { rows, used } = fixtureCandidates(
    fixtures,
    reports.filter(item => !isInterview(item)),
    editionTime,
    slot,
    syncedAt,
  )
  const articles = reports
    .filter(item => !used.has(item.key))
    .flatMap(item =>
      articleCandidate(item, slot === 'noon', slot !== 'flash' && Boolean(item.edition)),
    )
  const archive =
    slot === 'flash'
      ? []
      : stories
          .filter(
            item =>
              item.time <= now - 86400000 &&
              item.time > now - 2 * 86400000 &&
              relevant(item) &&
              !isRumor(item) &&
              !/今日|明日|昨日|今晚|即将|赛程|预告|将于|开赛/.test(item.title),
          )
          .flatMap(item => articleCandidate(item, false, false))
          .filter(
            row =>
              row.section === 'interview' ||
              row.section === 'official' ||
              row.section === 'transfer' ||
              (row.section === 'news' && /纪录|排名|年度|入围|评选|数据|专栏|新星/.test(row.text)),
          )
  const editorialOrder = (row: Candidate) =>
    slot !== 'flash' &&
    row.article?.edition &&
    row.time > now - 86400000 &&
    !row.event &&
    row.section !== 'rumor'
      ? row.article.edition.order
      : undefined
  const priority = (row: Candidate) =>
    row.time <= now - 86400000
      ? 2
      : editorialOrder(row) !== undefined
        ? 0
        : reserve(row, slot, policy.min)
  const seen = new Set(expandHistory(history))
  const confirmed = new Set([...seen, ...[...articles, ...rows].flatMap(row => row.keys)])
  const unconfirmed = rumors.filter(
    row =>
      !row.keys.some(
        key => key.startsWith('unconfirmed:') && confirmed.has(key.slice('unconfirmed:'.length)),
      ),
  )
  const candidates = [...rows, ...articles, ...unconfirmed, ...archive]
    .filter(row =>
      slot === 'flash'
        ? urgent(row, now)
        : !(slot === 'noon' && row.section === 'official' && row.score < policy.min),
    )
    .sort(
      (a, b) =>
        priority(a) - priority(b) ||
        (editorialOrder(a) ?? Number.MAX_SAFE_INTEGER) -
          (editorialOrder(b) ?? Number.MAX_SAFE_INTEGER) ||
        b.score - a.score ||
        Number(b.article?.source === 'valve') - Number(a.article?.source === 'valve') ||
        Number(a.section === 'rumor') - Number(b.section === 'rumor') ||
        (a.section === 'preview' && b.section === 'preview' ? a.time - b.time : b.time - a.time),
    )
  groupReports(candidates, reports)
  const chosen: Candidate[] = []
  let hasEdited = false
  const isTitle = (key: string) => key.startsWith('title:') || key.startsWith('rumor:')
  const titles = history.filter(isTitle)
  for (const row of candidates) {
    if (priority(row) > 0 && chosen.length) break
    if (hasEdited && !row.event && !row.article?.edition) continue
    if (priority(row) === 2) row.text = '【' + siteDayKey(row.time)!.slice(5) + '】' + row.text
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
    if (
      links &&
      item &&
      isArticleSource(item.source) &&
      item.url &&
      [...(row.text + item.url)].length < 340
    )
      row.text += '\n' + item.url
    if ([...render([...chosen, row], editionTime, slot)].length > 420) continue
    chosen.push(row)
    if (editorialOrder(row) !== undefined) hasEdited = true
    for (const key of row.keys) {
      seen.add(key)
      if (isTitle(key)) titles.push(key)
    }
    if (chosen.length === policy.limit) break
  }
  if (!chosen.length) return null
  const sources: Story[] = []
  for (const row of chosen) {
    if (row.section === 'rumor') continue
    if (row.article) sources.push(row.article)
    for (const story of reports)
      if (row.keys.includes(story.key) && story !== row.article) sources.push(story)
  }
  let extras = 0
  for (const row of chosen) {
    const detail = supportingDetails(row, sources)
    if (!detail) continue
    const before = row.text
    row.text += '\n　' + detail
    if ([...render(chosen, editionTime, slot)].length > 420) row.text = before
    else if (++extras === 2) break
  }
  for (const row of chosen) {
    if (row.section === 'rumor' && row.article) sources.push(row.article)
  }
  return {
    content: render(chosen, editionTime, slot),
    keys: chosen.flatMap(row => row.keys),
    selected: chosen.flatMap(row => (row.article ? [row.article.key] : [])),
    sources,
  }
}
