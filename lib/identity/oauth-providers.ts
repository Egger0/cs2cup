export const OAUTH_CODE_PROVIDERS = ['discord', 'github'] as const
export const OAUTH_PROVIDERS = ['google', ...OAUTH_CODE_PROVIDERS] as const

export type OAuthCodeProvider = (typeof OAUTH_CODE_PROVIDERS)[number]
export type OAuthProvider = 'google' | OAuthCodeProvider

export const OAUTH_PROVIDER_NAMES: Record<OAuthProvider, string> = {
  google: 'Google',
  discord: 'Discord',
  github: 'GitHub',
}

export function isOAuthCodeProvider(value: string): value is OAuthCodeProvider {
  return OAUTH_CODE_PROVIDERS.some(provider => provider === value)
}

export function isOAuthProvider(value: string): value is OAuthProvider {
  return value === 'google' || isOAuthCodeProvider(value)
}

export function oauthProviderUid(value: unknown): value is string {
  return typeof value === 'string' && /^[\x21-\x7e]{1,255}$/.test(value)
}

export function normalizeOAuthEmail(value: unknown) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return email.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(email) ? email : null
}

export interface OAuthIdentity {
  provider: OAuthProvider
  uid: string
  email: string | null
  verifiedEmail: string | null
  username?: string | null
  displayName?: string | null
  avatar?: string | null
}
