import styles from './PageSkeleton.module.css'

export function PageSkeleton({ masthead = true }: { masthead?: boolean }) {
  return (
    <div className={styles.skeleton} role="status" aria-busy="true" aria-label="加载中">
      {masthead ? (
        <div className={styles.band} data-arrival>
          <div className="wrap">
            <span className={`${styles.bar} ${styles.title}`} />
            <span className={`${styles.bar} ${styles.lede}`} />
          </div>
        </div>
      ) : null}
      <div className={`wrap ${styles.body}`}>
        <span className={`${styles.bar} ${styles.heading}`} />
        <div className={styles.grid}>
          {[0, 1, 2, 3].map(index => (
            <span key={index} className={styles.card} />
          ))}
        </div>
      </div>
    </div>
  )
}
