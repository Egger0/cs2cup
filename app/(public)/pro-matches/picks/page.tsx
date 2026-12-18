import Link from 'next/link'
import { PageMasthead } from '@/components/domain/Sections'
import { cloudflareBindings } from '@/lib/cloudflare-bindings'
import { currentTimeMillis } from '@/lib/current-time'
import { formatSiteCompactDateTime } from '@/lib/datetime'
import { getAuthContext } from '@/lib/identity/kernel'
import { formatProOdds, proStardustBoard, proStardustMatches } from '@/lib/pro-stardust'
import { approvedMember, stardustBalance } from '@/lib/stardust'
import RefreshScores from '../RefreshScores'
import { WinnerForm } from './WinnerForm'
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
    id ? proStardustBoard(db, id, account, now) : null,
    account ? approvedMember(db, account) : false,
    account ? stardustBalance(db, account) : 0,
  ])

  const match = board?.match
  const open = match && match.settledAt === null && now < match.closesAt

  return (
    <>
      <PageMasthead
        title="职业赛星尘竞猜"
        lede="选择你看好的队伍，猜中按提交时锁定的赔率返还星尘（含本金）。"
        density="compact"
      />
      <div className={`wrap ${styles.shell}`}>
        <RefreshScores />
        <nav className={styles.links} aria-label="职业赛竞猜入口">
          <Link href="/pro-matches">← 职业赛况</Link>
          <Link href="/me#qq-stardust-binding">QQ 绑定</Link>
        </nav>
        <div className={board && match ? styles.layout : styles.layoutSingle}>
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
                        : row.oddsA === null
                          ? '待赔率'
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
                    ? '比赛作废，星尘已全额退回'
                    : `最终比分 ${match.scoreA}:${match.scoreB}`
                  : open
                    ? `封盘 ${formatSiteCompactDateTime(new Date(match.closesAt))}`
                    : '已封盘，等待最终赛果'}
              </p>
              {open && match.oddsA !== null && match.oddsB !== null ? (
                <p className={styles.muted}>
                  Pinnacle 赛前赔率 · A {formatProOdds(match.oddsA)} 倍 · B{' '}
                  {formatProOdds(match.oddsB)} 倍
                </p>
              ) : null}
              {board.mine ? (
                <p>
                  {board.mine.winnerSide === null
                    ? `原比分竞猜 ${board.mine.scoreA}:${board.mine.scoreB}`
                    : `你的选择 ${board.mine.winnerSide === 'A' ? match.teamA : match.teamB}`}
                  {` · 投入 ${board.mine.stake} 星尘`}
                  {board.mine.winnerSide === null
                    ? ''
                    : ` · 锁定 ${formatProOdds(board.mine.oddsMilli)} 倍`}
                  {board.mine.payout === null ? ' · 待结算' : ` · 返还 ${board.mine.payout} 星尘`}
                </p>
              ) : open ? (
                match.oddsA === null || match.oddsB === null ? (
                  <p>本场暂无 Pinnacle 赛前赔率，暂未开放竞猜。</p>
                ) : account ? (
                  eligible ? (
                    balance >= 10 ? (
                      <>
                        <p>可用 {balance} 星尘</p>
                        <WinnerForm
                          matchId={match.id}
                          teamA={match.teamA}
                          teamB={match.teamB}
                          maximum={balance}
                        />
                      </>
                    ) : (
                      <p>
                        星尘不足 10，<Link href="/me/stardust#stardust-wallet">去签到</Link>。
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
              {open && match.oddsA !== null && match.oddsB !== null ? (
                <p className={styles.muted}>
                  QQ 指令「/星尘竞猜 {match.id} A 50」 · A {match.teamA} · B {match.teamB}
                </p>
              ) : null}
            </section>
          ) : null}
        </div>
        <p className={styles.muted}>
          返还取整数，舍去小数。猜错会扣除投入的星尘。比赛作废或封盘后 48
          小时仍未收到可确认赛果时全额退回。
        </p>
        <p className={styles.muted}>
          新场次赛程及赛果来源{' '}
          <a href="https://developers.pandascore.co/docs/introduction">PandaScore</a>
          。切换前已参与的场次继续由 Cito 提供赛果。
        </p>
      </div>
    </>
  )
}
