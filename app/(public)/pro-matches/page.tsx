import type { Metadata } from 'next'
import Link from 'next/link'
import { PageMasthead } from '@/components/domain/Sections'
import { cloudflareBindings } from '@/lib/cloudflare-bindings'
import { formatSiteCompactDateTime, formatSiteTime, siteDayKey } from '@/lib/datetime'
import { listProFixtures, type ProFixture } from '@/lib/pro-fixtures'
import styles from './pro-matches.module.css'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'CS2 职业赛程',
  description: '查找未来一周的 Counter-Strike 2 职业赛事、对阵和北京时间。',
  alternates: { canonical: '/pro-matches' },
}

const dayLabel = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  weekday: 'long',
  month: 'long',
  day: 'numeric',
})

function matchHref(day: string, league: string) {
  const params = new URLSearchParams()
  if (day) params.set('date', day)
  if (league) params.set('league', league)
  return params.size ? `/pro-matches?${params}` : '/pro-matches'
}

function FixtureRow({ match }: { match: ProFixture }) {
  return (
    <li className={styles.row}>
      <time className={styles.start} dateTime={match.scheduled_at}>
        {formatSiteTime(match.scheduled_at)}
      </time>
      <div className={styles.matchup}>
        <span>{match.teams[0].name}</span>
        <span className={styles.versus}>vs</span>
        <span>{match.teams[1].name}</span>
      </div>
      <div className={styles.event}>
        <span>{match.league}</span>
        <small>{[match.series, match.tournament].filter(Boolean).join(' · ')}</small>
      </div>
      <span className={styles.format}>BO{match.best_of}</span>
    </li>
  )
}

export default async function ProMatchesPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string | string[]; league?: string | string[] }>
}) {
  const [{ fixtures, syncedAt }, query] = await Promise.all([
    listProFixtures(cloudflareBindings().db),
    searchParams,
  ])
  const leagues = [...new Set(fixtures.map(match => match.league))].sort((a, b) =>
    a.localeCompare(b),
  )
  const league =
    typeof query.league === 'string' && leagues.includes(query.league) ? query.league : ''
  const grouped = new Map<string, ProFixture[]>()
  for (const match of fixtures) {
    if (league && league !== match.league) continue
    const day = siteDayKey(match.scheduled_at)
    if (!day) continue
    const matches = grouped.get(day) ?? []
    matches.push(match)
    grouped.set(day, matches)
  }
  const date = typeof query.date === 'string' && grouped.has(query.date) ? query.date : ''
  const days = [...grouped.entries()]
  const visibleDays = date ? days.filter(([day]) => day === date) : days

  return (
    <>
      <PageMasthead
        title="CS2 职业赛程"
        lede="未来 7 天的赛事与对阵，时间均为北京时间。"
        density="compact"
      />
      <div className={`wrap ${styles.shell}`}>
        {days.length > 0 ? (
          <div className={styles.controls}>
            <nav className={styles.dates} aria-label="按比赛日期查看">
              <Link href={matchHref('', league)} aria-current={!date ? 'page' : undefined}>
                全部
              </Link>
              {days.map(([day]) => (
                <Link
                  key={day}
                  href={matchHref(day, league)}
                  aria-current={day === date ? 'page' : undefined}
                >
                  {day.slice(5).replace('-', '/')}
                </Link>
              ))}
            </nav>
            <form action="/pro-matches" className={styles.filter}>
              <label htmlFor="fixture-league">赛事</label>
              <select id="fixture-league" name="league" defaultValue={league} key={league}>
                <option value="">全部赛事</option>
                {leagues.map(name => (
                  <option key={name}>{name}</option>
                ))}
              </select>
              <button type="submit">筛选</button>
            </form>
          </div>
        ) : null}

        {visibleDays.length ? (
          visibleDays.map(([day, matches]) => (
            <section key={day} className={styles.day} aria-labelledby={`fixture-${day}`}>
              <header className={styles.dayHead}>
                <h2 id={`fixture-${day}`}>{dayLabel.format(new Date(day + 'T12:00:00+08:00'))}</h2>
                <span>{matches.length} 场</span>
              </header>
              <ul className={styles.rows}>
                {matches.map(match => (
                  <FixtureRow key={match.external_id} match={match} />
                ))}
              </ul>
            </section>
          ))
        ) : (
          <p className={styles.empty}>
            {syncedAt ? '近 7 天暂无已确认双方队伍的对阵。' : '职业赛程正在等待首次同步。'}
          </p>
        )}

        <footer className={styles.source}>
          <span>Source: PandaScore</span>
          {syncedAt ? (
            <span>
              更新于{' '}
              <time dateTime={new Date(syncedAt).toISOString()}>
                {formatSiteCompactDateTime(new Date(syncedAt))}
              </time>
            </span>
          ) : null}
        </footer>
      </div>
    </>
  )
}
