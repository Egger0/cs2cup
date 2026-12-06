import type { Cs2News } from '@/lib/cs2-news'
import { formatSiteCompactDateTime } from '@/lib/datetime'
import styles from './official-news.module.css'

export function OfficialNews({ news }: { news: Cs2News[] }) {
  if (!news.length) return null
  return (
    <section className={styles.news} aria-labelledby="official-news">
      <h2 id="official-news">官方更新</h2>
      <ul>
        {news.map(item => (
          <li key={item.id}>
            <a href={item.url} target="_blank" rel="noreferrer">
              <time dateTime={new Date(item.publishedAt).toISOString()}>
                {formatSiteCompactDateTime(new Date(item.publishedAt))}
              </time>
              <strong>{item.title}</strong>
              {item.summary ? <span>{item.summary}</span> : null}
            </a>
          </li>
        ))}
      </ul>
      <p>来自 Steam 上的 Counter-Strike 2 官方公告</p>
    </section>
  )
}
