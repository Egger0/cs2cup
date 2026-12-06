import Link from 'next/link'
import { SectionHead } from '@/components/domain/Sections'
import { Avatar, ButtonLink, Empty } from '@/components/ui'
import { cloudflareBindings } from '@/lib/cloudflare-bindings'
import {
  loadoutLeaderboard,
  stardustLeaderboard,
  type LeaderboardRow,
} from '@/lib/queries/leaderboard'
import { safely } from '@/lib/queries/public'
import styles from './Leaderboards.module.css'

function Board({
  rows,
  unit,
  empty,
  action,
}: {
  rows: LeaderboardRow[]
  unit: string
  empty: string
  action: { href: string; label: string }
}) {
  if (!rows.length)
    return (
      <Empty
        action={
          <ButtonLink href={action.href} size="mini">
            {action.label}
          </ButtonLink>
        }
      >
        {empty}
      </Empty>
    )
  return (
    <ol className={styles.board}>
      {rows.map((row, index) => (
        <li key={row.handle}>
          <span className={styles.rank}>{index + 1}</span>
          <Link href={`/players/${row.handle}`}>
            <Avatar name={row.name} size={28} />
            <span>{row.name}</span>
          </Link>
          <span className={styles.score}>
            {row.score}
            <small>{unit}</small>
          </span>
        </li>
      ))}
    </ol>
  )
}

export async function Leaderboards() {
  const database = cloudflareBindings().db
  const [stardust, loadouts] = await Promise.all([
    safely(() => stardustLeaderboard(database), []),
    safely(() => loadoutLeaderboard(database), []),
  ])
  return (
    <section className="section" id="leaderboard">
      <div className="wrap">
        <SectionHead title="排行榜" lede="只显示已公开个人主页的成员，每五分钟更新一次。" />
        <div className={styles.grid}>
          <section>
            <h3 className={styles.title}>星尘持有</h3>
            <Board
              rows={stardust}
              unit="星尘"
              empty="还没有人上榜。注册账号就送 288 星尘，公开个人主页后会出现在这里。"
              action={{ href: '/register', label: '注册领取星尘' }}
            />
          </section>
          <section>
            <h3 className={styles.title}>改枪码人气</h3>
            <Board
              rows={loadouts}
              unit="赞"
              empty="还没有改枪码被点赞。分享你的第一套改枪码，让大家来试。"
              action={{ href: '/loadouts', label: '去分享改枪码' }}
            />
          </section>
        </div>
      </div>
    </section>
  )
}
