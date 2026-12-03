import { formatSiteTime, siteDayKey } from './datetime.ts'
import type { IdentityDatabase } from './identity/internal/contracts.ts'
import { proEventLabel, proStageLabel } from './pro-fixture-labels.ts'
import { listProFixtures, proTeamLogoHref, type ProFixture, type ProTeam } from './pro-fixtures.ts'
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
const escape = (value: string) => value.replace(/[&<>"]/g, character => entities[character]!)
const statusLabel = { upcoming: '未开赛', running: '进行中', finished: '已完赛' }
const score = (match: ProFixture) => match.score?.join(' : ') ?? 'vs'
let latestScreenshot: { key: string; image: ArrayBuffer } | undefined

function teamMarkup(team: ProTeam, base: string, side: 'left' | 'right') {
  const name = escape(team.name)
  const logo = proTeamLogoHref(team)
  return `<span class="team ${side}"><span class="logo">${logo ? `<img src="${base}${logo}" alt="" onerror="this.remove()">` : ''}</span><strong>${name}</strong></span>`
}

export function todayFixturesMarkup(
  fixtures: ProFixture[],
  day: string,
  syncedAt: number,
  base: string,
  font?: string,
) {
  const groups = new Map<string, string[]>()
  for (const match of fixtures) {
    const [a, b] = match.teams
    const event = `${proEventLabel(match.league, match.series)} · ${proStageLabel(match.tournament)}`
    const rows = groups.get(event) ?? []
    rows.push(`<div class="match">
      <div class="kickoff"><time>${formatSiteTime(match.scheduled_at)}</time><span class="${match.status}">${statusLabel[match.status]}</span></div>
      ${teamMarkup(a, base, 'left')}
      <div class="result"><b>${score(match)}</b><small>BO${match.best_of}</small></div>
      ${teamMarkup(b, base, 'right')}
    </div>`)
    groups.set(event, rows)
  }
  const sections = [...groups].map(
    ([event, rows]) => `<section><h2>${escape(event)}</h2>${rows.join('')}</section>`,
  )
  return `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>CS2 今日职业赛程</title>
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
.match+.match{border-top:1px solid #e9e4da}
.kickoff{display:grid;gap:3px;border-right:1px solid #e4dfd5;padding-right:7px}
.kickoff time{font-weight:800;font-variant-numeric:tabular-nums}
.kickoff span,.result small{color:#62635f;font-size:11px}
.kickoff .running{color:#a5221c;font-weight:800}
.team{display:flex;align-items:center;gap:6px;min-width:0}
.team.left{flex-direction:row-reverse;text-align:right}
.team strong{font-size:15px;line-height:1.2;overflow-wrap:anywhere}
.logo{display:grid;place-items:center;width:30px;height:30px;flex:0 0 30px}
.logo:empty{display:none}
.logo img{width:100%;height:100%;object-fit:contain}
.result{display:grid;justify-items:center;gap:1px;white-space:nowrap;font-variant-numeric:tabular-nums}
.result b{font-size:17px;line-height:1.15}
footer{display:flex;justify-content:space-between;gap:8px;color:#62635f;margin:12px 2px 0;font-size:12px}
</style>
<main>
  <header><small>宁波理工电竞社</small><h1>CS2 今日职业赛程</h1>
    <div><small>${escape(day)} · 北京时间</small><small>S 级 · ${fixtures.length} 场</small></div></header>
  ${sections.join('')}
  <footer><span>数据来源 PandaScore</span><span>更新于 ${formatSiteTime(syncedAt)}</span></footer>
</main>
</html>`
}

export async function todayProMatchCard(
  database: IdentityDatabase,
  browser: ProMatchScreenshotBrowser | undefined,
  assets: { fetch(request: Request): Promise<Response> } | undefined,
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
  let image: ArrayBuffer | undefined
  if (browser) {
    try {
      const key = `${day}:${syncedAt}`
      if (latestScreenshot?.key !== key) {
        const asset = await assets?.fetch(new Request(`${base}/fonts/noto-serif-sc-display.woff2`))
        const font = asset?.ok
          ? Buffer.from(await asset.arrayBuffer()).toString('base64')
          : undefined
        const screenshot = await browser.quickAction('screenshot', {
          html: todayFixturesMarkup(today, day, syncedAt, base, font),
          viewport: { width: 560, height: 320, deviceScaleFactor: 1.5 },
          screenshotOptions: { fullPage: true },
          gotoOptions: { waitUntil: 'networkidle0', timeout: 8000 },
        })
        if (!screenshot.ok || !screenshot.headers.get('content-type')?.startsWith('image/png')) {
          throw new Error(`Browser screenshot failed with HTTP ${screenshot.status}`)
        }
        const png = await screenshot.arrayBuffer()
        if (png.byteLength > 3_500_000) throw new Error('Match screenshot exceeds QQ upload limit')
        latestScreenshot = { key, image: png }
      }
      image = latestScreenshot.image
    } catch (error) {
      console.warn('[qq-bot] daily match screenshot unavailable', error)
    }
  }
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

export async function sendTodayProMatches(
  config: QqBotApiConfig,
  message: QqGroupMessage,
  database: IdentityDatabase,
  browser: ProMatchScreenshotBrowser | undefined,
  assets: { fetch(request: Request): Promise<Response> } | undefined,
) {
  const result = await todayProMatchCard(database, browser, assets)
  if (typeof result === 'string') return sendQqGroupQuery(config, message, result)
  return sendQqGroupPng(config, message, result)
}
