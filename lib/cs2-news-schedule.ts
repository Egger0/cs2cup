import { newsImageUrl } from './cs2-news-images.ts'
import { syncCs2News, type Cs2News } from './cs2-news.ts'
import type { IdentityDatabase } from './identity/internal/contracts.ts'
import { listProFixtures } from './pro-fixtures.ts'
import { type Story, normalized } from './cs2-bulletin-stories.ts'

const reason = (error: unknown) => (error instanceof Error ? error.message : 'unknown')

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

async function recentTransfers(key: string, now: number, since: number): Promise<Transfer[]> {
  const url = new URL('https://api.citoapi.com/api/v1/cs2/transfers/recent')
  url.searchParams.set('after', new Date(since).toISOString())
  url.searchParams.set('limit', '10')
  const response = await fetch(url, {
    headers: { 'x-api-key': key, Accept: 'application/json' },
    redirect: 'manual',
    signal: AbortSignal.timeout(5000),
  })
  if (!response.ok) throw new Error('HTTP ' + response.status)
  const body = (await response.json()) as { success: boolean; data?: { transfers: Transfer[] } }
  if (!body.success || !Array.isArray(body.data?.transfers)) throw new Error('invalid transfers')
  return body.data.transfers.filter(row => {
    const time = Date.parse(row.transferDate)
    return time > since && time <= now
  })
}

function transferHeadline(row: Transfer, teams: Set<string>) {
  const player = typeof row.playerName === 'string' ? row.playerName.trim() : ''
  const from =
    !row.fromTeamIsNoTeam && typeof row.fromTeamName === 'string' ? row.fromTeamName.trim() : ''
  const to = !row.toTeamIsNoTeam && typeof row.toTeamName === 'string' ? row.toTeamName.trim() : ''
  if (!player || !row.transferKey || from === to) return null
  if (!teams.has(normalized(from)) && !teams.has(normalized(to))) return null
  if (row.status === 'left' && from && row.toTeamIsNoTeam) return `${player} 离开 ${from}`
  if (row.status === 'joined' && to) return `${player} 加入 ${to}`
  if (row.status === 'transferred' && from && to) return `${player} 从 ${from} 转会至 ${to}`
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
  if (!response.ok) throw new Error('HTTP ' + response.status)
  const payload = (await response.json()) as {
    code: number
    result?: {
      news?: {
        newsId: number
        title: string
        publishTime: number
        thumbnail?: string
        summary?: string
      }
    }[]
  }
  if (payload.code !== 1 || !Array.isArray(payload.result)) throw new Error('invalid news')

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
          summary: typeof news.summary === 'string' ? news.summary.slice(0, 300) : '',
          imageUrl: newsImageUrl(news.thumbnail),
        },
      ]
    })
    .sort((a, b) => b.publishedAt - a.publishedAt)
}

async function collect(database: IdentityDatabase, source: string, load: () => Promise<Story[]>) {
  try {
    const items = await load()
    if (items.length)
      await database.batch(
        items.map(item =>
          database
            .prepare(
              'INSERT INTO cs2_bulletin_item(item_key,published_at,payload) VALUES(?,?,?) ON CONFLICT(item_key) DO UPDATE SET payload=excluded.payload,published_at=excluded.published_at WHERE payload<>excluded.payload',
            )
            .bind(item.key, item.time, JSON.stringify(item)),
        ),
      )
    console.info('[cs2-news] collected', { source, count: items.length })
  } catch (error) {
    console.error('[cs2-news] collection failed', source, reason(error))
  }
}

export async function collectCs2News(
  database: IdentityDatabase,
  now: number,
  key: string | undefined,
) {
  const since = now - 86400000
  const date = new Date(now)
  const jobs: Promise<unknown>[] = [
    collect(database, 'perfect', async () =>
      (await recentPerfectWorldNews(now, since)).map(item => ({
        key: 'perfect:' + item.id,
        title: item.title,
        time: item.publishedAt,
        url: item.url,
        summary: item.summary,
        imageUrl: item.imageUrl ?? undefined,
        source: 'perfect',
      })),
    ),
  ]
  if (date.getUTCMinutes() % 10 === 5) {
    jobs.push(
      syncCs2News(database, (input, init) => fetch(input, init), now)
        .then(result => console.info('[cs2-news] steam', result))
        .catch(error => console.error('[cs2-news] steam failed', reason(error))),
    )
  }
  if (date.getUTCMinutes() === 55) {
    jobs.push(
      database
        .prepare('DELETE FROM cs2_bulletin_item WHERE published_at <= ?')
        .bind(since - 86400000)
        .run(),
      database
        .prepare(
          'UPDATE qq_bot_delivery_log SET bulletin_keys=NULL WHERE bulletin_at <= ? AND bulletin_keys IS NOT NULL',
        )
        .bind(now - 7 * 86400000)
        .run(),
    )
    if (key && date.getUTCHours() % 2 === 0)
      jobs.push(
        collect(database, 'cito', async () => {
          const { fixtures } = await listProFixtures(database, now)
          const teams = new Set(
            fixtures.flatMap(match => match.teams.map(team => normalized(team.name))),
          )
          return (await recentTransfers(key, now, since)).flatMap(row => {
            const title = transferHeadline(row, teams)
            return title
              ? [
                  {
                    key: 'cito:' + row.transferKey,
                    title,
                    time: Date.parse(row.transferDate),
                    source: 'cito' as const,
                    event:
                      'move:' +
                      [row.playerName, row.fromTeamName, row.toTeamName]
                        .map(value => normalized(value || ''))
                        .join(':'),
                  },
                ]
              : []
          })
        }),
      )
  }
  await Promise.all(jobs)
}
