import Link from 'next/link'
import { Icon } from '@/components/ui/Icon'
import { photoUrl } from '@/lib/media'
import { variantStorageKey } from '@/lib/photo-variants'
import type { Game, Photo } from '@/lib/types'
import styles from './HomeStatement.module.css'

export function HomeStatement({ games, photo }: { games: Game[]; photo: Photo | null }) {
  const width = photo?.variantWidths.find(value => value >= 960) ?? photo?.variantWidths.at(-1)
  return (
    <section
      className={styles.statement}
      data-scene
      data-zone="statement"
      aria-labelledby="statement-title"
    >
      <div className="wrap">
        <div className={styles.frame}>
          <p className={styles.kicker}>02 // CLUB MANIFESTO &amp; DISCIPLINES</p>
          <h2 id="statement-title" className={styles.title}>
            <span className={styles.line}>
              为
              {photo ? (
                <span className={styles.capsule} aria-hidden="true">
                  <img
                    data-src={photoUrl(
                      width ? variantStorageKey(photo.storageKey, width) : photo.storageKey,
                    )}
                    alt=""
                    decoding="async"
                  />
                </span>
              ) : null}
              热爱
            </span>
            <span className={styles.line}>上场</span>
          </h2>
          {games.length ? (
            <div className={styles.games} aria-label="社团竞技项目">
              {games.map((game, index) => (
                <Link key={game.id} href={`/games/${game.slug}`} className={styles.gameCard}>
                  <span className={styles.index}>{String(index + 1).padStart(2, '0')}</span>
                  <strong className={styles.en}>{(game.nameEn ?? game.slug).toUpperCase()}</strong>
                  <span className={styles.zh}>{game.name}</span>
                  <Icon name="diagonal" size={15} />
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  )
}
