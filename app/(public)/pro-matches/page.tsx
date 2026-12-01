import type { Metadata } from 'next'
import Link from 'next/link'
import { PageMasthead } from '@/components/domain/Sections'
import { cloudflareBindings } from '@/lib/cloudflare-bindings'
import { formatSiteCompactDateTime, formatSiteTime, siteDayKey } from '@/lib/datetime'
import { proEventLabel, proStageLabel } from '@/lib/pro-fixture-labels'
import { listProFixtures, proTeamLogoHref, type ProFixture } from '@/lib/pro-fixtures'
import TeamLogo from './TeamLogo'
import styles from './pro-matches.module.css'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'CS2 职业赛程',
  description: '查找未来一周的 Counter-Strike 2 职业赛事、对阵和北京时间。',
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

function matchHref(day: string, event: string) {
  const params = new URLSearchParams()
  if (day) params.set('date', day)
  if (event) params.set('event', event)
  return params.size ? `/pro-matches?${params}` : '/pro-matches'
}

function fixtureEvent(match: ProFixture) {
  return JSON.stringify([match.league, match.series])
}

function FixtureRow({ match }: { match: ProFixture }) {
  return (
    <li className={styles.row}>
      <div className={styles.kickoff}>
        <time dateTime={match.scheduled_at}>{formatSiteTime(match.scheduled_at)}</time>
        <small>BO{match.best_of}</small>
      </div>
      <div className={styles.matchup}>
        {match.teams.map((team, index) => (
          <div key={team.id} className={index === 0 ? styles.teamA : styles.teamB}>
            <TeamLogo src={proTeamLogoHref(team)} team={team.name} />
            <span>{team.name}</span>
          </div>
        ))}
        <span className={styles.versus}>vs</span>
      </div>
      <span className={styles.stage}>{proStageLabel(match.tournament)}</span>
    </li>
  )
}

export default async function ProMatchesPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string | string[]; event?: string | string[] }>
}) {
  const [{ fixtures, syncedAt }, query] = await Promise.all([
    listProFixtures(cloudflareBindings().db),
    searchParams,
  ])
  const today = siteDayKey(new Date())
  const days = [
    ...new Set(fixtures.map(match => siteDayKey(match.scheduled_at) ?? '').filter(Boolean)),
  ]
  const date = typeof query.date === 'string' && days.includes(query.date) ? query.date : ''

  const eventList = new Map<string, { label: string; count: number }>()
  for (const match of fixtures) {
    const key = fixtureEvent(match)
    const event = eventList.get(key)
    if (event) event.count++
    else eventList.set(key, { label: proEventLabel(match.league, match.series), count: 1 })
  }
  const selected = typeof query.event === 'string' && eventList.has(query.event) ? query.event : ''
  const groups = new Map<string, Map<string, ProFixture[]>>()
  for (const match of fixtures) {
    const day = siteDayKey(match.scheduled_at)
    const event = fixtureEvent(match)
    if (!day || (date && day !== date) || (selected && event !== selected)) continue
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
        lede="未来 7 天的 S 级赛事与对阵，时间均为北京时间。"
        density="compact"
      />
      <div className={`wrap ${styles.shell}`}>
        {days.length > 0 ? (
          <section className={styles.calendar} aria-labelledby="fixture-calendar">
            <h2 id="fixture-calendar">赛程日历</h2>
            <nav className={styles.dates} aria-label="按比赛日期查看">
              <Link href={matchHref('', selected)} aria-current={!date ? 'page' : undefined}>
                全部
              </Link>
              {days.map(day => (
                <Link
                  key={day}
                  href={matchHref(day, selected)}
                  aria-current={day === date ? 'page' : undefined}
                >
                  <strong>{day.slice(5).replace('-', '/')}</strong>
                  <span>{day === today ? '今天' : weekday.format(dayDate(day))}</span>
                </Link>
              ))}
            </nav>
          </section>
        ) : null}
        <div className={styles.schedule}>
          {eventList.size > 0 ? (
            <nav className={styles.events} aria-labelledby="fixture-events">
              <h2 id="fixture-events">近期赛事</h2>
              <div className={styles.eventLinks}>
                <Link href={matchHref(date, '')} aria-current={!selected ? 'page' : undefined}>
                  <span>全部赛事</span>
                  <small>{fixtures.length} 场</small>
                </Link>
                {[...eventList.entries()].map(([key, event]) => (
                  <Link
                    key={key}
                    href={matchHref(date, key)}
                    aria-current={selected === key ? 'page' : undefined}
                  >
                    <span>{event.label}</span>
                    <small>{event.count} 场</small>
                  </Link>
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
                {syncedAt ? '当前筛选条件下暂无已确认的对阵。' : '职业赛程正在等待首次同步。'}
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
      </div>
    </>
  )
}
