import Link from 'next/link'
import { Icon } from '@/components/ui/Icon'
import { photoUrl } from '@/lib/media'
import { variantStorageKey } from '@/lib/photo-variants'
import type { Photo, Tournament } from '@/lib/types'
import styles from './HomeWall.module.css'

const sourceFor = (photo: Photo) =>
  photoUrl(
    photo.variantWidths.length
      ? variantStorageKey(photo.storageKey, photo.variantWidths.at(-1)!)
      : photo.storageKey,
  )
const sourceSetFor = (photo: Photo) =>
  photo.variantWidths.length
    ? photo.variantWidths
        .map(width => `${photoUrl(variantStorageKey(photo.storageKey, width))} ${width}w`)
        .join(', ')
    : undefined

export function HomeWall({ photos, tournaments }: { photos: Photo[]; tournaments: Tournament[] }) {
  if (photos.length < 3) return null
  const titles = new Map(tournaments.map(tournament => [tournament.id, tournament.title]))
  const items = photos.slice(0, 6)
  return (
    <section className={styles.wall} data-scene data-zone="wall" aria-labelledby="wall-title">
      <div className="wrap">
        <header className={styles.head}>
          <div className={styles.titleBlock}>
            <p className={styles.kicker}>03 // TOURNAMENT ARCHIVE</p>
            <h2 id="wall-title">每一届，都有人记得。</h2>
          </div>
          <Link href="/archive" className={styles.allLink}>
            走进往届档案 <Icon name="arrow" size={16} />
          </Link>
        </header>
        <div className={styles.grid} data-count={items.length}>
          {items.map((photo, index) => {
            const title =
              photo.activityName ??
              (photo.tournamentId === null ? null : titles.get(photo.tournamentId)) ??
              'NINGLI CUP'
            const featured = index === 0 && items.length === 5
            return (
              <figure
                key={photo.id}
                className={featured ? `${styles.card} ${styles.span}` : styles.card}
                style={{
                  background: photo.blurDataUrl
                    ? `center / cover url("${photo.blurDataUrl}")`
                    : undefined,
                }}
              >
                <img
                  data-src={sourceFor(photo)}
                  data-srcset={sourceSetFor(photo)}
                  sizes="(max-width: 700px) 100vw, 33vw"
                  alt={photo.caption ?? `${title}现场`}
                  decoding="async"
                />
                <figcaption>
                  <span className={styles.tag}>{title}</span>
                  {photo.caption ? <span className={styles.caption}>{photo.caption}</span> : null}
                </figcaption>
              </figure>
            )
          })}
        </div>
      </div>
    </section>
  )
}
