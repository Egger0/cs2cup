import { Avatar, Empty } from '@/components/ui'
import { MastheadFeature } from '@/components/domain/MastheadFeature'
import { PageMasthead } from '@/components/domain/Sections'
import { formatSiteNumericDateTime } from '@/lib/datetime'
import { listGuestbookMessages, safely } from '@/lib/queries/public'
import { GuestbookForm } from './GuestbookForm'
import styles from './guestbook.module.css'

export const dynamic = 'force-dynamic'

export const metadata = { title: '留言板' }

export default async function GuestbookPage() {
  const messages = await safely(() => listGuestbookMessages(200), [])
  const roots = messages.filter(message => message.parentId === null)
  const repliesByParent = new Map<number, typeof messages>()
  for (const message of messages) {
    if (message.parentId === null) continue
    const replies = repliesByParent.get(message.parentId) ?? []
    replies.push(message)
    repliesByParent.set(message.parentId, replies)
  }

  const latest = roots.reduce<(typeof roots)[number] | null>(
    (newest, message) => (!newest || message.createdAt > newest.createdAt ? message : newest),
    null,
  )

  return (
    <>
      <PageMasthead
        tone="#7fc4b8"
        title="留下你的声音"
        lede={
          roots.length
            ? `已有 ${roots.length} 条公开留言。对赛事、社团或网站有什么想说的，都可以留在这里。`
            : '对赛事、社团或网站有什么想说的，都可以留在这里。'
        }
        density="compact"
        feature={
          latest && roots.length > 1 ? (
            <MastheadFeature
              kicker="最新留言"
              title={latest.name}
              href={`#guestbook-message-${latest.id}`}
              action="看看大家在说什么"
            >
              <span className={styles.quote}>{latest.body}</span>
            </MastheadFeature>
          ) : null
        }
      />
      <section className="section">
        <div className="wrap">
          <div className={styles.grid}>
            <section className={styles.messages} aria-labelledby="guestbook-messages-title">
              <div className={styles.panelHead}>
                <h2 id="guestbook-messages-title">大家在说</h2>
              </div>
              {roots.length === 0 ? (
                <Empty>还没有公开留言。写下第一条，它会出现在这里。</Empty>
              ) : (
                <div className={styles.list}>
                  {roots.map(message => (
                    <article
                      key={message.id}
                      id={`guestbook-message-${message.id}`}
                      className={styles.message}
                    >
                      <header>
                        <strong>
                          <Avatar name={message.name} size={32} />
                          {message.name}
                          {message.pinned ? <span className={styles.pinned}>置顶</span> : null}
                        </strong>
                        <time dateTime={message.createdAt}>
                          {formatSiteNumericDateTime(message.createdAt) ?? message.createdAt}
                        </time>
                      </header>
                      <p>{message.body}</p>
                      {(repliesByParent.get(message.id) ?? [])
                        .slice()
                        .reverse()
                        .map(reply => (
                          <article key={reply.id} className={styles.reply}>
                            <header>
                              <strong>
                                <Avatar name={reply.name} size={24} />
                                {reply.name}
                                {reply.official ? (
                                  <span className={styles.official}>官方</span>
                                ) : null}
                              </strong>
                              <time dateTime={reply.createdAt}>
                                {formatSiteNumericDateTime(reply.createdAt) ?? reply.createdAt}
                              </time>
                            </header>
                            <p>{reply.body}</p>
                          </article>
                        ))}
                      <details className={styles.replyComposer}>
                        <summary>回复</summary>
                        <GuestbookForm parentId={message.id} />
                      </details>
                    </article>
                  ))}
                </div>
              )}
            </section>
            <section className={styles.submit} aria-labelledby="guestbook-compose-title">
              <div className={styles.panelHead}>
                <h2 id="guestbook-compose-title">写一条留言</h2>
              </div>
              <GuestbookForm />
            </section>
          </div>
        </div>
      </section>
    </>
  )
}
