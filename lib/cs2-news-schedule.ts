import { cs2BulletinHighlights, listCs2News, syncCs2News, type Cs2News } from './cs2-news.ts'
import type { IdentityDatabase } from './identity/internal/contracts.ts'
import { listProFixtures } from './pro-fixtures.ts'
import { resolveSiteOrigin } from './site-config.ts'

const reason = (error: unknown) => (error instanceof Error ? error.message : 'unknown')

export async function refreshCs2News(database: IdentityDatabase, now: number) {
  try {
    console.log(
      '[cs2-news] sync',
      await syncCs2News(database, (input, init) => fetch(input, init), now),
    )
  } catch (error) {
    console.error('[cs2-news] sync failed', reason(error))
  }
}

interface Transfer {
  transferKey: string
  playerName: string
  transferDate: string
  status: string
  fromTeamName: string
  toTeamName: string
  fromTeamIsNoTeam: boolean
  toTeamIsNoTeam: boolean
}

async function recentTransfers(
  key: string | undefined,
  now: number,
  since: number,
): Promise<Transfer[]> {
  if (!key) return []
  const url = new URL('https://api.citoapi.com/api/v1/cs2/transfers/recent')
  url.searchParams.set('after', new Date(since).toISOString())
  url.searchParams.set('limit', '10')
  const response = await fetch(url, {
    headers: { 'x-api-key': key, Accept: 'application/json' },
    redirect: 'manual',
    signal: AbortSignal.timeout(5000),
  })
  if (!response.ok) return []
  const body = (await response.json()) as { success: boolean; data?: { transfers: Transfer[] } }
  if (!body.success || !Array.isArray(body.data?.transfers)) return []
  return body.data.transfers.filter(row => {
    const time = Date.parse(row.transferDate)
    return time > since && time <= now
  })
}

function transferHeadline(transfers: Transfer[], teams: Set<string>) {
  for (const row of transfers) {
    const player = typeof row.playerName === 'string' ? row.playerName.trim() : ''
    const from =
      !row.fromTeamIsNoTeam && typeof row.fromTeamName === 'string' ? row.fromTeamName.trim() : ''
    const to =
      !row.toTeamIsNoTeam && typeof row.toTeamName === 'string' ? row.toTeamName.trim() : ''
    if (!player || !row.transferKey || from === to) continue
    if (!teams.has(from.toLowerCase()) && !teams.has(to.toLowerCase())) continue
    if (row.status === 'left' && from && row.toTeamIsNoTeam) return `Cito｜${player} 离开 ${from}`
    if (row.status === 'joined' && to) return `Cito｜${player} 加入 ${to}`
    if (row.status === 'transferred' && from && to) return `Cito｜${player} 从 ${from} 转会至 ${to}`
  }
  return null
}

export async function recentPerfectWorldNews(now: number, since: number): Promise<Cs2News[]> {
  const response = await fetch(
    'https://appengine.wmpvp.com/steamcn/community/homepage/getHomeInformation?gameTypeStr=2&pageNum=1&pageSize=20',
    {
      headers: { Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    },
  )
  if (!response.ok) return []
  const payload = (await response.json()) as {
    code: number
    result?: { news?: { newsId: number; title: string; publishTime: number } }[]
  }
  if (payload.code !== 1 || !Array.isArray(payload.result)) return []

  return payload.result
    .flatMap(row => {
      const news = row?.news
      if (!news || !Number.isSafeInteger(news.newsId) || news.newsId <= 0) return []
      const { newsId, title, publishTime } = news
      if (
        typeof title !== 'string' ||
        !title.trim() ||
        typeof publishTime !== 'number' ||
        !Number.isFinite(publishTime) ||
        publishTime <= since ||
        publishTime > now
      )
        return []
      return [
        {
          id: String(newsId),
          title: title.replace(/\s+/g, ' ').trim(),
          url: `https://news.wmpvp.com/news.html?id=${newsId}&gameTypeStr=2`,
          publishedAt: publishTime,
          summary: '',
        },
      ]
    })
    .sort((a, b) => b.publishedAt - a.publishedAt)
}

export async function cs2Bulletin(
  database: IdentityDatabase,
  {
    siteUrl,
    now,
    since,
    citoKey,
    includePerfectLinks,
  }: {
    siteUrl: string | undefined
    now: number
    since: number
    citoKey: string | undefined
    includePerfectLinks: boolean
  },
) {
  const [, transfers, perfectNews] = await Promise.all([
    refreshCs2News(database, now),
    recentTransfers(citoKey, now, since).catch(() => []),
    recentPerfectWorldNews(now, since).catch(() => []),
  ])
  try {
    const [{ fixtures }, news] = await Promise.all([
      listProFixtures(database, now),
      listCs2News(database, { now, days: (now - since) / 86_400_000 }),
    ])
    const results = fixtures.filter(match => {
      const startsAt = Date.parse(match.scheduled_at)
      return match.status === 'finished' && startsAt > since && startsAt <= now
    })
    const teams = new Set(
      fixtures.flatMap(match => match.teams.map(team => team.name.toLowerCase())),
    )
    const transfer = transferHeadline(transfers, teams)
    const headlines = cs2BulletinHighlights(
      { results, news: news.filter(item => item.publishedAt <= now) },
      transfer,
      perfectNews,
      includePerfectLinks,
    )
    if (!headlines.length) return null
    return [...headlines, `完整赛程和更新：${resolveSiteOrigin(siteUrl)}/pro-matches`].join('\n')
  } catch (error) {
    console.error('[cs2-news] brief failed', reason(error))
    return null
  }
}
