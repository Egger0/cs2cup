import { formatSiteTime, siteDayKey } from './datetime.ts'
import { proEventLabel, proStageLabel } from './pro-fixture-labels.ts'
import type { ProFixture } from './pro-fixtures.ts'

export interface Story {
  key: string
  time: number
  title: string
  source: 'perfect' | 'valve' | 'cito'
  summary?: string
  url?: string
  event?: string
}

export type NewsEditor = (
  article: Readonly<Pick<Story, 'title' | 'summary' | 'source'>>,
) => Promise<string>

const slots = {
  morning: { name: '🌅 CS2 早报', limit: 4, min: 60 },
  noon: { name: '☀️ CS2 午报', limit: 3, min: 80 },
  evening: { name: '🌙 CS2 晚报', limit: 4, min: 60 },
}
export type Slot = keyof typeof slots
export function bulletinSlot(time: number): Slot | null {
  const date = new Date(time)
  if (date.getUTCMinutes() !== 0) return null
  switch (date.getUTCHours()) {
    case 1:
      return 'morning'
    case 4:
      return 'noon'
    case 13:
      return 'evening'
    default:
      return null
  }
}
const sections = {
  official: '📢 官方更新',
  news: '📰 今日要闻',
  transfer: '🔄 转会动态',
  result: '🏆 赛果',
  preview: '📅 焦点赛程',
  interview: '🎙️ 赛后访谈',
}
interface Candidate {
  keys: string[]
  section: keyof typeof sections
  score: number
  time: number
  text: string
  article?: Story
  link?: string
}
const clip = (s: string, n: number) =>
  [...s].length <= n ? s : [...s].slice(0, n - 1).join('') + '…'
export const normalized = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replaceAll('natusvincere', 'navi')
    .replaceAll('g2esports', 'g2')
    .replaceAll('小蜜蜂', 'vitality')
const major = /\bmajor\b/i
function priority(match: ProFixture) {
  const isMajor = major.test(match.league + ' ' + match.series)
  if (/^(grand )?finals?$/i.test(match.tournament) || (isMajor && match.best_of === 5))
    return isMajor ? 100 : 80
  if (/playoffs|finals?/i.test(match.tournament)) return isMajor ? 90 : 80
  return isMajor ? 75 : 60
}
function fixturesForSlot(fixtures: ProFixture[], now: number, slot: Slot) {
  return fixtures.flatMap<Candidate>(match => {
    const start = Date.parse(match.scheduled_at)
    const [a, b] = match.teams.map(team => team.name)
    const event = proEventLabel(match.league, match.series)
    const stage = proStageLabel(match.tournament)
    const label = event.includes(stage) ? event : event + ' ' + stage
    if (
      match.status === 'upcoming' &&
      slot !== 'noon' &&
      start > now &&
      (slot === 'morning' ? siteDayKey(start) === siteDayKey(now) : start <= now + 12 * 3600000)
    ) {
      return [
        {
          keys: ['preview:' + match.external_id],
          section: 'preview',
          score: priority(match) >= 75 ? 78 : 75,
          time: start,
          text: `${siteDayKey(start) !== siteDayKey(now) ? '次日 ' : ''}${formatSiteTime(start)} ${a} vs ${b} · ${label} BO${match.best_of}`,
        },
      ]
    }
    if (match.status !== 'finished' || !match.score || match.score[0] === match.score[1]) return []
    const time = match.finishedAt ?? start
    if (time <= now - 86400000 || time > now) return []
    const [x, y] = match.score
    return [
      {
        keys: ['result:' + match.external_id],
        section: 'result',
        score: priority(match),
        time,
        text: `${x > y ? a : b} ${Math.max(x, y)}:${Math.min(x, y)} ${x > y ? b : a} · ${label}`,
      },
    ]
  })
}

function report(title: string, fixtures: ProFixture[]) {
  const key = normalized(title)
  const scores = [...title.matchAll(/(?<!\d)(\d{1,2})\s*[-–—:：比]\s*(\d{1,2})(?!\d)/g)]
  const matches = fixtures.filter(match => {
    if (
      match.status !== 'finished' ||
      !match.score ||
      !match.teams.every(team => key.includes(normalized(team.name)))
    )
      return false
    const [a, b] = match.score
    return (
      scores.some(
        ([, x, y]) => (Number(x) === a && Number(y) === b) || (Number(y) === a && Number(x) === b),
      ) ||
      (!scores.length && /横扫|击败|战胜|淘汰了|逆转/.test(title))
    )
  })
  return matches.length === 1 ? matches[0] : undefined
}

function articleCandidate(item: Story, fixtures: ProFixture[]): Candidate[] {
  const title = item.title.trim()
  if (
    !normalized(title) ||
    /抽奖|开箱|福利码|优惠券|限时折扣|饰品交易|充值返利|扫码领取/.test(title)
  )
    return []
  const interview =
    /群访|专访|采访|赛后访谈|^(?!(?:Major|IEM|ESL|BLAST)：)[a-zA-Z0-9_-]{2,20}：/.test(title)
  if (item.source === 'perfect' && /爆料|传闻|据传|网传|转会告吹/.test(title)) return []
  const match = interview ? undefined : report(title, fixtures)
  const keys = [item.key]
  if (item.source !== 'valve') keys.push('title:' + normalized(title))
  if (item.event) keys.push(item.event)
  if (match) keys.push('result:' + match.external_id)
  let score = 60
  let section: Candidate['section'] = 'news'
  if (item.source === 'valve') {
    section = 'official'
    score = /重大更新|大版本|全新赛季|新武器|新玩法|大型更新/.test(
      title + ' ' + (item.summary ?? ''),
    )
      ? 100
      : /公告|重大|规则调整|反作弊/.test(title)
        ? 95
        : 70
  } else if (interview) {
    section = 'interview'
    score = 60
  } else if (/前瞻|赛前预测/.test(title)) {
    score = 70
  } else if (item.source === 'cito' || /转会|离队|加盟|签约/.test(title)) {
    section = 'transfer'
    score =
      /vitality|navi|spirit|faze|falcons|mouz|g2|liquid|furia|mongolz|tyloo|astralis|天禄/i.test(
        normalized(title),
      )
        ? 85
        : 40
  } else if (match) {
    score = priority(match)
    section = 'result'
  } else if (/major/i.test(title)) {
    score = /夺冠|捧杯|总决赛冠军/.test(title) ? 100 : /淘汰赛|晋级|决赛/.test(title) ? 90 : 75
  } else if (/夺冠|总决赛|半决赛|官宣/.test(title)) score = 80
  if (
    section === 'news' &&
    /\d\s*[-–—:：比]\s*\d/.test(title) &&
    /横扫|击败|力克|晋级|逆转|战胜/.test(title)
  )
    section = 'result'
  const text = clip(title, 96) + (item.summary ? '：' + clip(item.summary, 60) : '')
  return [
    {
      keys,
      section,
      score,
      time: item.time,
      text,
      article: item,
      link: item.source === 'perfect' ? item.url : undefined,
    },
  ]
}

function similar(a: string, b: string) {
  if (a === b) return true
  if (!a.startsWith('title:') || !b.startsWith('title:')) return false
  const grams = (s: string) => new Set([...s.slice(6, -1)].map((_, i) => s.slice(6 + i, 8 + i)))
  const left = grams(a),
    right = grams(b)
  if (Math.min(left.size, right.size) < 8) return false
  const overlap = [...left].filter(pair => right.has(pair)).length
  return (2 * overlap) / (left.size + right.size) >= 0.84
}

export async function composeBulletin(input: {
  stories: Story[]
  fixtures: ProFixture[]
  history: string[]
  now: number
  slot: Slot
  origin: string
  links: boolean
  editor: NewsEditor | null
}) {
  const { stories, fixtures, history, now, slot, origin, links, editor } = input
  const policy = slots[slot]
  const candidates = [
    ...fixturesForSlot(fixtures, now, slot),
    ...stories
      .filter(item => item.time > now - 86400000 && item.time <= now)
      .flatMap(item => articleCandidate(item, fixtures)),
  ]
    .filter(item => item.score >= policy.min)
    .sort(
      (a, b) =>
        b.score - a.score ||
        (a.section === 'preview' && b.section === 'preview' ? a.time - b.time : b.time - a.time),
    )
  const chosen: Candidate[] = []
  const seen = new Set(history)
  for (const item of candidates) {
    if (
      item.keys.some(
        key =>
          seen.has(key) ||
          (key.startsWith('title:') && [...seen].some(other => similar(key, other))),
      )
    )
      continue
    if (
      ['preview', 'transfer', 'interview'].includes(item.section) &&
      chosen.some(row => row.section === item.section)
    )
      continue
    chosen.push(item)
    item.keys.forEach(key => seen.add(key))
    if (chosen.length === policy.limit) break
  }
  if (!chosen.length) return null
  const groups = new Map<string, string[]>()
  for (const item of chosen) {
    let text = item.text
    if (editor && item.article && item.section === 'news') {
      const { title, summary, source } = item.article
      try {
        const edited = (await editor({ title, summary, source })).trim()
        if (edited) text = clip(edited, 100)
      } catch {
        console.warn('[cs2-news] editor unavailable')
      }
    }
    if (links && item.link) text += '\n' + item.link
    const heading = sections[item.section]
    groups.set(heading, [...(groups.get(heading) ?? []), text])
  }
  const lines = [
    policy.name + ' · ' + siteDayKey(now)!.slice(5).replace('-', '月') + '日',
    ...[...groups].map(([name, items]) => [name, ...items].join('\n')),
  ]
  if (
    chosen.some(row => row.section === 'preview' || row.keys.some(key => key.startsWith('result:')))
  )
    lines.push('完整赛程 ' + origin + '/pro-matches')
  return { content: lines.join('\n\n'), keys: chosen.flatMap(item => item.keys) }
}
