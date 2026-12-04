import { NextResponse, type NextRequest } from 'next/server'
import { cloudflareBindings } from '@/lib/cloudflare-bindings'
import { withPrivateNoStore } from '@/lib/http-cache'
import { AuthAttemptRateLimitError } from '@/lib/identity/internal/auth-attempts'
import {
  linkOAuthAccount,
  oauthLinkSessionError,
} from '@/lib/identity/internal/oauth-account-links'
import {
  fetchGoogleOAuthSignIn,
  fetchOAuthIdentity,
  OAuthProviderError,
} from '@/lib/identity/internal/oauth-code-client'
import { oauthCodeConfig } from '@/lib/identity/internal/oauth-code-config'
import {
  oauthLinkCookieName,
  oauthStateCookieName,
  oauthStateCookieOptions,
  readOAuthLinkState,
  readOAuthState,
} from '@/lib/identity/internal/oauth-code-state'
import { getAuthContext, IDENTITY_SESSION_COOKIE_NAME } from '@/lib/identity/kernel'
import { oauthLinkTarget } from '@/lib/identity/oauth-link-feedback'
import { isOAuthProvider } from '@/lib/identity/oauth-providers'
import { oauthSuccessTarget, setOAuthSession, signInWithOAuth } from '@/lib/identity/oauth-sign-in'
import { resolveSiteOrigin } from '@/lib/site-config'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> },
) {
  const { provider: name } = await params
  if (!isOAuthProvider(name)) return withPrivateNoStore(new NextResponse(null, { status: 404 }))
  const provider = name

  const query = request.nextUrl.searchParams
  const cookieName = oauthStateCookieName(provider)
  const linkCookieName = oauthLinkCookieName(provider)
  const linkCookie = provider === 'google' ? undefined : request.cookies.get(linkCookieName)?.value
  const states = query.getAll('state')
  const link = readOAuthLinkState(linkCookie, states)
  const intent = readOAuthState(request.cookies.get(cookieName)?.value, states)

  function redirect(target: string) {
    const response = withPrivateNoStore(
      NextResponse.redirect(new URL(target, resolveSiteOrigin()), 303),
    )
    response.headers.set('Referrer-Policy', 'no-referrer')
    const consumedCookie = link ? linkCookieName : intent ? cookieName : null
    if (consumedCookie)
      response.cookies.set(consumedCookie, '', { ...oauthStateCookieOptions, maxAge: 0 })
    return response
  }

  function failure(code: string, retryAfter?: number) {
    if (link || (!intent && linkCookie)) return redirect(oauthLinkTarget(provider, code))
    const target = new URLSearchParams({ oauthError: code })
    if (intent?.tournamentSlug) target.set('tournamentSlug', intent.tournamentSlug)
    if (intent?.redirectKey) target.set('redirectKey', intent.redirectKey)
    if (intent?.returnTo) target.set('returnTo', intent.returnTo)
    const response = redirect(`/${intent?.from ?? 'login'}?${target}`)
    if (retryAfter) response.headers.set('Retry-After', String(retryAfter))
    return response
  }

  if (!link && !intent) return failure('state')
  if (provider === 'google' && !intent?.nonce) return failure('state')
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
    if (link) {
      const context = await getAuthContext({
        token: request.cookies.get(IDENTITY_SESSION_COOKIE_NAME)?.value ?? null,
      })
      if (context.kind === 'anonymous') return failure('session')
      const denied = oauthLinkSessionError(context, link.sessionId)
      if (denied) return failure(denied)
      const identity = await fetchOAuthIdentity(config, code, link.verifier)
      const result = await linkOAuthAccount(cloudflareBindings().db, context, identity)
      return redirect(oauthLinkTarget(provider, result))
    }
    if (!intent) return failure('state')
    const result = await signInWithOAuth(request, async () =>
      provider === 'google' && intent.nonce
        ? fetchGoogleOAuthSignIn(config, code, intent.verifier, intent.nonce)
        : { identity: await fetchOAuthIdentity(config, code, intent.verifier) },
    )
    if (!result.ok && result.reason === 'unverified_email') return failure('unverified_email')
    if (!result.ok && result.reason === 'invalid_credential') return failure('invalid_credential')
    if (!result.ok) return failure(result.reason === 'unlinked' ? 'unlinked' : 'conflict')
    return setOAuthSession(redirect(oauthSuccessTarget(result.created, intent)), result)
  } catch (error) {
    if (error instanceof AuthAttemptRateLimitError) return failure('rate', error.retryAfterSeconds)
    const stage = error instanceof OAuthProviderError ? error.stage : 'site'
    console.error('[identity] OAuth callback unavailable', provider, stage)
    return failure('unavailable')
  }
}
