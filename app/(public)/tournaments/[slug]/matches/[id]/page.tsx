import Link from 'next/link'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Comments } from '@/components/community/Comments'
import { SectionHead } from '@/components/domain/Sections'
import { MapVeto } from '@/components/domain/MapVeto'
import { MatchPrediction } from '@/components/domain/MatchPrediction'
import { MatchScorePick } from '@/components/domain/MatchScorePick'
import { Versus } from '@/components/domain/Versus'
import { indexMatches, indexTeams, isByeMatch, resolveMatch } from '@/lib/bracket'
import { formatSiteDateTime } from '@/lib/datetime'
import {
  getMatchMaps,
  getMatches,
  getPublicTeams,
  getTournament,
  safely,
} from '@/lib/queries/public'
import { buildScheduleEntries } from '@/lib/schedule'
import styles from './match.module.css'
import { PublicActions } from '@/components/share/PublicActions'
import { publicMetadata } from '@/lib/public-metadata'
import { resolveSiteOrigin } from '@/lib/site-config'

export const revalidate = 300

function formatTournamentDateTime(value: string) {
  return formatSiteDateTime(value)?.replace(/^\d{4}年/, '') ?? null
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string; id: string }>
}): Promise<Metadata> {
  const { slug, id } = await params
  const matchId = Number(id)
  if (!Number.isInteger(matchId)) return { title: '对阵详情' }

  const tournament = await safely(() => getTournament(slug), null)
  if (!tournament) return { title: '对阵详情' }
  const [teams, matches] = await Promise.all([
    safely(() => getPublicTeams(tournament.id), []),
    safely(() => getMatches(tournament.id), []),
  ])
  const match = matches.find(entry => entry.id === matchId)
  if (!match) return { title: '对阵详情' }

  const resolved = resolveMatch(match, indexMatches(matches), indexTeams(teams))
  if (isByeMatch(match)) {
    return { title: `${resolved.a?.name ?? resolved.b?.name ?? '参赛战队'} · 轮空` }
  }
  return publicMetadata(
    `${resolved.a?.name ?? '待定'} vs ${resolved.b?.name ?? '待定'}`,
    `${tournament.title} · ${match.roundLabel} · BO${match.bestOf}。查看比赛安排、比分与逐图战报。`,
    `/tournaments/${encodeURIComponent(slug)}/matches/${match.id}`,
  )
}

export default async function MatchPage({
  params,
}: {
  params: Promise<{ slug: string; id: string }>
}) {
  const { slug, id } = await params
  const matchId = Number(id)
  if (!Number.isInteger(matchId)) notFound()

  const tournament = await getTournament(slug)
  if (!tournament) notFound()

  const [teams, matches] = await Promise.all([
    getPublicTeams(tournament.id),
    getMatches(tournament.id),
  ])

  const match = matches.find(entry => entry.id === matchId)
  if (!match) notFound()

  const resolved = resolveMatch(match, indexMatches(matches), indexTeams(teams))
  const scheduleEntry = buildScheduleEntries(matches, teams).find(
    entry => entry.match.id === match.id,
  )
  const maps = await getMatchMaps([match.id])
  const bye = isByeMatch(match)
  const byeTeam = resolved.a ?? resolved.b

  return (
    <section className="section">
      <div className="wrap">
        <nav className={styles.breadcrumb} aria-label="当前位置">
          <Link href={`/tournaments/${slug}`}>赛事总览</Link>
          <span aria-hidden>/</span>
          <Link href={`/tournaments/${slug}/schedule`}>赛程</Link>
          <span aria-hidden>/</span>
          <span aria-current="page">{match.roundLabel}</span>
        </nav>

        <SectionHead
          meta={`${tournament.season} · ${match.roundLabel}`}
          title={
            bye
              ? `${byeTeam?.name ?? '参赛战队'} · 轮空晋级`
              : `${resolved.a?.name ?? '待定'} vs ${resolved.b?.name ?? '待定'}`
          }
          lede={
            bye
              ? '自动晋级，无需安排比赛'
              : match.scheduledAt
                ? (formatTournamentDateTime(match.scheduledAt) ?? '时间待定')
                : '时间待定'
          }
        />

        <Versus match={match} a={resolved.a} b={resolved.b} status={scheduleEntry?.status} />

        <PublicActions
          label="分享这场比赛"
          share={{
            title: bye
              ? `${byeTeam?.name ?? '参赛战队'} · 轮空晋级`
              : `${resolved.a?.name ?? '待定'} vs ${resolved.b?.name ?? '待定'}`,
            text: `${tournament.title} · ${match.roundLabel} · BO${match.bestOf}${match.scheduledAt ? ` · ${formatSiteDateTime(match.scheduledAt)}（北京时间）` : ''}`,
            url: `${resolveSiteOrigin()}/tournaments/${encodeURIComponent(slug)}/matches/${match.id}`,
            label: 'MATCH DAY / 比赛日',
          }}
        />

        {!bye && tournament.gameSlug === 'cs2' ? <MatchScorePick matchId={match.id} /> : null}
        {bye ? null : <MatchPrediction matchId={match.id} />}

        {bye ? null : (
          <div className={styles.veto}>
            <MapVeto
              maps={maps}
              teamAName={resolved.a?.tag ?? 'A'}
              teamBName={resolved.b?.tag ?? 'B'}
            />
          </div>
        )}

        {bye ? null : (
          <Comments kind="match" id={match.id} prompt="还没有人留言，来聊聊这场比赛。" />
        )}

        <nav className={styles.contextLinks} aria-label="继续浏览赛事">
          <Link href={`/tournaments/${slug}/schedule`}>
            <span aria-hidden>←</span> 查看赛程
          </Link>
          <Link href={`/tournaments/${slug}/bracket`}>
            查看对阵表 <span aria-hidden>→</span>
          </Link>
        </nav>
      </div>
    </section>
  )
}
