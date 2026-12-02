import type { IdentityDatabase } from './identity/internal/contracts.ts'
import {
  listProFixtures,
  PRO_FIXTURE_DAYS,
  PRO_FIXTURE_DELAY_MS,
  proTeamLogoVersion,
  readProFixtureSnapshot,
  saveProFixtureSnapshot,
  type ProFixture,
} from './pro-fixtures.ts'

const API = 'https://api.pandascore.co/csgo/matches'
export const PRO_FIXTURE_CRON = '* * * * *'
export const TEAM_LOGO_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
export const TEAM_LOGO_MAX_BYTES = 512 * 1024
const JOB_AGENT = 'CS2Cup-Fixture-Sync/1.0'
const DAY_MS = 86_400_000
const PAGE_SIZE = 100

export interface ProFixtureLogoBucket {
  head(key: string): Promise<unknown>
  put(
    key: string,
    bytes: ArrayBuffer,
    options: { httpMetadata: { contentType: string } },
  ): Promise<unknown>
}

interface VendorFixture {
  id: number
  match_type: string
  number_of_games: number
  scheduled_at: string | null
  status: string
  league?: { name?: string }
  serie?: { full_name?: string }
  tournament?: { tier?: string; name?: string }
  opponents?: { type: string; opponent?: { id: number; name: string; image_url?: string } }[]
  results?: { team_id: number; score: number }[]
}

export function proLogoObjectKey(teamId: string, version: string) {
  return /^[1-9]\d{0,11}$/.test(teamId) && /^[a-f0-9]{16}$/.test(version)
    ? `pro-team/${teamId}/${version}.img`
    : null
}

export function proLogoSigningPrefix(teamId: string, version: string, contentType: string) {
  return `cs2cup-logo\n${teamId}/${version}\n${contentType}\n`
}

async function fetchFixtures(
  kind: 'upcoming' | 'running' | 'past',
  token: string,
  now: number,
  request: typeof fetch,
) {
  const status = kind === 'past' ? 'finished' : kind
  const fixtures = new Map<number, ProFixture>()
  const isotime = (ms: number) => new Date(ms).toISOString()
  for (let page = 1; page <= 6; page++) {
    const query = new URLSearchParams({
      page: String(page),
      per_page: String(PAGE_SIZE),
    })
    if (kind === 'upcoming')
      query.set(
        'range[scheduled_at]',
        `${isotime(now - PRO_FIXTURE_DELAY_MS)},${isotime(now + PRO_FIXTURE_DAYS * DAY_MS)}`,
      )
    if (kind === 'past')
      query.set(
        'range[scheduled_at]',
        `${isotime(now - PRO_FIXTURE_DAYS * DAY_MS)},${isotime(now)}`,
      )
    const reply = await request(`${API}/${kind}?${query}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': JOB_AGENT,
        Accept: 'application/json',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    })
    if (!reply.ok) throw new Error(`PandaScore HTTP ${reply.status}`)
    const rows = (await reply.json()) as VendorFixture[]
    if (!Array.isArray(rows) || rows.length > PAGE_SIZE) throw new Error('Invalid PandaScore page')
    for (const row of rows) {
      if (
        row.tournament?.tier !== 's' ||
        row.match_type !== 'best_of' ||
        row.status !== (kind === 'upcoming' ? 'not_started' : status)
      )
        continue
      const teams =
        row.opponents
          ?.filter(item => item.type === 'Team' && item.opponent)
          .map(item => item.opponent) ?? []
      const fixture = readProFixtureSnapshot(
        {
          source: 'PandaScore',
          synced_at: new Date(now).toISOString(),
          fixtures: [
            {
              external_id: row.id,
              tier: 's',
              league: row.league?.name,
              series: row.serie?.full_name,
              tournament: row.tournament.name,
              scheduled_at: row.scheduled_at,
              best_of: row.number_of_games,
              teams,
              status,
              score:
                status === 'upcoming'
                  ? null
                  : teams.map(
                      team => row.results?.find(result => result.team_id === team?.id)?.score,
                    ),
            },
          ],
        },
        now,
      )
      const item = fixture?.fixtures[0]
      if (item) fixtures.set(row.id, item)
    }
    if (rows.length < PAGE_SIZE) return fixtures
  }
  throw new Error('PandaScore fixture page limit exceeded')
}

export async function syncProFixtures(
  database: IdentityDatabase,
  bucket: ProFixtureLogoBucket,
  token: string,
  request = fetch,
  now = Date.now(),
  scheduled = false,
) {
  const full = !scheduled || new Date(now).getUTCMinutes() % 30 === 0
  if (!full) {
    const { fixtures, syncedAt } = await listProFixtures(database, now)
    if (
      syncedAt &&
      !fixtures.some(
        match =>
          match.status === 'running' ||
          (match.status === 'upcoming' && Date.parse(match.scheduled_at) <= now + 60_000),
      )
    )
      return null
  }
  const upcoming = await fetchFixtures('upcoming', token, now, request)
  const running = await fetchFixtures('running', token, now, request)
  const past = await fetchFixtures('past', token, now, request)
  const snapshot = {
    syncedAt: now,
    fixtures: [...new Map([...upcoming, ...running, ...past]).values()],
  }
  await saveProFixtureSnapshot(database, snapshot)

  if (!full) return { matches: snapshot.fixtures.length, cached: 0, written: 0, failed: 0 }
  const logos = new Map<string, string>()
  for (const team of snapshot.fixtures.flatMap(match => match.teams)) {
    if (!team.image_url) continue
    const key = proLogoObjectKey(String(team.id), proTeamLogoVersion(team.image_url))
    if (key) logos.set(key, team.image_url)
  }
  let cached = 0
  let written = 0
  let failed = 0
  for (const [key, source] of logos) {
    if (written + failed >= 20) break
    try {
      if (await bucket.head(key)) {
        cached++
        continue
      }
      const response = await request(source, {
        headers: { 'User-Agent': JOB_AGENT, Accept: 'image/png,image/webp,image/jpeg,image/gif' },
        redirect: 'manual',
        signal: AbortSignal.timeout(6000),
      })
      const contentType = response.headers.get('content-type')?.split(';', 1)[0] ?? ''
      if (
        !response.ok ||
        !TEAM_LOGO_TYPES.includes(contentType) ||
        Number(response.headers.get('content-length')) > TEAM_LOGO_MAX_BYTES
      )
        throw new Error(`Unexpected logo response ${response.status}`)
      const body = await response.arrayBuffer()
      if (!body.byteLength || body.byteLength > TEAM_LOGO_MAX_BYTES)
        throw new Error('Invalid logo size')
      await bucket.put(key, body, { httpMetadata: { contentType } })
      written++
    } catch (error) {
      console.warn('[pro-fixtures] logo sync failed', { key, error })
      failed++
    }
  }
  return { matches: snapshot.fixtures.length, cached, written, failed }
}
