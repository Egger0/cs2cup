import { isAndroidApp } from '@/lib/android-app'
import { googleClientId } from '@/lib/identity/internal/google-config'
import { enabledOAuthCodeProviders } from '@/lib/identity/internal/oauth-code-config'
import { oauthFeedback } from '@/lib/identity/oauth-feedback'
import { OAUTH_PROVIDER_NAMES } from '@/lib/identity/oauth-providers'
import type { IdentityRedirectKey } from '@/lib/identity/redirects'
import { GoogleSignIn } from './GoogleSignIn'
import styles from './credential-form.module.css'

export async function OAuthSignIn({
  from,
  redirectKey,
  tournamentSlug,
  returnTo,
  error,
}: {
  from: 'login' | 'register'
  redirectKey: IdentityRedirectKey
  tournamentSlug?: string | null
  returnTo?: string
  error?: string | string[]
}) {
  const clientId = (await isAndroidApp()) ? null : googleClientId()
  const providers = enabledOAuthCodeProviders()
  const message = oauthFeedback(error)
  if (!clientId && !providers.length && !message) return null

  const query = new URLSearchParams({ from, redirectKey })
  if (tournamentSlug) query.set('tournamentSlug', tournamentSlug)
  if (returnTo) query.set('returnTo', returnTo)

  return (
    <>
      {from === 'register' && (clientId || providers.length > 0) ? (
        <div className={styles.alternative}>
          <span>或</span>
        </div>
      ) : null}
      <div className={styles.oauthOptions}>
        {message ? (
          <p className={styles.formNotice} role="alert">
            {message}
          </p>
        ) : null}
        {clientId ? (
          <GoogleSignIn
            clientId={clientId}
            redirectKey={redirectKey}
            tournamentSlug={tournamentSlug}
            returnTo={returnTo}
          />
        ) : null}
        {providers.map(provider => (
          <a
            className={styles.oauthButton}
            href={`/api/auth/oauth/${provider}?${query}`}
            key={provider}
          >
            使用 {OAUTH_PROVIDER_NAMES[provider]} 继续
          </a>
        ))}
      </div>
      {from === 'register' && (clientId || providers.length > 0) ? (
        <p>使用第三方账号注册后，可在账号页提交成员资格申请。</p>
      ) : null}
    </>
  )
}
