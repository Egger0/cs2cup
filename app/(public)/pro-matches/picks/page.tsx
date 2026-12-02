import Link from 'next/link'
import { PageMasthead } from '@/components/domain/Sections'
import { cloudflareBindings } from '@/lib/cloudflare-bindings'
import { currentTimeMillis } from '@/lib/current-time'
import { formatSiteCompactDateTime } from '@/lib/datetime'
import { getAuthContext } from '@/lib/identity/kernel'
import { proStardustBoard, proStardustMatches } from '@/lib/pro-stardust'
import { approvedMember, stardustBalance } from '@/lib/stardust'
import RefreshScores from '../RefreshScores'
import { ScoreForm } from './ScoreForm'
import styles from './picks.module.css'

export const dynamic = 'force-dynamic'
export const metadata = { title: '职业赛星尘竞猜' }

export default async function ProStardustPage({
  searchParams,
}: {
  searchParams: Promise<{ match?: string | string[] }>
}) {
  const db = cloudflareBindings().db
  const now = currentTimeMillis()
  const [query, matches, auth] = await Promise.all([
    searchParams,
    proStardustMatches(db, now),
    getAuthContext(),
  ])
  const account =
    auth.kind === 'authenticated' && !auth.session.recoveryRestricted ? auth.account.id : null
  const id =
    typeof query.match === 'string' && /^[1-9]\d{0,8}$/.test(query.match)
      ? Number(query.match)
      : matches[0]?.id
  const [board, eligible, balance] = await Promise.all([
    id ? proStardustBoard(db, id, account) : null,
    account ? approvedMember(db, account) : false,
    account ? stardustBalance(db, account) : 0,
  ])

  const match = board?.match
  const wins = match ? Math.floor(match.bestOf / 2) + 1 : 0
  const scores = Array.from({ length: wins }, (_, lost) => [
    `${wins}:${lost}`,
    `${lost}:${wins}`,
  ]).flat()
  const open = match && match.settledAt === null && now < match.closesAt

  return (
    <>
      <PageMasthead
        title="职业赛星尘竞猜"
        lede="竞猜最终地图比分，官网和 QQ 群共用奖池。"
        density="compact"
      />
      <div className={`wrap ${styles.shell}`}>
        <RefreshScores />
        <nav className={styles.links} aria-label="职业赛竞猜入口">
          <Link href="/pro-matches">← 职业赛况</Link>
          <Link href="/me#qq-stardust-binding">确认 QQ 绑定</Link>
        </nav>
        <div className={styles.layout}>
          <nav className={styles.card} aria-label="竞猜场次">
            <h2>竞猜场次</h2>
            {matches.length ? (
              matches.map(row => (
                <Link
                  key={row.id}
                  href={`/pro-matches/picks?match=${row.id}`}
                  className={styles.match}
                  aria-current={id === row.id ? 'page' : undefined}
                >
                  <strong>
                    {row.teamA} vs {row.teamB}
                  </strong>
                  <small>
                    BO{row.bestOf} ·{' '}
                    {row.settledAt !== null
                      ? '已结算'
                      : row.closesAt <= now
                        ? '已封盘'
                        : formatSiteCompactDateTime(new Date(row.closesAt))}
                  </small>
                </Link>
              ))
            ) : (
              <p>暂时没有开放的职业赛场次。</p>
            )}
          </nav>
          {board && match ? (
            <section className={styles.card}>
              <p className={styles.muted}>
                {match.event} · #{match.id} · BO{match.bestOf}
              </p>
              <h2>
                {match.teamA} 对 {match.teamB}
              </h2>
              <p>
                {match.settledAt !== null
                  ? match.scoreA === null
                    ? '比赛作废，已全额退款'
                    : `最终比分 ${match.scoreA}:${match.scoreB}`
                  : open
                    ? `封盘 ${formatSiteCompactDateTime(new Date(match.closesAt))}`
                    : '已封盘，等待最终赛果'}
                {` · 奖池 ${board.pot} 星尘`}
              </p>
              <div className={styles.odds} aria-label="各比分奖池">
                {scores.map(score => {
                  const stake =
                    board.outcomes.find(item => `${item.scoreA}:${item.scoreB}` === score)?.stake ??
                    0
                  return (
                    <div key={score}>
                      <strong>{score}</strong>
                      <span>{stake} 星尘</span>
                      <small>{stake ? `${(board.pot / stake).toFixed(2)}×` : '—'}</small>
                    </div>
                  )
                })}
              </div>
              <p className={styles.muted}>倍率含本金，随入池变化，最终以封盘奖池为准。</p>
              {board.mine ? (
                <p>
                  你的竞猜 {board.mine.scoreA}:{board.mine.scoreB} · 投入 {board.mine.stake} 星尘
                  {board.mine.payout === null ? ' · 待结算' : ` · 返还 ${board.mine.payout} 星尘`}
                </p>
              ) : open ? (
                account ? (
                  eligible ? (
                    balance >= 10 ? (
                      <>
                        <p>可用 {balance} 星尘</p>
                        <ScoreForm
                          matchId={match.id}
                          options={scores}
                          maximum={Math.min(100, balance)}
                        />
                      </>
                    ) : (
                      <p>
                        星尘不足 10，<Link href="/me#stardust-wallet">去签到</Link>。
                      </p>
                    )
                  ) : (
                    <p>
                      <Link href="/account#membership">成员资格</Link>审核通过后可参与。
                    </p>
                  )
                ) : (
                  <p>
                    <Link href="/login">登录</Link>后参与竞猜。
                  </p>
                )
              ) : null}
              <p className={styles.muted}>QQ 指令「/星尘竞猜 {match.id} 比分 星尘」</p>
            </section>
          ) : null}
        </div>
        <p className={styles.muted}>
          星尘是社团积分。无人猜中、比赛作废或封盘后 48 小时仍未收到可确认赛果时全额退回。
        </p>
        <p className={styles.muted}>
          竞猜赛程及赛果来源 <a href="https://citoapi.com/docs/api/cs2/matches/">Cito API</a>。
        </p>
      </div>
    </>
  )
}
