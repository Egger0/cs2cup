import 'server-only'

import { resolveSiteOrigin } from '../../site-config.ts'
import { OAUTH_CODE_PROVIDERS, type OAuthProvider } from '../oauth-providers.ts'
import { googleClientId } from './google-config.ts'

const PROVIDERS = {
  google: {
    authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    scope: 'openid email profile',
  },
  discord: {
    authorizationUrl: 'https://discord.com/oauth2/authorize',
    tokenUrl: 'https://discord.com/api/v10/oauth2/token',
    scope: 'identify email',
  },
  github: {
    authorizationUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    scope: 'read:user user:email',
  },
} as const

export function oauthCodeConfig(
  provider: OAuthProvider,
  env: Record<string, string | undefined> = process.env,
) {
  const prefix = provider.toUpperCase()
  const clientId = provider === 'google' ? googleClientId(env) : env[`${prefix}_CLIENT_ID`]?.trim()
  const clientSecret = env[`${prefix}_CLIENT_SECRET`]?.trim()
  const redirectUri = env[`${prefix}_REDIRECT_URI`]?.trim()
  if (!clientId || !clientSecret || !redirectUri) return null

  const origin = resolveSiteOrigin(env.NEXT_PUBLIC_SITE_URL)
  const url = new URL(origin)
  if (
    (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) ||
    redirectUri !== `${origin}/api/auth/oauth/${provider}/callback`
  ) {
    return null
  }
  return { ...PROVIDERS[provider], provider, clientId, clientSecret, redirectUri }
}

export function enabledOAuthCodeProviders() {
  return OAUTH_CODE_PROVIDERS.filter(provider => oauthCodeConfig(provider) !== null)
}

export type OAuthCodeConfig = NonNullable<ReturnType<typeof oauthCodeConfig>>
