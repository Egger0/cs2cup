import { formatSiteCompactDateTime, formatSiteTime, siteDayKey } from './datetime.ts'
import type { IdentityDatabase } from './identity/internal/contracts.ts'
import { proEventLabel, proStageLabel } from './pro-fixture-labels.ts'
import { listProFixtures, proFixtureTeamLogos, proTeamLogoHref } from './pro-fixtures.ts'
import type { ProFixture, ProTeam } from './pro-fixtures.ts'
import { formatProOdds, openQqProStardustMatches } from './pro-stardust.ts'
import type { QqGroupMessage } from './qq-bot.ts'
import { sendQqGroupPng, sendQqGroupQuery, type QqBotApiConfig } from './qq-bot-api.ts'
import { resolveSiteOrigin } from './site-config.ts'

export interface ProMatchScreenshotBrowser {
  quickAction(
    action: 'screenshot',
    options: {
      html: string
      viewport: { width: number; height: number; deviceScaleFactor: number }
      screenshotOptions: { fullPage: boolean }
      gotoOptions: { waitUntil: 'networkidle0'; timeout: number }
    },
  ): Promise<Response>
}

const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
export const escapeCardText = (value: string) =>
  value.replace(/[&<>"]/g, character => entities[character]!)
const escape = escapeCardText
const statusLabel = { upcoming: '未开赛', running: '进行中', finished: '已完赛' }
const score = (match: ProFixture) => match.score?.join(' : ') ?? 'vs'
type ScreenshotKind = 'today' | 'stardust' | 'accuracy'
const latestScreenshots = new Map<ScreenshotKind, { key: string; image: ArrayBuffer }>()

function teamMarkup(
  team: { name: string; logo: string | null; odds?: number },
  base: string,
  side: 'left' | 'right',
  option?: 'A' | 'B',
) {
  return `<span class="team ${side}"><span class="logo">${team.logo ? `<img src="${base}${team.logo}" alt="" onerror="this.remove()">` : ''}</span><span class="team-name">${option ? `<small>${option} 队${team.odds === undefined ? '' : ` · ${formatProOdds(team.odds)} 倍`}</small>` : ''}<strong>${escape(team.name)}</strong></span></span>`
}

const cardTeam = (team: ProTeam) => ({ name: team.name, logo: proTeamLogoHref(team) })
const fixtureEvent = (match: ProFixture) =>
  `${proEventLabel(match.league, match.series)} · ${proStageLabel(match.tournament)}`

interface FixtureCardRow {
  event: string
  time: string | null
  status: string
  statusClass?: ProFixture['status']
  teams: [Parameters<typeof teamMarkup>[0], Parameters<typeof teamMarkup>[0]]
  label: string
  bestOf: number
}

function fixtureCardMarkup(
  rows: FixtureCardRow[],
  card: {
    title: string
    dateLabel: string
    summary: string
    footer: [string, string]
    showPickOptions?: boolean
  },
  base: string,
  font?: string,
) {
  const groups = new Map<string, string[]>()
  for (const match of rows) {
    const [a, b] = match.teams
    const section = groups.get(match.event) ?? []
    section.push(`<div class="match${card.showPickOptions ? ' pick' : ''}">
      <div class="kickoff"><time>${escape(match.time ?? '')}</time><span${match.statusClass ? ` class="${match.statusClass}"` : ''}>${escape(match.status)}</span></div>
      ${teamMarkup(a, base, 'left', card.showPickOptions ? 'A' : undefined)}
      <div class="result"><b>${escape(match.label)}</b><small>BO${match.bestOf}</small></div>
      ${teamMarkup(b, base, 'right', card.showPickOptions ? 'B' : undefined)}
    </div>`)
    groups.set(match.event, section)
  }
  const sections = [...groups].map(
    ([event, rows]) => `<section><h2>${escape(event)}</h2>${rows.join('')}</section>`,
  )
  return `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(card.title)}</title>
<style>
${font ? `@font-face{font-family:Club;src:url("data:font/woff2;base64,${font}") format("woff2");font-weight:800}` : ''}
*{box-sizing:border-box}
html,body{margin:0;background:#f1efe8;color:#171918}
body{font:15px/1.4 system-ui,"Noto Sans CJK SC","Microsoft YaHei",Club,sans-serif;padding:20px}
header{background:#191c1b;color:#fff;padding:14px 18px;border-radius:14px;border-top:4px solid #c33229}
h1{font:800 29px/1.15 Club,system-ui,sans-serif;margin:4px 0 8px}
header small{color:#ddd9cc;font-weight:700}
header div{display:flex;justify-content:space-between;gap:12px}
section{background:#fffdf7;border:1px solid #dcd7cb;border-radius:12px;margin-top:10px;overflow:hidden}
h2{margin:0;background:#eee7dc;border-bottom:1px solid #dcd7cb;padding:8px 12px;color:#633b31;font-weight:750;font-size:14px;overflow-wrap:anywhere}
.match{display:grid;grid-template-columns:60px minmax(0,1fr) 56px minmax(0,1fr);gap:8px;align-items:center;min-height:60px;padding:8px 12px}
.match.pick{grid-template-columns:74px minmax(0,1fr) 88px minmax(0,1fr)}
.match+.match{border-top:1px solid #e9e4da}
.kickoff{display:grid;gap:3px;border-right:1px solid #e4dfd5;padding-right:7px}
.kickoff time{font-weight:800;font-variant-numeric:tabular-nums}
.kickoff span,.result small{color:#62635f;font-size:11px}
.kickoff .running{color:#a5221c;font-weight:800}
.team{display:flex;align-items:center;gap:6px;min-width:0}
.team.left{flex-direction:row-reverse;text-align:right}
.team-name{display:grid;min-width:0}
.team-name small{color:#633b31;font-size:11px;font-weight:750}
.team strong{font-size:15px;line-height:1.2;overflow-wrap:anywhere}
.logo{display:grid;place-items:center;width:30px;height:30px;flex:0 0 30px}
.logo:empty{display:none}
.logo img{width:100%;height:100%;object-fit:contain}
.result{display:grid;justify-items:center;gap:1px;white-space:nowrap;font-variant-numeric:tabular-nums}
.result b{font-size:17px;line-height:1.15}
.pick .result b{font-size:14px}
footer{display:flex;justify-content:space-between;gap:8px;color:#62635f;margin:12px 2px 0;font-size:12px}
</style>
<main>
  <header><small>宁波理工电竞社</small><h1>${escape(card.title)}</h1>
    <div><small>${escape(card.dateLabel)}</small><small>${escape(card.summary)}</small></div></header>
  ${sections.join('')}
  <footer><span>${escape(card.footer[0])}</span><span>${escape(card.footer[1])}</span></footer>
</main>
</html>`
}

export function todayFixturesMarkup(
  fixtures: ProFixture[],
  day: string,
  syncedAt: number,
  base: string,
  font?: string,
) {
  return fixtureCardMarkup(
    fixtures.map(match => ({
      event: fixtureEvent(match),
      time: formatSiteTime(match.scheduled_at),
      status: statusLabel[match.status],
      statusClass: match.status,
      teams: [cardTeam(match.teams[0]), cardTeam(match.teams[1])],
      label: score(match),
      bestOf: match.best_of,
    })),
    {
      title: 'CS2 今日职业赛程',
      dateLabel: `${day} · 北京时间`,
      summary: `S 级 · ${fixtures.length} 场`,
      footer: ['数据来源 PandaScore', `更新于 ${formatSiteTime(syncedAt)}`],
    },
    base,
    font,
  )
}

export type CardAssets = { fetch(request: Request): Promise<Response> }

export async function cardScreenshot(
  browser: ProMatchScreenshotBrowser | undefined,
  assets: CardAssets | undefined,
  base: string,
  kind: ScreenshotKind,
  key: string,
  markup: (font?: string) => string | Promise<string>,
) {
  if (!browser) return
  const cached = latestScreenshots.get(kind)
  if (cached?.key === key) return cached.image
  try {
    const asset = await assets?.fetch(new Request(`${base}/fonts/noto-serif-sc-display.woff2`))
    const font = asset?.ok ? Buffer.from(await asset.arrayBuffer()).toString('base64') : undefined
    const screenshot = await browser.quickAction('screenshot', {
      html: await markup(font),
      viewport: { width: 560, height: 320, deviceScaleFactor: 1.5 },
      screenshotOptions: { fullPage: true },
      gotoOptions: { waitUntil: 'networkidle0', timeout: 8000 },
    })
    if (!screenshot.ok || !screenshot.headers.get('content-type')?.startsWith('image/png')) {
      throw new Error(`Browser screenshot failed with HTTP ${screenshot.status}`)
    }
    const image = await screenshot.arrayBuffer()
    if (image.byteLength > 3_500_000) throw new Error('Match screenshot exceeds QQ upload limit')
    latestScreenshots.set(kind, { key, image })
    return image
  } catch (error) {
    console.warn(`[qq-bot] ${kind} match screenshot unavailable`, error)
    return undefined
  }
}

export async function todayProMatchCard(
  database: IdentityDatabase,
  browser: ProMatchScreenshotBrowser | undefined,
  assets: CardAssets | undefined,
  now = Date.now(),
) {
  const day = siteDayKey(now) ?? ''
  const { fixtures, syncedAt } = await listProFixtures(database, now)
  const today = fixtures.filter(match => siteDayKey(match.scheduled_at) === day)
  if (syncedAt === null || !today.length) {
    return syncedAt === null
      ? '职业赛程正在等待首次同步。'
      : `今天（${day}）暂无已确认的 S 级职业赛。`
  }
  const base = resolveSiteOrigin()
  const image = await cardScreenshot(browser, assets, base, 'today', `${day}:${syncedAt}`, font =>
    todayFixturesMarkup(today, day, syncedAt, base, font),
  )
  return (
    image ??
    [
      `今日 S 级职业赛（北京时间） · ${today.length} 场`,
      ...today
        .slice(0, 8)
        .map(
          match =>
            `${formatSiteTime(match.scheduled_at)} ${match.teams[0].name} ${score(match)} ${match.teams[1].name} · ${statusLabel[match.status]}`,
        ),
      ...(today.length > 8 ? [`${base}/pro-matches?date=${day}`] : []),
    ].join('\n')
  )
}

export async function proStardustMatchCard(
  database: IdentityDatabase,
  browser: ProMatchScreenshotBrowser | undefined,
  assets: CardAssets | undefined,
  now = Date.now(),
) {
  const pageSize = 5
  const openMatches = await openQqProStardustMatches(database, now, pageSize + 1)
  const matches = openMatches.slice(0, pageSize)
  const first = matches[0]
  if (!first) return '暂时没有开放星尘竞猜的职业赛。'

  const base = resolveSiteOrigin()
  const hasMore = openMatches.length > pageSize
  const example = `示例 /星尘竞猜 ${first.id} A 50`
  const payout = 'Pinnacle 赛前赔率 · 提交时锁定'
  if (browser) {
    const { fixtures, syncedAt } = await listProFixtures(database, now)
    const byId = new Map(fixtures.map(fixture => [fixture.external_id, fixture]))
    const logos = proFixtureTeamLogos(fixtures)
    const rows = matches.map<FixtureCardRow>(match => {
      const fixture = match.pandaId === null ? undefined : byId.get(match.pandaId)
      const logo = (id: string) => (match.pandaId === null ? null : (logos.get(id) ?? null))
      return {
        event: fixture ? fixtureEvent(fixture) : match.event,
        time: formatSiteCompactDateTime(match.closesAt),
        status: '可竞猜',
        teams: [
          { name: match.teamA, logo: logo(match.teamAId), odds: match.oddsA },
          { name: match.teamB, logo: logo(match.teamBId), odds: match.oddsB },
        ],
        label: `#${match.id}`,
        bestOf: match.bestOf,
      }
    })
    const image = await cardScreenshot(
      browser,
      assets,
      base,
      'stardust',
      JSON.stringify([syncedAt, rows, hasMore]),
      font =>
        fixtureCardMarkup(
          rows,
          {
            title: '职业赛星尘竞猜',
            dateLabel: '截止时间 · 北京时间',
            summary: hasMore ? '最近 5 场 · 更多见官网' : `可竞猜 · ${rows.length} 场`,
            footer: [example, payout],
            showPickOptions: true,
          },
          base,
          font,
        ),
    )
    if (image) return image
  }

  return [
    '职业赛星尘竞猜 · 北京时间',
    ...matches.map(
      match =>
        `#${match.id} A ${match.teamA} ${formatProOdds(match.oddsA)} 倍 vs B ${match.teamB} ${formatProOdds(match.oddsB)} 倍 · ${formatSiteCompactDateTime(match.closesAt)}`,
    ),
    `${example}。${payout}。`,
    ...(hasMore ? [`更多场次 ${base}/pro-matches/picks`] : []),
  ].join('\n')
}

export async function sendQqProMatchCard(
  config: QqBotApiConfig,
  message: QqGroupMessage,
  database: IdentityDatabase,
  browser: ProMatchScreenshotBrowser | undefined,
  assets: CardAssets | undefined,
  kind: 'today' | 'stardust',
) {
  const buildCard = kind === 'today' ? todayProMatchCard : proStardustMatchCard
  const card = await buildCard(database, browser, assets)
  if (typeof card === 'string') return sendQqGroupQuery(config, message, card)
  return sendQqGroupPng(
    config,
    message,
    card,
    kind === 'stardust' ? 'cs2-stardust-picks.png' : undefined,
  )
}
