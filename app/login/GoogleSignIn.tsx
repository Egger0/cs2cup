'use client'

import Script from 'next/script'
import { useRef, useState } from 'react'

import styles from './credential-form.module.css'

interface GoogleId {
  initialize(options: {
    client_id: string
    ux_mode: 'popup'
    callback: (response: { credential?: string }) => void
  }): void
  renderButton(
    element: HTMLElement,
    options: { theme: 'outline'; size: 'large'; text: 'continue_with'; locale: string },
  ): void
}

const FALLBACK_ERROR = 'Google 登录暂时不可用，请稍后重试。'

export function GoogleSignIn({
  clientId,
  redirectKey,
  tournamentSlug,
  returnTo,
}: {
  clientId: string
  redirectKey?: string
  tournamentSlug?: string | null
  returnTo?: string
}) {
  const button = useRef<HTMLDivElement>(null)
  const submitting = useRef(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')

  async function submit({ credential }: { credential?: string }) {
    if (submitting.current) return
    if (!credential) {
      setError('Google 未返回登录凭证，请重新选择账号。')
      return
    }
    submitting.current = true
    setWorking(true)
    setError('')
    try {
      const response = await fetch('/api/auth/google', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential, redirectKey, tournamentSlug, returnTo }),
      })
      const payload = (await response.json().catch(() => null)) as {
        error?: string
        redirectTo?: string
      } | null
      if (!response.ok || !payload?.redirectTo) {
        setError(payload?.error ?? FALLBACK_ERROR)
        return
      }
      window.location.assign(payload.redirectTo)
    } catch {
      setError(FALLBACK_ERROR)
    } finally {
      submitting.current = false
      setWorking(false)
    }
  }

  function renderButton() {
    const element = button.current
    const { google } = window as Window & { google?: { accounts?: { id?: GoogleId } } }
    const id = google?.accounts?.id
    if (!element || !id) {
      setError('无法加载 Google 登录。')
      return
    }
    try {
      element.replaceChildren()
      id.initialize({ client_id: clientId, ux_mode: 'popup', callback: submit })
      id.renderButton(element, {
        theme: 'outline',
        size: 'large',
        text: 'continue_with',
        locale: 'zh-CN',
      })
    } catch {
      setError('无法加载 Google 登录。')
    }
  }

  return (
    <div aria-busy={working}>
      <Script
        src="https://accounts.google.com/gsi/client"
        strategy="afterInteractive"
        onReady={renderButton}
        onError={() => setError('无法加载 Google 登录。')}
      />
      <div ref={button} />
      {working ? <p role="status">正在验证 Google 登录…</p> : null}
      {error ? (
        <p className={styles.formNotice} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}
