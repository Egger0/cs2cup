import { cloudflareEnvironment } from '@/lib/cloudflare-bindings'
import { boundedRequestBytes } from '@/lib/identity/internal/http'
import {
  proLogoObjectKey,
  proLogoSigningPrefix,
  TEAM_LOGO_MAX_BYTES,
  TEAM_LOGO_TYPES,
} from '@/lib/pro-fixture-sync'
import { validFixtureSignature } from '@/lib/pro-fixtures'
import { getObject, putObject } from '@/lib/storage'

type LogoRoute = { params: Promise<{ teamId: string; version: string }> }

function logoNotFound() {
  return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } })
}

export async function GET(_request: Request, { params }: LogoRoute) {
  const { teamId, version } = await params
  const key = proLogoObjectKey(teamId, version)
  if (!key) return logoNotFound()
  const stored = await getObject(key).catch(() => null)
  if (!stored || !TEAM_LOGO_TYPES.includes(stored.contentType)) return logoNotFound()
  return new Response(new Uint8Array(stored.body).buffer, {
    headers: {
      'Content-Type': stored.contentType,
      'Cache-Control': 'public, max-age=604800, immutable',
    },
  })
}

export async function PUT(request: Request, { params }: LogoRoute) {
  const { teamId, version } = await params
  const key = proLogoObjectKey(teamId, version)
  const publicKey = cloudflareEnvironment().PRO_FIXTURES_PUBLIC_KEY
  const signature = request.headers.get('x-fixture-signature') ?? ''
  const contentType = request.headers.get('content-type') ?? ''
  if (!key || !publicKey || !/^[a-f0-9]{128}$/i.test(signature)) {
    return new Response(null, { status: 403 })
  }
  if (!TEAM_LOGO_TYPES.includes(contentType)) return new Response(null, { status: 415 })
  let bytes: Uint8Array
  try {
    bytes = await boundedRequestBytes(request, TEAM_LOGO_MAX_BYTES)
  } catch {
    return new Response(null, { status: 413 })
  }
  const signed = Buffer.concat([
    Buffer.from(proLogoSigningPrefix(teamId, version, contentType)),
    bytes,
  ])
  if (!validFixtureSignature(publicKey, signed, signature))
    return new Response(null, { status: 403 })
  await putObject(key, Buffer.from(bytes), contentType)
  return new Response(null, { status: 204 })
}
