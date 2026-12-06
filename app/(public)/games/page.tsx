import Link from 'next/link'
import { Leaderboards } from '@/components/domain/Leaderboards'
import { PageMasthead } from '@/components/domain/Sections'
import { Empty } from '@/components/ui'
import { listGames, listTournaments, safely } from '@/lib/queries/public'
import styles from './games.module.css'

export const revalidate = 300

export const metadata = { title: '项目' }

const TOOL_NOTICE: Record<string, string> = {
  loadouts: '当前暂无已启用改枪码的项目，待对应项目开启后该入口将自动直达。',
  maps: '当前暂无已启用战术沙盘的项目，待对应项目开启后该入口将自动直达。',
}

export default async function GamesPage({
  searchParams,
}: {
  searchParams: Promise<{ tool?: string | string[] }>
}) {
  const [games, tournaments, query] = await Promise.all([
    safely(listGames, []),
    safely(listTournaments, []),
    searchParams,
  ])
  const toolKey = typeof query.tool === 'string' ? query.tool : query.tool?.[0]
  const notice = toolKey ? TOOL_NOTICE[toolKey] : undefined

  return (
    <>
      <PageMasthead
        tone="#b28a51"
        title="我们在玩什么"
        lede="社团不只打一款游戏。每个项目都有自己的赛事、队伍和活动。"
      />
      <section className="section">
        <div className="wrap">
          {notice ? (
            <p className={styles.notice} role="status">
              {notice}
            </p>
          ) : null}
          {games.length > 0 ? (
            <div className={styles.ledger}>
              {games.map(game => {
                const count = tournaments.filter(t => t.gameId === game.id).length
                return (
                  <Link key={game.id} href={`/games/${game.slug}`} className={styles.row}>
                    <span className={styles.identity}>
                      <strong className={styles.gameName}>{game.name}</strong>
                      <span className={styles.gameEn}>{game.nameEn ?? game.slug}</span>
                      {game.tagline ? (
                        <span className={styles.gameTagline}>{game.tagline}</span>
                      ) : null}
                    </span>
                    <span className={styles.gameMeta}>
                      <span>
                        {count > 0 ? (
                          <>
                            <b>{count}</b> 届赛事
                          </>
                        ) : (
                          '赛季筹备中'
                        )}
                      </span>
                      <span className={styles.arrow} aria-hidden="true">
                        →
                      </span>
                    </span>
                  </Link>
                )
              })}
            </div>
          ) : (
            <Empty>项目目录正在整理</Empty>
          )}
        </div>
      </section>
      <Leaderboards />
    </>
  )
}
