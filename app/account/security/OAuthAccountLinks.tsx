'use client'

import { useState } from 'react'
import { GoogleSignIn } from '@/app/login/GoogleSignIn'
import { oauthLinkFeedback } from '@/lib/identity/oauth-link-feedback'
import {
  OAUTH_PROVIDERS,
  OAUTH_PROVIDER_NAMES,
  type OAuthCodeProvider,
  type OAuthProvider,
} from '@/lib/identity/oauth-providers'
import styles from './security.module.css'

export function OAuthAccountLinks({
  links,
  googleClientId,
  codeProviders,
  feedback,
}: {
  links: { provider: OAuthProvider; username: string | null }[]
  googleClientId: string | null
  codeProviders: OAuthCodeProvider[]
  feedback: { provider: OAuthProvider; result?: string | string[] } | null
}) {
  const [pending, setPending] = useState<OAuthProvider | null>(null)
  const [googleNonce, setGoogleNonce] = useState<string | null>(null)
  const [error, setError] = useState('')
  const success =
    !error &&
    feedback?.result === 'linked' &&
    links.some(link => link.provider === feedback.provider)
  const message =
    !error && feedback && (feedback.result !== 'linked' || success)
      ? oauthLinkFeedback(feedback.provider, feedback.result)
      : null

  async function start(provider: OAuthProvider) {
    setPending(provider)
    setError('')
    if (provider === 'google') setGoogleNonce(null)
    const fallback = oauthLinkFeedback(provider, 'unavailable') ?? ''
    try {
      const response = await fetch(`/api/account/security/oauth/${provider}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      })
      const payload = (await response.json().catch(() => null)) as {
        error?: string
        nonce?: string
        authorize?: string
      } | null
      if (!response.ok) {
        setError(payload?.error ?? fallback)
      } else if (provider === 'google' && payload?.nonce) {
        setGoogleNonce(payload.nonce)
      } else if (provider !== 'google' && payload?.authorize) {
        window.location.assign(payload.authorize)
      } else {
        setError(fallback)
      }
    } catch {
      setError(fallback)
    } finally {
      setPending(null)
    }
  }

  return (
    <section id="oauth-accounts" className={styles.section} aria-labelledby="oauth-accounts-title">
      <header>
        <h2 id="oauth-accounts-title">第三方登录</h2>
      </header>
      <p className={styles.explanation}>绑定后可用该平台登录当前账号，平台邮箱可以不同。</p>
      {error || message ? (
        <p className={success ? styles.success : styles.error} role={success ? 'status' : 'alert'}>
          {error || message}
        </p>
      ) : null}
      <ul className={styles.sessionList}>
        {OAUTH_PROVIDERS.map(provider => {
          const name = OAUTH_PROVIDER_NAMES[provider]
          const link = links.find(link => link.provider === provider)
          const available =
            provider === 'google' ? Boolean(googleClientId) : codeProviders.includes(provider)
          return (
            <li key={provider}>
              <div>
                <strong>{name}</strong>
                <span>{link ? '已绑定' : '未绑定'}</span>
                {link?.username ? <small>{link.username}</small> : null}
              </div>
              {!link &&
                (available ? (
                  <div>
                    {provider === 'google' && googleClientId && googleNonce ? (
                      <>
                        <span>选择要绑定的 Google 账号</span>
                        <GoogleSignIn
                          key={googleNonce}
                          clientId={googleClientId}
                          linkNonce={googleNonce}
                        />
                      </>
                    ) : null}
                    <button
                      type="button"
                      disabled={pending !== null}
                      onClick={() => void start(provider)}
                    >
                      {pending === provider
                        ? '正在准备…'
                        : provider === 'google' && googleNonce
                          ? '重新发起绑定'
                          : `绑定 ${name}`}
                    </button>
                  </div>
                ) : (
                  <small>暂不可绑定</small>
                ))}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
