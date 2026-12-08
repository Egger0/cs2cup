import type { Metadata } from 'next'
import Link from 'next/link'
import { PageMasthead } from '@/components/domain/Sections'
import { Icon } from '@/components/ui/Icon'
import { cloudflareBindings } from '@/lib/cloudflare-bindings'
import { listCs2News } from '@/lib/cs2-news'
import { formatSiteCompactDateTime, formatSiteTime, siteDayKey } from '@/lib/datetime'
import { proEventLabel, proStageLabel } from '@/lib/pro-fixture-labels'
import { listProFixtures, proTeamLogoHref, type ProFixture } from '@/lib/pro-fixtures'
import { FixtureFilterLink, FixtureFilters } from './FixtureFilters'
import { OfficialNews } from './OfficialNews'
import RefreshScores from './RefreshScores'
import TeamLogo from './TeamLogo'
import styles from './pro-matches.module.css'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'CS2 职业赛程',
  description: '查看 S 级 Counter-Strike 2 职业赛事的赛程、进行中的大比分和近期赛果。',
  alternates: { canonical: '/pro-matches' },
}

const weekday = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', weekday: 'short' })
const dayLabel = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  weekday: 'long',
  month: 'long',
  day: 'numeric',
})

function dayDate(day: string) {
  return new Date(day + 'T12:00:00+08:00')
}

function matchHref(day: string, event: string, view: string) {
  const params = new URLSearchParams()
  if (day) params.set('date', day)
  if (event) params.set('event', event)
  if (view !== 'schedule') params.set('view', view)
  return params.size ? `/pro-matches?${params}` : '/pro-matches'
}

function fixtureEvent(match: ProFixture) {
  return JSON.stringify([match.league, match.series])
}

function FixtureRow({ match }: { match: ProFixture }) {
  return (
    <li className={styles.row}>
      <div className={styles.kickoff}>
        {match.status === 'upcoming' ? (
          <time dateTime={match.scheduled_at}>{formatSiteTime(match.scheduled_at)}</time>
        ) : (
          <strong className={match.status === 'running' ? styles.live : styles.finished}>
            {match.status === 'running' ? '进行中' : '已完赛'}
          </strong>
        )}
        <small>BO{match.best_of}</small>
      </div>
      <div className={styles.matchup}>
        {match.teams.map((team, index) => (
          <div key={team.id} className={index === 0 ? styles.teamA : styles.teamB}>
            <TeamLogo src={proTeamLogoHref(team)} team={team.name} />
            <span>{team.name}</span>
          </div>
        ))}
        <span className={match.score ? `${styles.versus} ${styles.score}` : styles.versus}>
          {match.score ? match.score.join(' : ') : match.status === 'upcoming' ? 'vs' : '待更新'}
        </span>
      </div>
      <span className={styles.stage}>{proStageLabel(match.tournament)}</span>
    </li>
  )
}

export default async function ProMatchesPage({
  searchParams,
}: {
  searchParams: Promise<{
    date?: string | string[]
    event?: string | string[]
    view?: string | string[]
  }>
}) {
  const database = cloudflareBindings().db
  const [{ fixtures: allFixtures, syncedAt }, news, query] = await Promise.all([
    listProFixtures(database),
    listCs2News(database, { limit: 3, days: 14 }).catch(() => []),
    searchParams,
  ])
  const view = query.view === 'results' || query.view === 'live' ? query.view : 'schedule'
  const liveCount = allFixtures.filter(match => match.status === 'running').length
  const fixtures = allFixtures.filter(match =>
    view === 'results'
      ? match.status === 'finished'
      : view === 'live'
        ? match.status === 'running'
        : match.status !== 'finished',
  )
  if (view === 'results') fixtures.reverse()
  const today = siteDayKey(new Date())
  const days = [
    ...new Set(fixtures.map(match => siteDayKey(match.scheduled_at) ?? '').filter(Boolean)),
  ]
  const date = typeof query.date === 'string' && days.includes(query.date) ? query.date : ''
  const dated = fixtures.filter(match => {
    const day = siteDayKey(match.scheduled_at)
    return day && (!date || day === date)
  })

  const eventList = new Map<string, { label: string; count: number }>()
  for (const match of dated) {
    const key = fixtureEvent(match)
    const event = eventList.get(key)
    if (event) event.count++
    else eventList.set(key, { label: proEventLabel(match.league, match.series), count: 1 })
  }
  const selected = typeof query.event === 'string' && eventList.has(query.event) ? query.event : ''
  const groups = new Map<string, Map<string, ProFixture[]>>()
  for (const match of dated) {
    const day = siteDayKey(match.scheduled_at)
    const event = fixtureEvent(match)
    if (!day || (selected && event !== selected)) continue
    const sections = groups.get(day) ?? new Map()
    const matches = sections.get(event) ?? []
    matches.push(match)
    sections.set(event, matches)
    groups.set(day, sections)
  }

  return (
    <>
      <PageMasthead
        title="CS2 职业赛程"
        lede="S 级赛事的赛程、大比分和官方更新，时间均为北京时间。"
        density="compact"
      >
        <Link href="/pro-matches/picks" className={styles.picksAction}>
          星尘竞猜 <Icon name="arrow" size={16} />
        </Link>
      </PageMasthead>
      <FixtureFilters
        selection={matchHref(date, selected, view)}
        className={`wrap ${styles.shell}`}
      >
        <RefreshScores />
        {view === 'schedule' && !date && !selected ? <OfficialNews news={news} /> : null}
        <nav className={styles.views} aria-label="按比赛状态查看">
          <Link
            href={matchHref('', '', 'schedule')}
            aria-current={view === 'schedule' ? 'page' : undefined}
          >
            赛程
          </Link>
          <Link
            href={matchHref('', '', 'live')}
            aria-current={view === 'live' ? 'page' : undefined}
          >
            进行中{liveCount > 0 ? `（${liveCount}）` : ''}
          </Link>
          <Link
            href={matchHref('', '', 'results')}
            aria-current={view === 'results' ? 'page' : undefined}
          >
            近 7 天赛果
          </Link>
        </nav>
        {days.length > 0 ? (
          <section className={styles.calendar} aria-labelledby="fixture-calendar">
            <h2 id="fixture-calendar">赛程日历</h2>
            <nav className={styles.dates} aria-label="按比赛日期查看">
              <FixtureFilterLink href={matchHref('', selected, view)} active={!date}>
                全部
              </FixtureFilterLink>
              {days.map(day => (
                <FixtureFilterLink
                  key={day}
                  href={matchHref(
                    day,
                    selected &&
                      fixtures.some(
                        match =>
                          siteDayKey(match.scheduled_at) === day &&
                          fixtureEvent(match) === selected,
                      )
                      ? selected
                      : '',
                    view,
                  )}
                  active={day === date}
                >
                  <strong>{day.slice(5).replace('-', '/')}</strong>
                  <span>{day === today ? '今天' : weekday.format(dayDate(day))}</span>
                </FixtureFilterLink>
              ))}
            </nav>
          </section>
        ) : null}
        <div className={styles.schedule}>
          {eventList.size > 0 ? (
            <nav className={styles.events} aria-labelledby="fixture-events">
              <h2 id="fixture-events">近期赛事</h2>
              <div className={styles.eventLinks}>
                <FixtureFilterLink href={matchHref(date, '', view)} active={!selected}>
                  <span>全部赛事</span>
                  <small>{dated.length} 场</small>
                </FixtureFilterLink>
                {[...eventList.entries()].map(([key, event]) => (
                  <FixtureFilterLink
                    key={key}
                    href={matchHref(date, key, view)}
                    active={selected === key}
                  >
                    <span>{event.label}</span>
                    <small>{event.count} 场</small>
                  </FixtureFilterLink>
                ))}
              </div>
            </nav>
          ) : null}
          <div className={styles.results}>
            {groups.size > 0 ? (
              [...groups.entries()].map(([day, events]) => (
                <section key={day} className={styles.day} aria-labelledby={`fixture-${day}`}>
                  <h2 id={`fixture-${day}`}>{dayLabel.format(dayDate(day))}</h2>
                  {[...events.entries()].map(([key, matches]) => (
                    <section key={key} className={styles.eventGroup}>
                      <h3>{eventList.get(key)?.label}</h3>
                      <ul className={styles.rows}>
                        {matches.map(match => (
                          <FixtureRow key={match.external_id} match={match} />
                        ))}
                      </ul>
                    </section>
                  ))}
                </section>
              ))
            ) : (
              <p className={styles.empty}>
                {!syncedAt
                  ? '职业赛程正在等待首次同步。'
                  : view === 'live'
                    ? '当前没有进行中的 S 级比赛。'
                    : '当前筛选条件下暂无已确认的对阵。'}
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
        </div>
      </FixtureFilters>
    </>
  )
}
