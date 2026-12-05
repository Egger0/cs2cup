import Link from 'next/link'
import type { CSSProperties } from 'react'
import { Icon } from '@/components/ui/Icon'
import styles from './HomeEvidence.module.css'

const STAGES = [
  { number: '08', code: 'QF', label: '八强淘汰' },
  { number: '04', code: 'SF', label: '四强争锋' },
  { number: '02', code: 'FINAL', label: '总决赛夜' },
  { number: '01', code: 'CHAMP', label: '捧杯加冕' },
]
const TICKS = Array.from({ length: 48 }, (_, index) => index)

export function HomeEvidence({ slug }: { slug?: string }) {
  return (
    <section
      id="route"
      className={styles.route}
      data-scene
      data-zone="route"
      aria-labelledby="route-title"
    >
      <div className="wrap">
        <div className={styles.stage}>
          <div className={styles.intro}>
            <div className={styles.dial} aria-hidden="true">
              <svg viewBox="-100 -100 200 200">
                <circle className={styles.track} r="90" />
                <circle className={styles.sweep} r="90" pathLength="1" />
                {TICKS.map(index => (
                  <line
                    key={index}
                    className={index % 6 === 0 ? styles.major : undefined}
                    x1="0"
                    y1="-96"
                    x2="0"
                    y2={index % 6 === 0 ? -84 : -90}
                    transform={`rotate(${index * 7.5})`}
                  />
                ))}
              </svg>
              <span className={styles.hand}>
                <i />
              </span>
              <span className={styles.center}>01</span>
            </div>
            <div className={styles.copy}>
              <p className={styles.kicker}>04 // BRACKET TELEMETRY</p>
              <h2 id="route-title">
                从 <strong>08</strong>，到 <strong>01</strong>。
              </h2>
              <p className={styles.desc}>
                每一场淘汰赛对阵、地图比分与晋级路径实时归档，见证校园战队一路冲向总冠军。
              </p>
            </div>
          </div>
          <ol className={styles.stages}>
            {STAGES.map((stage, index) => (
              <li key={stage.number} style={{ '--i': index } as CSSProperties}>
                <span className={styles.stageCode}>{stage.code}</span>
                <strong>{stage.number}</strong>
                <em>{stage.label}</em>
              </li>
            ))}
          </ol>
          <div className={styles.foot}>
            <Link
              href={slug ? `/tournaments/${slug}/bracket` : '/tournaments'}
              className={styles.primary}
            >
              <span>{slug ? '查看完整对阵' : '浏览赛事大厅'}</span>
              <Icon name="arrow" size={16} />
            </Link>
            <Link href="/archive" className={styles.secondary}>
              <span>往届荣誉档案</span>
              <Icon name="diagonal" size={16} />
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}
