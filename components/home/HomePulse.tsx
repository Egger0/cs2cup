import Link from 'next/link'
import { Icon } from '@/components/ui/Icon'
import { formatSiteCompactDateTime, formatSiteDate } from '@/lib/datetime'
import type { Post } from '@/lib/types'
import styles from './HomePulse.module.css'

export interface UpcomingMatch {
  id: number
  href: string
  round: string
  teamA: string
  teamB: string
  at: string
}

export function HomePulse({
  posts,
  upcoming,
  gameCount,
}: {
  posts: Post[]
  upcoming: UpcomingMatch[]
  gameCount: number
}) {
  const channels = [
    {
      tag: 'PRO MATCHES',
      title: '每日职业赛程与竞猜',
      note: '追踪国际大赛比分，参与星尘预测。',
      href: '/pro-matches',
    },
    {
      tag: 'ACCOUNT HUB',
      title: '账号与星尘绑定',
      note: '管理社团身份、安全凭证与个人主页。',
      href: '/account',
    },
    {
      tag: `${String(Math.max(1, gameCount)).padStart(2, '0')} DISCIPLINES`,
      title: '社团项目分区',
      note: '探索全部在办项目、赛规与历史荣誉。',
      href: '/games',
    },
  ]
  return (
    <div className={styles.pulse} data-home-reveal="group">
      {posts.length ? (
        <section className={styles.news} aria-labelledby="pulse-news">
          <header className={styles.panelHead}>
            <div>
              <span className={styles.eyebrow}>DISPATCH // NEWS</span>
              <h3 id="pulse-news">社团近况</h3>
            </div>
            <Link href="/news" className={styles.more}>
              全部动态 <Icon name="arrow" size={14} />
            </Link>
          </header>
          <div className={styles.cards}>
            {posts.slice(0, 3).map(post => (
              <Link key={post.id} href={`/news/${post.slug}`} className={styles.card}>
                <time dateTime={post.publishedAt}>
                  {formatSiteDate(post.publishedAt) ?? post.publishedAt}
                </time>
                <strong>{post.title}</strong>
                <p>{post.summary}</p>
                <Icon name="diagonal" size={16} />
              </Link>
            ))}
          </div>
        </section>
      ) : null}
      {upcoming.length ? (
        <section className={styles.matches} aria-labelledby="pulse-matches">
          <header className={styles.panelHead}>
            <div>
              <span className={styles.eyebrow}>LIVE // SCHEDULE</span>
              <h3 id="pulse-matches">即将开赛</h3>
            </div>
            <Link href="/pro-matches" className={styles.more}>
              职业赛程 <Icon name="arrow" size={14} />
            </Link>
          </header>
          <ol className={styles.list}>
            {upcoming.map(match => (
              <li key={match.id}>
                <Link href={match.href} className={styles.matchRow}>
                  <span className={styles.round}>{match.round}</span>
                  <span className={styles.teams}>
                    <b>{match.teamA}</b>
                    <i>vs</i>
                    <b>{match.teamB}</b>
                  </span>
                  <time dateTime={match.at}>{formatSiteCompactDateTime(match.at)}</time>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      ) : (
        <section className={styles.matches} aria-labelledby="pulse-channels">
          <header className={styles.panelHead}>
            <div>
              <span className={styles.eyebrow}>QUICK ACCESS</span>
              <h3 id="pulse-channels">快捷入口</h3>
            </div>
            <Link href="/register" className={styles.more}>
              创建账号 <Icon name="arrow" size={14} />
            </Link>
          </header>
          <ul className={styles.list}>
            {channels.map(item => (
              <li key={item.href}>
                <Link href={item.href} className={styles.channelRow}>
                  <span className={styles.round}>{item.tag}</span>
                  <strong>{item.title}</strong>
                  <span>{item.note}</span>
                  <Icon name="diagonal" size={15} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
