import 'server-only'

import { OAuth2Client } from 'google-auth-library'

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

export async function verifyGoogleCredential(
  credential: string,
  clientId: string,
): Promise<GoogleIdentity | null> {
  try {
    const ticket = await google.verifyIdToken({ idToken: credential, audience: clientId })
    const payload = ticket.getPayload()
    if (
      !payload ||
      typeof payload.sub !== 'string' ||
      !/^[\x21-\x7e]{1,255}$/.test(payload.sub) ||
      !Number.isSafeInteger(payload.exp) ||
      payload.exp * 1000 <= Date.now()
    ) {
      return null
    }

    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : ''
    const validEmail = email.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(email) ? email : null
    const emailVerified = payload.email_verified === true
    return {
      sub: payload.sub,
      email: validEmail,
      emailVerified,
      googleControlsEmail:
        emailVerified &&
        validEmail !== null &&
        (validEmail.endsWith('@gmail.com') ||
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
