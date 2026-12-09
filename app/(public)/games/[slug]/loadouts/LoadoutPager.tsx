import Link from 'next/link'
import { browseHref, type BrowseState } from './LoadoutFilters'
import styles from './loadouts.module.css'

export function LoadoutPager({
  slug,
  state,
  pages,
}: {
  slug: string
  state: BrowseState
  pages: number
}) {
  if (pages <= 1) return null
  return (
    <nav className={styles.pager} aria-label="翻页">
      {state.page > 1 ? (
        <Link href={browseHref(slug, state, { ...state, page: state.page - 1 })} scroll={false}>
          ← 上一页
        </Link>
      ) : (
        <span />
      )}
      <span>
        {state.page} / {pages}
      </span>
      {state.page < pages ? (
        <Link href={browseHref(slug, state, { ...state, page: state.page + 1 })} scroll={false}>
          下一页 →
        </Link>
      ) : (
        <span />
      )}
    </nav>
  )
}
