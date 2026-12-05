import { groupByRound, indexMatches, indexTeams, isByeMatch, resolveMatch } from './bracket.ts'
import type { Match, PublicTeam, Tournament } from './types.ts'

export interface RoadTeam {
  name: string
  out: boolean
}

export interface RoadRound {
  label: string
  matches: [RoadTeam, RoadTeam][]
}

export type HomeRoad =
  | { kind: 'live'; title: string; slug: string; rounds: RoadRound[]; champion: string | null }
  | { kind: 'past'; title: string; slug: string; champion: string }

export function homeRoad(
  current: Tournament | null,
  matches: Match[],
  teams: PublicTeam[],
  tournaments: Tournament[],
): HomeRoad | null {
  const rounds = current
    ? liveRounds(
        matches.filter(match => !isByeMatch(match)),
        teams,
      )
    : []
  if (current && rounds.length) {
    const final = groupByRound(matches).at(-1)?.matches
    const winner = final?.length === 1 ? final[0]!.winnerTeamId : null
    return {
      kind: 'live',
      title: current.title,
      slug: current.slug,
      rounds,
      champion: winner === null ? null : (teams.find(team => team.id === winner)?.name ?? null),
    }
  }
  const past = tournaments
    .filter(tournament => tournament.status === 'finished' && tournament.championName)
    .sort((a, b) => b.season.localeCompare(a.season) || b.edition - a.edition)[0]
  return past
    ? { kind: 'past', title: past.title, slug: past.slug, champion: past.championName! }
    : null
}

function liveRounds(matches: Match[], teams: PublicTeam[]): RoadRound[] {
  const byId = indexMatches(matches)
  const byTeam = indexTeams(teams)
  return groupByRound(matches).map(({ label, matches: round }) => ({
    label,
    matches: round.map(match => {
      const { a, b, winner } = resolveMatch(match, byId, byTeam)
      const side = (team: typeof a): RoadTeam => ({
        name: team?.name ?? '待定',
        out: Boolean(winner && team && winner.id !== team.id),
      })
      return [side(a), side(b)]
    }),
  }))
}
