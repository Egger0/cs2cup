import type { IdentityDatabase } from './identity/internal/contracts.ts'
import {
  proTeamLogoVersion,
  readProFixtureSnapshot,
  saveProFixtureSnapshot,
  type ProFixture,
} from './pro-fixtures.ts'

const API = 'https://api.pandascore.co/csgo/matches/upcoming'
export const PRO_FIXTURE_CRON = '0,30 * * * *'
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
  league?: { name?: string }
  serie?: { full_name?: string }
  tournament?: { tier?: string; name?: string }
  opponents?: { type: string; opponent?: { id: number; name: string; image_url?: string } }[]
}

export function proLogoObjectKey(teamId: string, version: string) {
  return /^[1-9]\d{0,11}$/.test(teamId) && /^[a-f0-9]{16}$/.test(version)
    ? `pro-team/${teamId}/${version}.img`
    : null
}

export function proLogoSigningPrefix(teamId: string, version: string, contentType: string) {
  return `cs2cup-logo\n${teamId}/${version}\n${contentType}\n`
}

async function fetchFixtures(token: string, now: number, request: typeof fetch) {
  const fixtures = new Map<number, ProFixture>()
  for (let page = 1; page <= 6; page++) {
    const query = new URLSearchParams({
      page: String(page),
      per_page: String(PAGE_SIZE),
      sort: 'scheduled_at,id',
      'range[scheduled_at]': `${new Date(now).toISOString()},${new Date(now + 7 * DAY_MS).toISOString()}`,
    })
    const reply = await request(`${API}?${query}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': JOB_AGENT,
        Accept: 'application/json',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    })
    if (!reply.ok) throw new Error(`PandaScore HTTP ${reply.status}`)
    const rows = (await reply.json()) as VendorFixture[]
    if (!Array.isArray(rows) || rows.length > PAGE_SIZE) throw new Error('Invalid PandaScore page')
    for (const row of rows) {
      if (row.tournament?.tier !== 's' || row.match_type !== 'best_of') continue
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
            },
          ],
        },
        now,
      )
      const item = fixture?.fixtures[0]
      if (item) fixtures.set(row.id, item)
    }
    if (rows.length < PAGE_SIZE) return { syncedAt: now, fixtures: [...fixtures.values()] }
  }
  throw new Error('PandaScore fixture page limit exceeded')
}

export async function syncProFixtures(
  database: IdentityDatabase,
  bucket: ProFixtureLogoBucket,
  token: string,
  request = fetch,
  now = Date.now(),
) {
  const snapshot = await fetchFixtures(token, now, request)
  await saveProFixtureSnapshot(database, snapshot)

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
        redirect: 'error',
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
