import { cloudflareEnvironment } from '@/lib/cloudflare-bindings'
import { boundedRequestBytes } from '@/lib/identity/internal/http'
import {
  readProFixtureSnapshot,
  saveProFixtureSnapshot,
  validFixtureSignature,
} from '@/lib/pro-fixtures'

export async function POST(request: Request) {
  const environment = cloudflareEnvironment()
  const publicKey = environment.PRO_FIXTURES_PUBLIC_KEY
  const database = environment.CS2CUP_DB
  if (!publicKey || !database) return new Response(null, { status: 503 })
  const signature = request.headers.get('x-fixture-signature') ?? ''
  if (!/^[a-f0-9]{128}$/i.test(signature)) return new Response(null, { status: 403 })

  let body: Uint8Array
  try {
    body = await boundedRequestBytes(request, 256 * 1024)
  } catch {
    return new Response(null, { status: 413 })
  }
  if (!validFixtureSignature(publicKey, body, signature)) return new Response(null, { status: 403 })

  let input: unknown
  try {
    input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body))
  } catch {
    return new Response(null, { status: 400 })
  }
  const snapshot = readProFixtureSnapshot(input)
  if (!snapshot) return new Response(null, { status: 400 })
  await saveProFixtureSnapshot(database, snapshot)
  return new Response(null, { status: 204 })
}
