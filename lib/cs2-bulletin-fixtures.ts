import { formatSiteTime, siteDayKey } from './datetime.ts'
import { resultId } from './cs2-news-events.ts'
import { proEventLabel, proStageLabel } from './pro-fixture-labels.ts'
import type { ProFixture } from './pro-fixtures.ts'
import {
  normalized,
  coversResult,
  storyKeys,
  type Story,
  type Candidate,
} from './cs2-bulletin-stories.ts'

function stageName(match: ProFixture) {
  const raw = match.round ?? match.tournament
  if (/^(?:grand )?finals?$/i.test(raw))
    return /qualifier|group|stage|regional/i.test(match.tournament) ? '阶段决赛' : '决赛'
  if (/^(?:third place|3rd place|bronze match)(?: match)?$/i.test(raw)) return '季军赛'
  if (/^semi-?final/i.test(raw)) return '半决赛'
  if (/^quarter-?final/i.test(raw)) return '八强赛'
  if (/^upper bracket final/i.test(raw)) return '胜者组决赛'
  if (/^lower bracket final/i.test(raw)) return '败者组决赛'
  return proStageLabel(raw)
}

function resultPriority(stage: string, important: boolean, playoff: boolean) {
  if (stage === '决赛') return 110
  if (stage === '季军赛') return 99
  if (playoff) return important ? 91 : 85
  return important ? 80 : 70
}

function eventMention(title: string, event: string) {
  const name = normalized(event.replace(/\s*20\d\d$/, ''))
  return name.length >= 5 && normalized(title).includes(name)
}
const displayName = (name: string) =>
  name.replace(/^Natus Vincere$/i, 'NAVI').replace(/^G2 Esports$/i, 'G2')
const day = 86400000
const matchKey = (fixture: ProFixture) => 'result:' + fixture.external_id

function awards(event: string, stories: Story[], used: Set<string>) {
  const rows: Candidate[] = []
  for (const item of stories) {
    if (!eventMention(item.title, event) || used.has(item.key)) continue
    const player = item.title.match(
      /(?:^|[！!，,：:\s])([\w.-]{2,24})\s*(?:荣膺|当选|获评|获得|拿下)[^？?]*?MVP(?:$|[！!。])/i,
    )?.[1]
    if (!player || /有望|或将|可能|预测|提名|候选/.test(item.title)) continue
    used.add(item.key)
    rows.push({
      keys: [...storyKeys(item), 'mvp:' + normalized(event)],
      article: item,
      section: 'award',
      event,
      time: item.time,
      score: 93,
      text: 'MVP　' + player,
    })
  }
  return rows
}

export function fixtureCandidates(
  fixtures: ProFixture[],
  stories: Story[],
  now: number,
  slot: 'morning' | 'noon' | 'evening' | 'flash',
  syncedAt: number | null,
) {
  const today = siteDayKey(now)
  const tomorrow = siteDayKey(now + day)
  const used = new Set<string>()
  const rows: Candidate[] = []
  const events = new Set<string>()
  for (const match of fixtures) {
    const start = Date.parse(match.scheduled_at)
    const event = proEventLabel(match.league, match.series)
    const a = displayName(match.teams[0].name)
    const b = displayName(match.teams[1].name)
    const important = /\b(?:major|iem|blast)\b/i.test(event)
    let stage = stageName(match)
    const final = stage === '决赛'
    const playoff = final || /半决赛|季军赛|淘汰赛|八强赛/.test(stage)
    if (slot === 'flash' && (match.status !== 'finished' || !match.finishedAt || !final)) continue
    if (match.status === 'upcoming') {
      if (
        slot === 'noon' ||
        start <= now ||
        siteDayKey(start) !== (slot === 'evening' ? tomorrow : today)
      )
        continue
      const key = 'preview:' + match.external_id
      rows.push({
        keys: [key],
        event,
        time: start,
        section: 'preview',
        score: final ? 88 : important || playoff ? 78 : 72,
        text:
          formatSiteTime(start) +
          ' ' +
          a +
          ' vs ' +
          b +
          ' · ' +
          (final || stage === '季军赛' ? stage + ' ' : '') +
          'BO' +
          match.best_of,
      })
      continue
    }
    if (match.status === 'running') {
      if (
        slot === 'noon' ||
        !syncedAt ||
        now - syncedAt > 300000 ||
        syncedAt - now > 60000 ||
        start > now ||
        !match.score
      )
        continue
      const score = match.score.join(':')
      rows.push({
        keys: ['live:' + match.external_id + ':' + score],
        event,
        time: start,
        section: 'live',
        score: important || playoff ? 96 : 82,
        text: '进行中　' + a + ' ' + score + ' ' + b + ' · BO' + match.best_of,
      })
      continue
    }
    if (!match.score || match.score[0] === match.score[1]) continue
    const time = match.finishedAt ?? start
    const [x, y] = match.score
    const [winner, loser] = x > y ? ([a, b] as const) : ([b, a] as const)
    const matchesResult = (item: Story) => {
      const id = resultId(item.event)
      return item.time >= start && (id === undefined || id === match.external_id)
    }
    const reports = stories.filter(item => matchesResult(item) && coversResult(item.title, match))
    const winnerName = normalized(winner)
    const trophies = stories.filter(item => {
      if (
        !matchesResult(item) ||
        !eventMention(item.title, event) ||
        !/夺得.+冠军|夺冠|捧起.+冠军/.test(item.title)
      )
        return false
      const lead = normalized(item.title.split(/夺得|夺冠|捧起/)[0]!)
      return (
        lead.endsWith(winnerName) && !/有望|如果|能否|一旦|或将|预测|历史上|[？?]/.test(item.title)
      )
    })
    for (const item of reports) used.add(item.key)
    if (
      time > now ||
      !(
        slot === 'flash' ||
        siteDayKey(time) === today ||
        (slot === 'morning' && time > now - 12 * 3600000)
      )
    )
      continue
    events.add(event)
    if (stage === '淘汰赛' && reports.some(item => /季军赛|拿下季军|获得季军/.test(item.title)))
      stage = '季军赛'
    if (stage === '淘汰赛' && trophies.length && match.best_of === 5) stage = '决赛'
    const champion = stage === '决赛'
    if (champion) for (const item of trophies) used.add(item.key)
    if (slot === 'noon') continue
    const label = champion ? '🥇 决赛' : stage === '季军赛' ? '🥉 季军赛' : stage
    const result = winner + ' ' + Math.max(x, y) + ':' + Math.min(x, y) + ' ' + loser
    const advancement =
      champion || stage === '季军赛'
        ? undefined
        : reports
            .map(
              item => item.title.match(/晋级(?:总决赛|半决赛|决赛|四强|八强|淘汰赛|下一轮)/)?.[0],
            )
            .find(Boolean)
    const outcome = advancement
      ? ' · ' + winner + advancement
      : reports.some(item => /淘汰出局|止步|遭淘汰/.test(item.title)) &&
          !champion &&
          stage !== '季军赛'
        ? ' · ' + loser + ' 出局'
        : ''
    const series = /major|iem|blast/.exec(normalized(event))?.[0]
    const titleKeys = champion && series ? ['champion:' + series + ':' + winnerName] : []
    const shown = champion ? [...reports, ...trophies] : reports
    rows.push({
      keys: [matchKey(match), ...titleKeys, ...new Set(shown.flatMap(storyKeys))],
      article: shown.find(item => item.imageUrl || item.url),
      section: 'result',
      event,
      score: resultPriority(stage, important, playoff),
      time,
      text: (siteDayKey(time) === today ? '' : '昨晚 ') + label + '　' + result + outcome,
    })
  }
  for (const event of events) rows.push(...awards(event, stories, used))
  return { rows, used }
}
