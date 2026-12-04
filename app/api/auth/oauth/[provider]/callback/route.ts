import { NextResponse, type NextRequest } from 'next/server'
import { withPrivateNoStore } from '@/lib/http-cache'
import { AuthAttemptRateLimitError } from '@/lib/identity/internal/auth-attempts'
import { fetchOAuthIdentity, OAuthProviderError } from '@/lib/identity/internal/oauth-code-client'
import { oauthCodeConfig } from '@/lib/identity/internal/oauth-code-config'
import {
  oauthStateCookieName,
  oauthStateCookieOptions,
  readOAuthState,
} from '@/lib/identity/internal/oauth-code-state'
import { isOAuthCodeProvider } from '@/lib/identity/oauth-providers'
import { oauthSuccessTarget, setOAuthSession, signInWithOAuth } from '@/lib/identity/oauth-sign-in'
import { resolveSiteOrigin } from '@/lib/site-config'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> },
) {
  const { provider } = await params
  if (!isOAuthCodeProvider(provider))
    return withPrivateNoStore(new NextResponse(null, { status: 404 }))

  const query = request.nextUrl.searchParams
  const cookieName = oauthStateCookieName(provider)
  const intent = readOAuthState(request.cookies.get(cookieName)?.value, query.getAll('state'))

  function redirect(target: string) {
    const response = withPrivateNoStore(
      NextResponse.redirect(new URL(target, resolveSiteOrigin()), 303),
    )
    response.headers.set('Referrer-Policy', 'no-referrer')
    if (intent) response.cookies.set(cookieName, '', { ...oauthStateCookieOptions, maxAge: 0 })
    return response
  }

  function failure(code: string, retryAfter?: number) {
    const target = new URLSearchParams({ oauthError: code })
    if (intent?.tournamentSlug) target.set('tournamentSlug', intent.tournamentSlug)
    if (intent?.redirectKey) target.set('redirectKey', intent.redirectKey)
    if (intent?.returnTo) target.set('returnTo', intent.returnTo)
    const response = redirect(`/${intent?.from ?? 'login'}?${target}`)
    if (retryAfter) response.headers.set('Retry-After', String(retryAfter))
    return response
  }

  if (!intent) return failure('state')
  const code = query.get('code')
  const issuer = query.get('iss')
  if (query.get('error') === 'access_denied') return failure('cancelled')
  if (
    query.has('error') ||
    query.getAll('code').length !== 1 ||
    !code ||
    !/^[\x21-\x7e]{1,2048}$/.test(code) ||
    (provider === 'discord' && issuer !== null && issuer !== 'https://discord.com')
  ) {
    return failure('state')
  }

  try {
    const config = oauthCodeConfig(provider)
    if (!config) return failure('unavailable')
    const result = await signInWithOAuth(request, async () => ({
      identity: await fetchOAuthIdentity(config, code, intent.verifier),
    }))
    if (!result.ok) return failure('conflict')
    return setOAuthSession(redirect(oauthSuccessTarget(result.created, intent)), result)
  } catch (error) {
    if (error instanceof AuthAttemptRateLimitError) return failure('rate', error.retryAfterSeconds)
    const stage = error instanceof OAuthProviderError ? error.stage : 'site'
    console.error('[identity] OAuth sign-in unavailable', provider, stage)
    return failure('unavailable')
  }
}
