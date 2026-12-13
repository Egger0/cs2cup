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

export interface Candidate {
  keys: string[]
  section: 'result' | 'live' | 'preview' | 'news' | 'transfer' | 'official' | 'award'
  event?: string
  score: number
  time: number
  text: string
  article?: Story
}

export const normalized = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replaceAll('natusvincere', 'navi')
    .replaceAll('g2esports', 'g2')
    .replaceAll('小蜜蜂', 'vitality')

export function concise(value: string) {
  const text = value
    .replace(/^(?:创造历史|重磅|官宣|最新消息|快讯)[！!：:]\s*/, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
  const chars = [...text]
  if (chars.length <= 32) return text
  const clauses = text.split(/[！!。；？]/u).filter(Boolean)
  const lead = clauses.find(
    line =>
      [...line].length <= 32 && /宣布|确认|调整|修复|夺冠|晋级|击败|更新|签约|公布|加入/.test(line),
  )
  return lead ?? (chars.length <= 40 ? text : '')
}

const noise =
  /集锦|合集|趣味|官推更新账号|或将|有望|有可能|疑似|可能成为|传出|有意签约|盘点|图集|前瞻|赛前预测|抽奖|开箱|福利码|优惠券|限时折扣|饰品交易|充值返利|扫码领取|群访|专访|采访|访谈|爆料|传闻|据传|网传|转会告吹|背景图|动态[：:]|祝贺|赛前预热|回顾|竞猜福利/
export function relevant(item: Story) {
  const title = item.title.trim()
  if (!normalized(title) || noise.test(title) || /[？?]$/.test(title)) return false
  if (
    item.source === 'perfect' &&
    /^(?!(?:Major|IEM|ESL|BLAST)[：:])[a-zA-Z0-9_-]{2,20}[：:]/.test(title)
  )
    return false
  return true
}

export function coversResult(title: string, match: ProFixture) {
  if (!match.score || match.status !== 'finished') return false
  const key = normalized(title)
  if (!match.teams.every(team => key.includes(normalized(team.name)))) return false
  const [a, b] = match.score
  const scores = [...title.matchAll(/(?<!\d)(\d{1,2})\s*[-–—:：比]\s*(\d{1,2})(?!\d)/g)]
  if (!scores.length) return /横扫|击败|力克|战胜|淘汰了|逆转/.test(title)
  return scores.some(
    ([, x, y]) => (Number(x) === a && Number(y) === b) || (Number(y) === a && Number(x) === b),
  )
}

export function storyKeys(item: Story) {
  const keys = [item.key]
  if (item.source !== 'valve') keys.push('title:' + normalized(item.title))
  if (item.event) keys.push(item.event)
  return keys
}

const han = /\p{Script=Han}/u
function updateText(item: Story) {
  const summary = item.summary
    ?.split(/[。；\n]/)
    .map(s => s.trim())
    .find(s => han.test(s) && /修复|调整|优化|新增|移除|开放|上线|改进|更新|降低|提高/.test(s))
  const generic = /^(?:《反恐精英》|CS2|反恐精英2?)\s*(?:版本)?更新(?:日志)?$/i
  const title = item.title.trim()
  if (summary && !summary.endsWith('…') && concise(summary)) return concise(summary)
  if (!han.test(title) || generic.test(title) || /决赛|赛程|观赛|对决|晋级|夺冠|捧杯/.test(title))
    return ''
  return concise(title)
}

export function articleCandidate(item: Story): Candidate[] {
  const title = item.title.trim()
  let section: Candidate['section'] = 'news'
  let score = 60
  let text = concise(title)
  if (item.source === 'valve') {
    section = 'official'
    text = updateText(item)
    score = /重大更新|大版本|全新赛季|新武器|新玩法|大型更新/.test(title + text)
      ? 100
      : /公告|重大|规则调整|反作弊/.test(title + text)
        ? 95
        : 70
  } else if (item.source === 'cito' || /转会|离队|加盟|签约/.test(title)) {
    section = 'transfer'
    if (
      !/vitality|navi|spirit|faze|falcons|mouz|g2|liquid|furia|mongolz|tyloo|astralis|天禄/i.test(
        normalized(title),
      )
    )
      return []
    score = 85
    text = concise(title.replace(/ 从 (.+) 转会至 /, '：$1 → ').replace(' 加入 ', ' → '))
  } else if (
    /MVP|夺冠|捧杯|夺得.+冠军|晋级|出局|官宣|公布|确认|宣布|截止日期|赛制调整|冠军出炉/i.test(title)
  ) {
    score = /MVP|夺冠|夺得.+冠军/i.test(title) ? 90 : 80
  } else if (
    /纪录|历史|首次|首位|第二位|入围|数据出炉|赛程|排名|战绩|赛制|规则|更新|补丁|修复|禁赛|退役|复出|重返|续约|解散|首发|替补|任命|回归/.test(
      title,
    )
  ) {
    score = 65
  } else return []
  if (!text || (!han.test(text) && section !== 'transfer')) return []
  return [{ keys: storyKeys(item), score, section, time: item.time, text, article: item }]
}
