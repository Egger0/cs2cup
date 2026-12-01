import { getCloudflareContext } from '@opennextjs/cloudflare'
import { cloudflareBindings } from '@/lib/cloudflare-bindings'
import { boundedRequestBytes } from '@/lib/identity/internal/http'
import { listProFixtures, proTeamLogoVersion } from '@/lib/pro-fixtures'
import { getObject, putObject } from '@/lib/storage'

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

function imageResponse(body: ArrayBuffer, contentType: string) {
  return new Response(body, {
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=604800, immutable',
    },
  })
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ teamId: string; version: string }> },
) {
  const { teamId, version } = await params
  if (!/^[1-9]\d{0,11}$/.test(teamId) || !/^[a-f0-9]{16}$/.test(version)) {
    return new Response(null, { status: 404 })
  }
  const key = `pro-team/${teamId}/${version}.img`
  const stored = await getObject(key).catch(() => null)
  if (stored && IMAGE_TYPES.includes(stored.contentType)) {
    return imageResponse(new Uint8Array(stored.body).buffer, stored.contentType)
  }

  const { fixtures } = await listProFixtures(cloudflareBindings().db)
  const source = fixtures
    .flatMap(match => match.teams)
    .find(
      team =>
        team.id === Number(teamId) &&
        team.image_url &&
        proTeamLogoVersion(team.image_url) === version,
    )?.image_url
  if (!source) return new Response(null, { status: 404 })

  try {
    const logo = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(6000) })
    const contentType = logo.headers.get('content-type')?.split(';', 1)[0] ?? ''
    if (!logo.ok || !IMAGE_TYPES.includes(contentType)) return new Response(null, { status: 404 })
    const body = Buffer.from(await boundedRequestBytes(logo, 512 * 1024))
    getCloudflareContext().ctx.waitUntil(putObject(key, body, contentType).catch(() => undefined))
    return imageResponse(new Uint8Array(body).buffer, contentType)
  } catch {
    return new Response(null, { status: 502 })
  }
}
