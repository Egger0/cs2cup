'use client'

import Image from 'next/image'
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { OAUTH_PROVIDER_NAMES, type OAuthProvider } from '@/lib/identity/oauth-providers'
import styles from './credential-form.module.css'

const marks: Record<OAuthProvider, string> = {
  google: '/brand/google-g.svg',
  discord: '/brand/discord-clyde.svg',
  github: '/brand/github-mark.svg',
}

export function OAuthRedirectButtons({
  providers,
  query,
}: {
  providers: OAuthProvider[]
  query: string
}) {
  const navigating = useRef(false)
  const [pending, setPending] = useState<OAuthProvider | null>(null)
  const [inApp, setInApp] = useState(false)

  useEffect(() => {
    Promise.resolve().then(() => {
      setInApp(
        /MicroMessenger|\bQQ\/|MQQBrowser.*\b(?:V1_AND_SQ|V1_IPH_SQ)\b/i.test(navigator.userAgent),
      )
    })
    function resetNavigation() {
      navigating.current = false
      setPending(null)
    }
    window.addEventListener('pageshow', resetNavigation)
    return () => window.removeEventListener('pageshow', resetNavigation)
  }, [])

  function begin(event: MouseEvent<HTMLAnchorElement>, provider: OAuthProvider) {
    if (navigating.current) {
      event.preventDefault()
      return
    }
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    const destination = event.currentTarget.href
    navigating.current = true
    setPending(provider)
    window.requestAnimationFrame(() => window.location.assign(destination))
  }

  return (
    <>
      {providers.map(provider => (
        <a
          key={provider}
          className={styles.oauthButton}
          href={`/api/auth/oauth/${provider}?${query}`}
          aria-disabled={pending !== null || undefined}
          aria-busy={pending === provider || undefined}
          tabIndex={pending !== null ? -1 : undefined}
          onClick={event => begin(event, provider)}
          onAuxClick={event => {
            if (navigating.current) event.preventDefault()
          }}
        >
          <Image src={marks[provider]} alt="" width={20} height={20} className={styles.oauthIcon} />
          {pending === provider
            ? `正在前往 ${OAUTH_PROVIDER_NAMES[provider]}…`
            : `使用 ${OAUTH_PROVIDER_NAMES[provider]} 继续`}
        </a>
      ))}
      {inApp && providers.includes('google') ? (
        <p className={styles.browserHint}>
          使用 Google 登录时，请点击右上角菜单，选择「在默认浏览器中打开」。
          {providers.includes('discord') || providers.includes('github')
            ? `也可以直接使用 ${providers
                .filter(provider => provider !== 'google')
                .map(provider => OAUTH_PROVIDER_NAMES[provider])
                .join(' 或 ')} 登录。`
            : null}
        </p>
      ) : null}
    </>
  )
}
