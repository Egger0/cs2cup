import Link from 'next/link'
import type { CSSProperties } from 'react'
import { Icon } from '@/components/ui/Icon'
import type { HomeRoad as Road } from '@/lib/home-road'
import styles from './HomeRoad.module.css'

export function HomeRoad({ road }: { road: Road | null }) {
  if (!road) return null
  const live = road.kind === 'live'
  const rounds = live ? road.rounds : []
  return (
    <section
      id="route"
      className={styles.road}
      data-scene
      data-zone="route"
      aria-labelledby="route-title"
      style={{ '--rounds': rounds.length + 1 } as CSSProperties}
    >
      <div className={styles.stage}>
        <header className={styles.head}>
          <p>{road.title}</p>
          <h2 id="route-title">{live ? '每一轮，都有人留下。' : '上一届，他们走到了最后。'}</h2>
        </header>
        {live ? (
          <ol className={styles.rounds} tabIndex={0} aria-label="各轮对阵">
            {rounds.map((round, index) => (
              <li key={round.label} style={{ '--i': index } as CSSProperties}>
                <h3>{round.label}</h3>
                <ul>
                  {round.matches.map((teams, slot) => (
                    <li key={slot}>
                      {teams.map((team, side) => (
                        <span key={side} data-out={team.out || undefined}>
                          {team.name}
                        </span>
                      ))}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
            <li className={styles.crown} style={{ '--i': rounds.length } as CSSProperties}>
              <h3>冠军</h3>
              <strong>{road.champion ?? '虚位以待'}</strong>
            </li>
          </ol>
        ) : (
          <p className={styles.champion}>
            <span>冠军</span>
            <strong>{road.champion}</strong>
          </p>
        )}
        <Link
          className={styles.link}
          href={`/tournaments/${road.slug}/${live ? 'bracket' : 'results'}`}
        >
          {live ? '查看完整对阵' : '回看这一届'} <Icon name="arrow" size={16} />
        </Link>
      </div>
    </section>
  )
}
