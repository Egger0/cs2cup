import { articleId } from './cs2-news-events.ts'
import {
  normalized,
  isRumor,
  relevant,
  storyKeys,
  type Story,
  type Candidate,
} from './cs2-bulletin-stories.ts'

export function canAlert(item: Story) {
  if (item.source !== 'muse') return true
  if (item.credibility !== 'official' || !item.event || !item.summary || !item.url || isRumor(item))
    return false
  if (
    /否认|辟谣|尚未|并未|不实|可能|疑似|传言|未确认|据悉|消息人士|若|有待|预计|计划|有意|考虑|[？?]/.test(
      item.summary,
    )
  )
    return false
  const source = articleId(item.url)
  if (source?.startsWith('hltv:') || source?.startsWith('valve:') || source?.startsWith('perfect:'))
    return true
  return /^https:\/\/(?:www\.)?(?:counter-strike\.net|blast\.tv|pro\.eslgaming\.com|navi\.gg|vitality\.gg|g2esports\.com)\/[^?#]+/.test(
    item.url,
  )
}

export function groupReports(rows: Candidate[], reports: Story[]) {
  const aliases = new Map<string, Set<string>>()
  for (const item of reports) {
    const keys = storyKeys(item)
    const group = new Set(keys.flatMap(key => [...(aliases.get(key) ?? [key])]))
    for (const key of group) aliases.set(key, group)
  }
  for (const row of rows) {
    row.keys = [...new Set(row.keys.flatMap(key => [...(aliases.get(key) ?? [key])]))]
  }
}

export function supportingDetails(row: Candidate, sources: Story[]) {
  if (!['result', 'news', 'transfer', 'roster', 'official'].includes(row.section)) return
  for (const story of sources) {
    if (
      story.source !== 'muse' ||
      !story.summary ||
      !row.keys.includes(story.key) ||
      isRumor(story)
    )
      continue
    let detail = story.summary.split(/[。；！]/)[0]!.trim()
    const maps = detail.match(
      /(?:以|小分[为是]?|两图比分[为是]?)\s*(\d{1,2}[-:：]\d{1,2}(?:、\d{1,2}[-:：]\d{1,2}){1,4})(?:击败|战胜|力克|横扫|，)/,
    )
    if (maps && /[123]\s*[-:：]\s*[012]/.test(row.text)) {
      const next = detail.split('，').at(-1) ?? ''
      const consequence =
        next !== detail && /落入|跌入|止步|遭淘汰/.test(next) && !next.includes(maps[1]!)
          ? '，' + next
          : ''
      detail = '小分 ' + maps[1] + consequence
    }
    if ([...detail].length < 6 || [...detail].length > 68 || !/\p{Script=Han}/u.test(detail))
      continue
    if (
      !relevant({ ...story, title: detail }) ||
      /https?:|www\.|@|[<>？?]|…|扫码|链接|点击|进群|加群|私聊|推广|优惠|博彩|下注|充值|明日|今日|今晚|昨日|明天|昨天/i.test(
        detail,
      )
    )
      continue
    const summary = normalized(detail)
    const title = normalized(row.text)
    if (title.includes(summary) || summary.includes(title)) continue
    return detail
  }
  return undefined
}
