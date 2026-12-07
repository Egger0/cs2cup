import Link from 'next/link'
import type { ParticipantCheckInWorkspace } from '@/lib/queries/staff-check-in'
import styles from './staff-workspaces.module.css'

const STATUS_LABEL = {
  draft: '筹备中',
  registration: '报名中',
  running: '进行中',
  finished: '已结束',
  postponed: '已延期',
} as const

export function StaffWorkspaces({
  workspaces,
  total,
  page,
  pages,
}: {
  workspaces: readonly ParticipantCheckInWorkspace[]
  total: number
  page: number
  pages: number
}) {
  if (!workspaces.length) return null

  return (
    <section className={styles.switcher} aria-labelledby="staff-workspaces-title">
      <header>
        <h2 id="staff-workspaces-title">社团工作台</h2>
        <span>
          {total === 1
            ? '你有一个可用的现场签到工作区。进入后仅可处理本届赛事现场签到。'
            : `你有 ${total} 个可用的现场签到工作区。请选择本次值班赛事。`}
        </span>
      </header>
      <ul>
        {workspaces.map(workspace => (
          <li key={workspace.id}>
            <Link href={`/admin/tournaments/${workspace.id}/check-in`}>
              <span className={styles.signal} aria-hidden="true" />
              <span className={styles.copy}>
                <small>
                  {workspace.season} · 第 {workspace.edition} 届 · {STATUS_LABEL[workspace.status]}
                </small>
                <strong>{workspace.title}</strong>
              </span>
              <span className={styles.action}>进入签到台</span>
            </Link>
          </li>
        ))}
      </ul>
      {pages > 1 ? (
        <nav className={styles.pagination} aria-label="现场签到工作区分页">
          {page > 1 ? (
            <Link href={page === 2 ? '/me' : `/me?staffPage=${page - 1}`}>上一页</Link>
          ) : (
            <span />
          )}
          <span>
            第 {page} / {pages} 页
          </span>
          {page < pages ? <Link href={`/me?staffPage=${page + 1}`}>下一页</Link> : <span />}
        </nav>
      ) : null}
    </section>
  )
}
