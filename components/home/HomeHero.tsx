import Link from 'next/link'
import type { HomeTournamentSignal } from '@/lib/home-tournament-signal'
import type { Game } from '@/lib/types'
import { Icon } from '@/components/ui/Icon'
import { HomeMotionControl } from './HomeMotionControl'
import { HomeSignalChip } from './HomeSignalChip'
import controls from './HomeHeroControls.module.css'
import styles from './HomeHero.module.css'

const ENTRY = `try{var d=document.documentElement,n=performance.getEntriesByType('navigation')[0],i=!matchMedia('(prefers-reduced-motion: reduce)').matches&&!(n&&n.type==='back_forward');d.dataset.homeEntry=i?'intro':'instant';history.scrollRestoration=i?'manual':'auto'}catch(e){document.documentElement.dataset.homeEntry='instant'}`

export function HomeHero({
  signal,
  stops,
  games,
  current,
  latest,
}: {
  signal: HomeTournamentSignal | null
  stops: string[]
  games: Game[]
  current: string | null
  latest: { slug: string; title: string } | null
}) {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: ENTRY }} />
      <section className={styles.hero} aria-labelledby="home-title" data-solar-chapter="overview">
        <div className={`${styles.masthead} ${controls.masthead}`} data-solar-reserve>
          <span className={controls.index}>
            <i className={controls.mark} aria-hidden="true" />
            NBT ESPORTS CLUB // NINGBO TECH
          </span>
          <span className={controls.meta}>
            EST. 2022 · {String(Math.max(1, games.length)).padStart(2, '0')} DISCIPLINES
          </span>
        </div>
        <div className={styles.copy} data-solar-reserve>
          <p className={styles.eyebrow}>NBT ESPORTS CLUB // EST. 2022</p>
          <h1 id="home-title" aria-label="宁理电竞社">
            <span>宁理</span>
            <span>
              电竞社
              <span className={styles.point} aria-hidden="true" />
            </span>
          </h1>
          <p className={styles.tagline}>在宁理，为热爱上场。</p>
          {games.length ? (
            <div
              className={`${styles.disciplines} ${controls.disciplines}`}
              aria-label="活跃竞技项目"
            >
              {games.slice(0, 4).map(game => (
                <Link key={game.id} href={`/games/${game.slug}`} className={controls.chip}>
                  {game.name}
                </Link>
              ))}
            </div>
          ) : null}
          <div className={controls.actions}>
            <Link href="/tournaments" className={controls.primary}>
              浏览全部赛事 <Icon name="arrow" size={16} />
            </Link>
            <Link href="/about#join" className={controls.secondary}>
              加入电竞社 <Icon name="diagonal" size={16} />
            </Link>
          </div>
        </div>
        <HomeSignalChip signal={signal} current={current} latest={latest} />
        <div className={styles.motion}>
          <HomeMotionControl />
        </div>
        <a href="#clubhouse" className={styles.flow} aria-label="向下探索主场">
          <i aria-hidden="true" />
        </a>
      </section>
      <div className={styles.tour} aria-hidden="true">
        {stops.map(stop => (
          <div key={stop} className={styles.stop} data-solar-chapter={stop} />
        ))}
      </div>
    </>
  )
}
