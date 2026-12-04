import 'server-only'

import { OAuth2Client } from 'google-auth-library'
import { normalizeOAuthEmail, oauthProviderUid, type OAuthIdentity } from '../oauth-providers.ts'

const google = new OAuth2Client({
  issuers: ['accounts.google.com', 'https://accounts.google.com'],
  transporterOptions: {
    fetchImplementation: (input, init) => fetch(input, init),
    timeout: 5_000,
    retryConfig: { retry: 0 },
  },
})

export interface GoogleIdentity {
  sub: string
  email: string | null
  emailVerified: boolean
  googleControlsEmail: boolean
  name?: string
  picture?: string
}

export function googleOAuthIdentity(google: GoogleIdentity): OAuthIdentity {
  return {
    provider: 'google',
    uid: google.sub,
    email: google.email,
    verifiedEmail: google.googleControlsEmail ? google.email : null,
    username: google.name,
    displayName: google.name,
  }
}

export async function verifyGoogleCredential(
  credential: string,
  clientId: string,
  nonce?: string,
): Promise<GoogleIdentity | null> {
  try {
    const ticket = await google.verifyIdToken({ idToken: credential, audience: clientId })
    const payload = ticket.getPayload()
    if (
      !payload ||
      !oauthProviderUid(payload.sub) ||
      (nonce !== undefined && payload.nonce !== nonce) ||
      !Number.isSafeInteger(payload.exp) ||
      payload.exp * 1000 <= Date.now()
    ) {
      return null
    }

    const email = normalizeOAuthEmail(payload.email)
    const emailVerified = payload.email_verified === true
    return {
      sub: payload.sub,
      email,
      emailVerified,
      googleControlsEmail:
        emailVerified &&
        email !== null &&
        (email.endsWith('@gmail.com') ||
          (typeof payload.hd === 'string' && Boolean(payload.hd.trim()))),
      name: typeof payload.name === 'string' ? payload.name : undefined,
      picture: typeof payload.picture === 'string' ? payload.picture : undefined,
    }
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith('Failed to retrieve verification certificates:')
    ) {
      throw new Error('Google verification certificates unavailable')
    }
    return null
  }
}
