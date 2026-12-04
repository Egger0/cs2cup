import 'server-only'

import { bytesToBase64Url } from '../../opaque-token.ts'
import { normalizeOAuthEmail, type OAuthIdentity } from '../oauth-providers.ts'
import { googleOAuthIdentity, verifyGoogleCredential } from './google-token.ts'
import type { OAuthCodeConfig } from './oauth-code-config.ts'

const DISCORD_API = 'https://discord.com/api/v10'
const GITHUB_API = 'https://api.github.com'

export class OAuthProviderError extends Error {
  readonly stage: 'token' | 'profile' | 'emails'

  constructor(stage: OAuthProviderError['stage']) {
    super(`OAuth provider error at ${stage}`)
    this.name = 'OAuthProviderError'
    this.stage = stage
  }
}

export async function oauthAuthorizationUrl(
  config: OAuthCodeConfig,
  state: string,
  verifier: string,
  nonce?: string,
) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const url = new URL(config.authorizationUrl)
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: config.scope,
    state,
    code_challenge: bytesToBase64Url(new Uint8Array(digest)),
    code_challenge_method: 'S256',
  }).toString()
  if (config.provider === 'google' && nonce) url.searchParams.set('nonce', nonce)
  return url
}

function object(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function profileText(value: unknown) {
  return typeof value === 'string' && value.length <= 160 ? value.trim() || null : null
}

function httpsAvatar(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null
  } catch {
    return null
  }
}

async function fetchProviderJson(
  fetcher: typeof fetch,
  stage: OAuthProviderError['stage'],
  url: string,
  init: RequestInit,
) {
  try {
    const response = await fetcher(url, {
      ...init,
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(7_000),
    })
    if (!response.ok) throw new OAuthProviderError(stage)
    const body: unknown = await response.json()
    return { body, headers: response.headers }
  } catch {
    throw new OAuthProviderError(stage)
  }
}

function discordIdentity(value: unknown): OAuthIdentity {
  const user = object(value)
  if (!user || typeof user.id !== 'string' || !/^\d{1,22}$/.test(user.id)) {
    throw new OAuthProviderError('profile')
  }
  const username = profileText(user.username)
  const email = normalizeOAuthEmail(user.email)
  const avatar =
    typeof user.avatar === 'string' && /^(?:a_)?[a-f0-9]{32}$/i.test(user.avatar)
      ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${user.avatar.startsWith('a_') ? 'gif' : 'png'}`
      : null
  return {
    provider: 'discord',
    uid: user.id,
    email,
    verifiedEmail: user.verified === true ? email : null,
    username,
    displayName: profileText(user.global_name) ?? username,
    avatar,
  }
}

async function githubVerifiedEmail(fetcher: typeof fetch, headers: HeadersInit) {
  for (let page = 1; page <= 10; page++) {
    const { body, headers: responseHeaders } = await fetchProviderJson(
      fetcher,
      'emails',
      `${GITHUB_API}/user/emails?per_page=100&page=${page}`,
      { headers },
    )
    if (!Array.isArray(body)) throw new OAuthProviderError('emails')
    for (const value of body) {
      const entry = object(value)
      if (entry?.primary === true && entry.verified === true) {
        return normalizeOAuthEmail(entry.email)
      }
    }
    if (!responseHeaders.get('link')?.includes('rel="next"')) return null
  }
  throw new OAuthProviderError('emails')
}

async function exchangeOAuthCode(
  config: OAuthCodeConfig,
  code: string,
  verifier: string,
  fetcher: typeof fetch,
) {
  const tokenRequest = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    code,
    code_verifier: verifier,
    redirect_uri: config.redirectUri,
  })
  if (config.provider !== 'github') tokenRequest.set('grant_type', 'authorization_code')
  const { body: tokenData } = await fetchProviderJson(fetcher, 'token', config.tokenUrl, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: tokenRequest,
  })
  return object(tokenData)
}

export async function fetchGoogleOAuthSignIn(
  config: OAuthCodeConfig,
  code: string,
  verifier: string,
  nonce: string,
) {
  const token = await exchangeOAuthCode(config, code, verifier, fetch)
  const credential = token?.id_token
  if (typeof credential !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(credential)) {
    throw new OAuthProviderError('token')
  }
  const google = await verifyGoogleCredential(credential, config.clientId, nonce)
  return google
    ? {
        identity: googleOAuthIdentity(google),
        allowCreate: Boolean(google.email && google.emailVerified),
      }
    : null
}

export async function fetchOAuthIdentity(
  config: OAuthCodeConfig,
  code: string,
  verifier: string,
  fetcher: typeof fetch = fetch,
): Promise<OAuthIdentity> {
  if (config.provider === 'google') throw new OAuthProviderError('token')
  const token = await exchangeOAuthCode(config, code, verifier, fetcher)
  if (
    !token ||
    typeof token.access_token !== 'string' ||
    !/^[\x21-\x7e]{1,2048}$/.test(token.access_token) ||
    typeof token.token_type !== 'string' ||
    token.token_type.toLowerCase() !== 'bearer'
  ) {
    throw new OAuthProviderError('token')
  }

  const headers = { Authorization: `Bearer ${token.access_token}`, Accept: 'application/json' }
  if (config.provider === 'discord') {
    const { body } = await fetchProviderJson(fetcher, 'profile', `${DISCORD_API}/users/@me`, {
      headers,
    })
    return discordIdentity(body)
  }

  const githubHeaders = {
    ...headers,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2026-03-10',
    'User-Agent': 'CS2Cup',
  }
  const { body } = await fetchProviderJson(fetcher, 'profile', `${GITHUB_API}/user`, {
    headers: githubHeaders,
  })
  const user = object(body)
  if (!user || typeof user.id !== 'number' || !Number.isSafeInteger(user.id) || user.id < 1) {
    throw new OAuthProviderError('profile')
  }
  const verifiedEmail = await githubVerifiedEmail(fetcher, githubHeaders)
  const username = profileText(user.login)
  return {
    provider: 'github',
    uid: String(user.id),
    email: verifiedEmail ?? normalizeOAuthEmail(user.email),
    verifiedEmail,
    username,
    displayName: profileText(user.name) ?? username,
    avatar: httpsAvatar(user.avatar_url),
  }
}
