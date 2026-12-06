import { photoUrl } from '@/lib/media'
import { variantStorageKey } from '@/lib/photo-variants'
import type { Photo } from '@/lib/types'
import styles from './HomeStatement.module.css'

export function HomeStatement({ photo }: { photo: Photo | null }) {
  const width = photo?.variantWidths.find(value => value >= 960) ?? photo?.variantWidths.at(-1)
  return (
    <section
      className={styles.statement}
      data-scene
      data-zone="statement"
      aria-labelledby="statement-title"
    >
      <div className={styles.stage}>
        <h2 id="statement-title" className={styles.title}>
          <span className={styles.line}>
            为
            {photo ? (
              <span
                className={styles.capsule}
                aria-hidden="true"
                style={{
                  backgroundImage: photo.blurDataUrl ? `url("${photo.blurDataUrl}")` : undefined,
                }}
              >
                <img
                  src={photoUrl(
                    width ? variantStorageKey(photo.storageKey, width) : photo.storageKey,
                  )}
                  alt=""
                  loading="lazy"
                  decoding="async"
                />
              </span>
            ) : null}
            热爱
          </span>
          <span className={`${styles.line} ${styles.second}`}>上场</span>
        </h2>
      </div>
    </section>
  )
}
