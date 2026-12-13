import { createHash, createPublicKey, verify } from 'node:crypto'
import type { IdentityDatabase } from './identity/internal/contracts.ts'

export interface ProTeam {
  id: number
  name: string
  image_url?: string
}

export interface ProFixture {
  external_id: number
  tier: 's'
  league: string
  series: string | null
  tournament: string
  scheduled_at: string
  finishedAt?: number
  round?: string
  best_of: number
  teams: [ProTeam, ProTeam]
  status: 'upcoming' | 'running' | 'finished'
  score: [number, number] | null
}

const MAX_FIXTURES = 600
const DAY_MS = 86_400_000
export const PRO_FIXTURE_DAYS = 7
export const PRO_FIXTURE_DELAY_MS = 6 * 60 * 60_000

function record(input: unknown): Record<string, unknown> | null {
  return input !== null && typeof input === 'object' && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : null
}

function positiveInteger(input: unknown): input is number {
  return typeof input === 'number' && Number.isSafeInteger(input) && input > 0
}

function normalizedName(input: unknown) {
  if (typeof input !== 'string') return null
  const name = input.trim().replace(/[\u0000-\u001f\u007f]/g, ' ')
  return name && name.length <= 150 ? name : null
}

function safeLogoUrl(id: number, input: unknown) {
  if (typeof input !== 'string' || input.length > 300) return null
  try {
    const url = new URL(input)
    const prefix = `/images/team/image/${id}/`
    return url.origin === 'https://cdn-api.pandascore.co' &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      url.pathname.startsWith(prefix) &&
      /^[^/]+\.(?:png|jpe?g|gif|webp)$/i.test(url.pathname.slice(prefix.length))
      ? url.href
      : null
  } catch {
    return null
  }
}

export function proTeamLogoVersion(url: string) {
  return createHash('sha256').update(url).digest('hex').slice(0, 16)
}

export function proTeamLogoHref(team: ProTeam) {
  return team.image_url
    ? `/api/pro-fixtures/logos/${team.id}/${proTeamLogoVersion(team.image_url)}`
    : null
}

export function proFixtureTeamLogos(fixtures: ProFixture[]) {
  const logos = new Map<string, string>()
  for (const fixture of fixtures) {
    for (const team of fixture.teams) {
      const href = proTeamLogoHref(team)
      if (href) logos.set(String(team.id), href)
    }
  }
  return logos
}

function team(input: unknown): ProTeam | null {
  const value = record(input)
  const name = normalizedName(value?.name)
  if (!value || !positiveInteger(value.id) || !name) return null
  const url = safeLogoUrl(value.id, value.image_url)
  return { id: value.id, name, ...(url ? { image_url: url } : {}) }
}

export function validFixtureSignature(publicKey: string, body: Uint8Array, signature: string) {
  if (!/^[a-f0-9]{128}$/i.test(signature)) return false
  try {
    const key = createPublicKey({
      key: Buffer.from(publicKey, 'base64'),
      format: 'der',
      type: 'spki',
    })
    return (
      key.asymmetricKeyType === 'ed25519' && verify(null, body, key, Buffer.from(signature, 'hex'))
    )
  } catch {
    return false
  }
}

export function readProFixtureSnapshot(input: unknown, now = Date.now()) {
  const snapshot = record(input)
  if (
    !snapshot ||
    snapshot.source !== 'PandaScore' ||
    typeof snapshot.synced_at !== 'string' ||
    !Array.isArray(snapshot.fixtures) ||
    snapshot.fixtures.length > MAX_FIXTURES
  )
    return null

  const syncedAt = Date.parse(snapshot.synced_at)
  if (!Number.isFinite(syncedAt) || syncedAt < now - 2 * 60 * 60_000 || syncedAt > now + 2 * 60_000)
    return null

  const fixtures: ProFixture[] = []
  const seen = new Set<number>()
  for (const input of snapshot.fixtures) {
    const row = record(input)
    if (
      !row ||
      row.tier !== 's' ||
      !positiveInteger(row.external_id) ||
      seen.has(row.external_id) ||
      typeof row.scheduled_at !== 'string' ||
      ![1, 3, 5, 7, 9].includes(row.best_of as number) ||
      !Array.isArray(row.teams) ||
      row.teams.length !== 2
    )
      return null
    const scheduledAt = Date.parse(row.scheduled_at)
    const league = normalizedName(row.league)
    const tournament = normalizedName(row.tournament)
    const a = team(row.teams[0])
    const b = team(row.teams[1])
    const status = row.status ?? 'upcoming'
    const need = Math.floor(Number(row.best_of) / 2) + 1
    if (
      !league ||
      !tournament ||
      !a ||
      !b ||
      a.id === b.id ||
      !Number.isFinite(scheduledAt) ||
      (status !== 'upcoming' && status !== 'running' && status !== 'finished') ||
      scheduledAt <
        syncedAt - (status === 'upcoming' ? PRO_FIXTURE_DELAY_MS : PRO_FIXTURE_DAYS * DAY_MS) ||
      scheduledAt > syncedAt + (status === 'upcoming' ? PRO_FIXTURE_DAYS * DAY_MS : 0)
    )
      return null
    let score: [number, number] | null = null
    if (status !== 'upcoming' && Array.isArray(row.score) && row.score.length === 2) {
      const [left, right] = row.score
      if (
        Number.isInteger(left) &&
        Number.isInteger(right) &&
        left >= 0 &&
        right >= 0 &&
        (status === 'running'
          ? Math.max(left, right) < need
          : Math.max(left, right) === need && left !== right)
      )
        score = [left, right]
    }
    seen.add(row.external_id)
    fixtures.push({
      external_id: row.external_id,
      tier: 's',
      league,
      tournament,
      series: normalizedName(row.series),
      scheduled_at: new Date(scheduledAt).toISOString(),
      best_of: row.best_of as number,
      teams: [a, b],
      status,
      score,
    })
  }
  return { syncedAt, fixtures }
}

export async function listProFixtures(database: IdentityDatabase, now = Date.now()) {
  const snapshot = await database
    .prepare(
      'SELECT synced_at AS syncedAt, fixtures_json AS fixtures FROM pro_fixture_snapshot WHERE id = 1',
    )
    .bind()
    .first<{ syncedAt: number; fixtures: string }>()
  if (!snapshot) return { syncedAt: null, fixtures: [] as ProFixture[] }
  const fixtures = (JSON.parse(snapshot.fixtures) as ProFixture[])
    .map(match => ({ ...match, status: match.status ?? 'upcoming', score: match.score ?? null }))
    .filter(
      match =>
        match.tier === 's' &&
        Date.parse(match.scheduled_at) >=
          now - (match.status === 'upcoming' ? PRO_FIXTURE_DELAY_MS : PRO_FIXTURE_DAYS * DAY_MS),
    )
    .sort((left, right) => left.scheduled_at.localeCompare(right.scheduled_at))
  return { syncedAt: snapshot.syncedAt, fixtures }
}

export async function saveProFixtureSnapshot(
  database: IdentityDatabase,
  snapshot: NonNullable<ReturnType<typeof readProFixtureSnapshot>>,
) {
  await database
    .prepare(
      `INSERT INTO pro_fixture_snapshot (id, synced_at, fixtures_json) VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET synced_at = excluded.synced_at, fixtures_json = excluded.fixtures_json
         WHERE excluded.synced_at > pro_fixture_snapshot.synced_at`,
    )
    .bind(snapshot.syncedAt, JSON.stringify(snapshot.fixtures))
    .run()
}
