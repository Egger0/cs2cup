import {
  eventKeys,
  articleId,
  canonicalTeams,
  eventAliases,
  signingKeys,
} from './cs2-news-events.ts'
import type { ProFixture } from './pro-fixtures.ts'

export interface Story {
  key: string
  time: number
  title: string
  source: 'perfect' | 'valve' | 'cito' | 'muse'
  section?: 'news' | 'transfer' | 'roster' | 'interview' | 'update'
  edition?: { time: number; order: number }
  credibility?: 'official' | 'reported' | 'rumor'
  summary?: string
  imageUrl?: string
  imageKey?: string
  url?: string
  event?: string
}

export const isArticleSource = (source: Story['source']) =>
  source === 'perfect' || source === 'muse'

export interface Candidate {
  keys: string[]
  section:
    | 'result'
    | 'live'
    | 'preview'
    | 'news'
    | 'transfer'
    | 'official'
    | 'update'
    | 'award'
    | 'interview'
    | 'rumor'
    | 'roster'
  event?: string
  score: number
  time: number
  text: string
  article?: Story
}

export const normalized = (s: string) =>
  canonicalTeams(
    s
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, ''),
  )

export function concise(value: string) {
  const text = value
    .replace(/^(?:创造历史|重磅|官宣|最新消息|快讯)[！!：:]\s*/, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
  const chars = [...text]
  if (chars.length <= 40) return text
  const clauses = text.split(/[！!。；？]/u).filter(Boolean)
  const lead = clauses.find(
    line =>
      [...line].length <= 32 && /宣布|确认|调整|修复|夺冠|晋级|击败|更新|签约|公布|加入/.test(line),
  )
  return lead ?? ''
}

const noise =
  /集锦|合集|趣味|官推更新账号|盘点|图集|前瞻|赛前预测|抽奖|开箱|福利码|优惠券|限时折扣|饰品交易|充值返利|扫码领取|转会告吹|背景图|动态[：:]|祝贺|赛前预热|回顾|竞猜福利/
const rumor = /或将|有望|有可能|疑似|可能成为|传出|有意签约|爆料|传闻|据传|网传/
const rosterRumor =
  /可能|据悉|消息人士|有意引进|正在接触|接近签约|接近加盟|或(?=加盟|签约|离队|加入|转会|调整阵容)|曝出|传言/
const lineup = /阵容|首发|替补|变阵|换人|下放|试训|租借|续约|解约|引援|更换指挥|更换教练/
const move = /离队|签约|加盟|转会|引入|引进|加入|离开|接触|接洽|招募|复出/

function rosterTopic(item: Story) {
  return (
    isArticleSource(item.source) &&
    (lineup.test(item.title) ||
      (move.test(item.title) && !/皮肤|地图池|新地图|新武器|游戏更新|新模式|饰品/.test(item.title)))
  )
}

export function relevant(item: Story) {
  const title = item.title.trim()
  return Boolean(normalized(title)) && !noise.test(title) && !/[？?]$/.test(title)
}

export function isRumor(item: Story) {
  const text = item.source === 'muse' ? item.title + ' ' + (item.summary ?? '') : item.title
  return (
    item.credibility === 'rumor' ||
    rumor.test(text) ||
    /尚未确认|未获证实|未经证实|未官宣|未证实/.test(text) ||
    (item.credibility === 'reported' &&
      rosterTopic(item) &&
      /接洽|(?:商谈|洽谈)(?:签约|转会|加盟)|转会谈判中/.test(item.title) &&
      !/官宣|正式(?:签约|加盟|加入)|已(?:签约|加盟|加入)/.test(item.title)) ||
    (rosterTopic(item) && rosterRumor.test(text))
  )
}

export function rumorKeys(item: Story) {
  return [
    'rumor:' + normalized(item.title),
    ...storyKeys(item)
      .filter(key => !key.startsWith('title:'))
      .map(key => 'unconfirmed:' + key),
  ]
}

export function rumorCandidate(item: Story): Candidate[] {
  const text = item.title.trim()
  if (
    item.source === 'muse' &&
    /官宣|正式签约|已确认|正式加入/.test(text) &&
    !/传闻|有望|或将|据传|疑似/.test(text)
  )
    return []
  if (!rosterTopic(item) || [...text].length > 58 || /https?:\/\//i.test(text)) return []
  return [
    {
      keys: rumorKeys(item),
      section: 'rumor',
      score: 80,
      time: item.time,
      text,
      article: item,
    },
  ]
}

function interviewTitle(title: string) {
  return title
    .trim()
    .replace(/^【[^】]{1,50}】\s*(?=[a-zA-Z0-9_.-]{2,24}(?:谈[^：:]{1,24})?[：:])/, '')
}

export function isInterview(item: Story) {
  if (!isArticleSource(item.source)) return false
  const title = interviewTitle(item.title)
  return (
    /群访|专访|采访|访谈/.test(item.title) ||
    /^(?!(?:Major|IEM|ESL|BLAST)[：:])[a-zA-Z0-9_.-]{2,24}(?:谈[^：:]{1,24})?[：:]/i.test(title)
  )
}

function interviewText(title: string) {
  const text = interviewTitle(title)
  const statement = text.replace(/^[^：:]+[：:]/, '').trim()
  if (
    !/阵容|指挥|转会|战术|训练|地图|选图|赛制|磨合|状态|职责|定位|角色|退役|休赛|生涯|复出|替补|首发|续约|离队|加入|执教|赛季|备战|打法|失利|晋级|复盘|夺得|夺冠|逆转|决赛|配合|变阵|换人|队内|回归|休息|理解比赛|比赛的全局/.test(
      statement,
    )
  )
    return ''
  if ([...statement].length < 6 || [...text].length > 58) return ''
  return text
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
  if (item.source !== 'valve') {
    const title = normalized(item.title)
    keys.push('title:' + title, ...eventKeys(title))
    const lead = item.title.split(/[，,。；;！!]/, 1)[0]!
    if (lead !== item.title && !/否认|辟谣|不实|未确认|告吹|取消/.test(item.title))
      keys.push(...signingKeys(normalized(lead)))
  }
  const id = articleId(item.url)
  if (id) keys.push(id)
  if (item.event) {
    const event = item.event.toLowerCase()
    keys.push(item.source === 'muse' ? 'event:' + event : item.event, ...eventAliases(event))
  }
  return [...new Set(keys)]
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

export function articleCandidate(item: Story, noon: boolean, edited: boolean): Candidate[] {
  const title = item.title.trim()
  let section: Candidate['section'] = 'news'
  let score = 60
  let text = concise(title)
  if (edited && item.section) {
    section = item.section
    score = 80
  } else if (isInterview(item)) {
    section = 'interview'
    score = 80
    text = interviewText(title)
  } else if (item.source === 'valve') {
    section = 'official'
    text = updateText(item)
    score = /重大更新|大版本|全新赛季|新武器|新玩法|大型更新/.test(title + text)
      ? 100
      : /公告|重大|规则调整|反作弊/.test(title + text)
        ? 95
        : 70
  } else if (noon && isArticleSource(item.source) && lineup.test(title)) {
    section = 'roster'
    score = 80
  } else if (item.source === 'cito' || /转会|离队|加盟|签约|(?:官宣|宣布).*加入/.test(title)) {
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
  } else if (
    isArticleSource(item.source) &&
    /\d\s*[-:：]\s*\d.{0,8}(?:胜|击败|横扫|力克)|(?:击败|横扫|力克|逆转).{0,24}\d\s*[-:：]\s*\d|年终评选|评选大会|评选结果|年度荣誉|新星|选手故事|社区之选|选手专栏|选手介绍|选手短介绍/.test(
      title,
    )
  ) {
    score = 60
  } else if (
    item.source === 'muse' &&
    (item.credibility === 'official' || item.credibility === 'reported') &&
    item.event &&
    item.summary &&
    /HLTV|TOP\s?20|TYLOO|天禄|LVG|Lynn Vision|RA战队|地图池|赛区|决赛|小组赛|选手|队长|教练|赛季|赛事|反作弊|训练|战术/i.test(
      title,
    ) &&
    !/今晚|今日|明日|昨天|预测|即将|将于|开赛|对阵|赛前|预告/.test(title)
  ) {
    score = noon ? 80 : 65
  } else return []
  if (
    !text &&
    item.source === 'muse' &&
    section === 'news' &&
    item.summary &&
    !/[？?]|https?:|传闻|据传|疑似/.test(item.summary)
  )
    text = concise(item.summary)
  if (!text || (!han.test(text) && section !== 'transfer')) return []
  return [{ keys: storyKeys(item), score, section, time: item.time, text, article: item }]
}
