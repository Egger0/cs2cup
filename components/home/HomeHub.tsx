import Link from 'next/link'
import { Icon } from '@/components/ui/Icon'
import { fixturesEntry } from '@/lib/tournament-format'
import type { Game, Post, Tournament } from '@/lib/types'
import { HomePulse, type UpcomingMatch } from './HomePulse'
import styles from './HomeHub.module.css'
import motionStyles from './HomeMotion.module.css'

export function HomeHub({
  tournament,
  posts,
  upcoming,
  games,
}: {
  tournament: Tournament | null
  posts: Post[]
  upcoming: UpcomingMatch[]
  games: Game[]
}) {
  const steps = [
    {
      code: '01 / ENTRY',
      label: '组队参赛',
      detail: '创建账号、申请成员资格，与队友集结提交报名。',
      href: tournament ? `/tournaments/${tournament.slug}/register` : '/register',
      featured: true,
    },
    {
      code: '02 / SCHEDULE',
      label: '跟进赛程',
      detail: '关注宁理杯赛程与比分，将主队比赛时间加入日历。',
      href: tournament
        ? `/tournaments/${tournament.slug}${fixturesEntry(tournament).path}`
        : '/tournaments',
      featured: false,
    },
    {
      code: '03 / PASSPORT',
      label: '星尘与战绩',
      detail: '进入个人中心查看参赛记录、星尘余额与账号绑定。',
      href: '/me',
      featured: false,
    },
    {
      code: '04 / CLUB',
      label: '加入电竞社',
      detail: '解说、导播、设计、摄影。赛场之外，同样精彩。',
      href: '/about#join',
      featured: false,
    },
  ]
  return (
    <section
      id="clubhouse"
      data-zone="clubhouse"
      className={`${styles.hub} ${motionStyles.hubMotion}`}
      aria-labelledby="clubhouse-title"
    >
      <div className="wrap">
        <header className={styles.heading} data-home-reveal="item">
          <div className={styles.titleBlock}>
            <p className={styles.kicker}>01 // CLUBHOUSE BENTO</p>
            <h2 id="clubhouse-title">热爱，有了集合地。</h2>
          </div>
          <Link href="/tournaments" className={styles.allLink}>
            进入赛事大厅 <Icon name="arrow" size={16} />
          </Link>
        </header>
        <nav className={styles.pathways} aria-label="参赛与社团指南" data-home-reveal="group">
          {steps.map(step => (
            <Link
              key={step.href}
              href={step.href}
              className={step.featured ? `${styles.tile} ${styles.featured}` : styles.tile}
            >
              <span className={styles.code}>{step.code}</span>
              <h3>
                {step.label}
                <Icon name="diagonal" size={16} />
              </h3>
              <p>{step.detail}</p>
            </Link>
          ))}
        </nav>
        <HomePulse posts={posts} upcoming={upcoming} gameCount={games.length} />
      </div>
    </section>
  )
}
