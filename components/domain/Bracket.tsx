import Link from 'next/link'
import { ButtonLink, Empty } from '@/components/ui'
import { groupByRound, indexMatches, indexTeams, isByeMatch, resolveMatch } from '@/lib/bracket'
import { formatSiteCompactDateTime } from '@/lib/datetime'
import type { Match, PublicTeam } from '@/lib/types'
import styles from './Bracket.module.css'

interface BracketProps {
  matches: Match[]
  teams: PublicTeam[]
  slug: string
  finished?: boolean
}

export function Bracket({ matches, teams, slug, finished }: BracketProps) {
  if (matches.length === 0) {
    return (
      <Empty
        action={
          <ButtonLink href={`/tournaments/${slug}/teams`} size="mini">
            看参赛战队
          </ButtonLink>
        }
      >
        {finished ? '这一届没有留下对阵记录。' : '报名满员后统一抽签，这张对阵表会在这里展开。'}
      </Empty>
    )
  }

  const matchIndex = indexMatches(matches)
  const teamIndex = indexTeams(teams)
  const rounds = groupByRound(matches)
  const lastRound = rounds.at(-1)?.round

  return (
    <div
      className={styles.scroll}
      role="region"
      aria-label="赛事对阵表，可横向滚动查看各轮"
      aria-describedby="bracket-scroll-hint"
      tabIndex={0}
    >
      <p id="bracket-scroll-hint" className={styles.scrollHint}>
        左右滑动查看各轮 <span aria-hidden>→</span>
      </p>
      <div className={styles.board}>
        {rounds.map((round, roundIndex) => {
          const prevRound = rounds[roundIndex - 1]
          const nextRound = rounds[roundIndex + 1]
          const hasOutPair = Boolean(
            nextRound && round.matches.length === nextRound.matches.length * 2,
          )
          const hasInPair = Boolean(
            prevRound && prevRound.matches.length === round.matches.length * 2,
          )

          return (
            <div key={round.round} className={styles.round}>
              <div className={styles.roundLabel}>{round.label}</div>
              <div
                className={styles.roundMatches}
                data-out-pair={hasOutPair ? '' : undefined}
                data-in-pair={hasInPair ? '' : undefined}
              >
                {round.matches.map(match => {
                  const { a, b, winner } = resolveMatch(match, matchIndex, teamIndex)
                  const bye = isByeMatch(match)
                  const sideClass = (team: PublicTeam | null) => {
                    if (!winner || !team) return styles.side
                    return team.id === winner.id
                      ? `${styles.side} ${styles.winner}`
                      : `${styles.side} ${styles.loser}`
                  }

                  return (
                    <div key={match.id} className={styles.slot}>
                      <Link
                        href={`/tournaments/${slug}/matches/${match.id}`}
                        className={[
                          styles.match,
                          winner ? styles.decided : '',
                          round.round === lastRound ? styles.final : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      >
                        <div className={sideClass(a)}>
                          <span className={a ? styles.name : `${styles.name} ${styles.pending}`}>
                            {a?.name ?? (bye ? '轮空' : '待定')}
                          </span>
                          <span className={styles.score}>{match.scoreA ?? '–'}</span>
                        </div>
                        <div className={sideClass(b)}>
                          <span className={b ? styles.name : `${styles.name} ${styles.pending}`}>
                            {b?.name ?? (bye ? '轮空' : '待定')}
                          </span>
                          <span className={styles.score}>{match.scoreB ?? '–'}</span>
                        </div>
                        <div className={styles.meta}>
                          <span>{bye ? '轮空晋级' : `BO${match.bestOf}`}</span>
                          {bye ? (
                            <span>无需比赛</span>
                          ) : match.scheduledAt ? (
                            <time dateTime={match.scheduledAt}>
                              {formatSiteCompactDateTime(match.scheduledAt) ?? '时间待定'}
                            </time>
                          ) : (
                            <span>时间待定</span>
                          )}
                        </div>
                      </Link>
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
