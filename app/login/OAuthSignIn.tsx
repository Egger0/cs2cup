import type { ComponentProps } from 'react'
import { isAndroidApp } from '@/lib/android-app'
import { oauthCodeConfig } from '@/lib/identity/internal/oauth-code-config'
import { oauthFeedback } from '@/lib/identity/oauth-feedback'
import { OAUTH_PROVIDERS } from '@/lib/identity/oauth-providers'
import type { IdentityRedirectKey } from '@/lib/identity/redirects'
import { OAuthRedirectButtons } from './OAuthRedirectButtons'
import PasskeyLogin from './PasskeyLogin'
import styles from './credential-form.module.css'

export async function OAuthSignIn({
  from,
  redirectKey,
  tournamentSlug,
  returnTo,
  error,
  passkey,
  enableProviders = true,
}: {
  from: 'login' | 'register'
  redirectKey: IdentityRedirectKey
  tournamentSlug?: string | null
  returnTo?: string
  error?: string | string[]
  passkey?: ComponentProps<typeof PasskeyLogin>
  enableProviders?: boolean
}) {
  const androidApp = await isAndroidApp()
  const providers = enableProviders
    ? OAUTH_PROVIDERS.filter(
        provider => !(androidApp && provider === 'google') && oauthCodeConfig(provider) !== null,
      )
    : []
  const message = enableProviders ? oauthFeedback(error) : null
  if (!passkey && !providers.length && !message) return null

  const query = new URLSearchParams({ from, redirectKey })
  if (tournamentSlug) query.set('tournamentSlug', tournamentSlug)
  if (returnTo) query.set('returnTo', returnTo)
  const buttons = providers.length ? (
    <OAuthRedirectButtons providers={providers} query={query.toString()} />
  ) : null

  return (
    <>
      {message ? (
        <p className={`${styles.formNotice} ${styles.oauthNotice}`} role="alert">
          {message}
        </p>
      ) : null}
      {passkey ? (
        <PasskeyLogin {...passkey}>{buttons}</PasskeyLogin>
      ) : buttons ? (
        <div className={styles.oauthOptions}>{buttons}</div>
      ) : null}
      {from === 'register' && buttons ? (
        <>
          <p className={styles.oauthHelp}>使用第三方账号创建后，可在账号页提交成员资格申请。</p>
          <div className={styles.alternative}>
            <span>或</span>
          </div>
        </>
      ) : null}
    </>
  )
}
