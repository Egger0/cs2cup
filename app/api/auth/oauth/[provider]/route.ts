import { NextResponse, type NextRequest } from 'next/server'
import { withPrivateNoStore } from '@/lib/http-cache'
import { oauthAuthorizationUrl } from '@/lib/identity/internal/oauth-code-client'
import { oauthCodeConfig } from '@/lib/identity/internal/oauth-code-config'
import {
  createOAuthState,
  oauthStateCookieName,
  oauthStateCookieOptions,
} from '@/lib/identity/internal/oauth-code-state'
import { isOAuthProvider } from '@/lib/identity/oauth-providers'
import { resolveSiteOrigin } from '@/lib/site-config'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> },
) {
  const { provider } = await params
  if (!isOAuthProvider(provider)) return withPrivateNoStore(new NextResponse(null, { status: 404 }))
  const fetchSite = request.headers.get('sec-fetch-site')
  if (fetchSite && !['same-origin', 'none'].includes(fetchSite)) {
    return withPrivateNoStore(new NextResponse(null, { status: 403 }))
  }

  const state = createOAuthState(request.nextUrl.searchParams)
  const config = oauthCodeConfig(provider)
  if (!config) {
    return withPrivateNoStore(
      NextResponse.redirect(
        new URL(`/${state.from}?oauthError=unavailable`, resolveSiteOrigin()),
        303,
      ),
    )
  }
  const response = withPrivateNoStore(
    NextResponse.redirect(
      await oauthAuthorizationUrl(config, state.state, state.verifier, state.nonce),
      303,
    ),
  )
  response.headers.set('Referrer-Policy', 'no-referrer')
  response.cookies.set(
    oauthStateCookieName(provider),
    JSON.stringify(state),
    oauthStateCookieOptions,
  )
  return response
}
