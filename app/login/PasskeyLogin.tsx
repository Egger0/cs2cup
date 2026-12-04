'use client'

import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  participantLoginReceiptPath,
  passkeyLoginDeviceFailure,
  passkeyLoginHttpFailure,
  passkeyLoginShouldResumeSession,
  replaceLoginHistory,
  type PasskeyLoginFeedback,
} from '@/lib/passkey-login-recovery'
import { usePasskeyRetryCooldown } from '@/lib/passkey-retry-cooldown'

import styles from './credential-form.module.css'
import recoveryStyles from './passkey-recovery.module.css'

type SupportState = 'checking' | 'supported' | 'unsupported'
type LoginState = 'idle' | 'working'
type AuthenticationOptions = Parameters<typeof startAuthentication>[0]['optionsJSON']

const UNSUPPORTED_RECOVERY = {
  code: 'unsupported',
  title: '这台设备还不能打开通行密钥',
  description: '请使用账号密码登录，或换用支持通行密钥的浏览器或设备。',
}

const PENDING_CLIENT_RECOVERY = {
  code: 'client-required',
  title: '浏览器功能尚未就绪',
  description: '通行密钥登录需要 JavaScript。若此提示持续，请启用页面脚本并刷新，或改用账号密码。',
}

function RecoveryPanel({
  code,
  title,
  description,
  receiptPath,
}: {
  code: string
  title: string
  description: string
  receiptPath: string | null
}) {
  return (
    <div className={recoveryStyles.recovery} data-code={code}>
      <strong>{title}</strong>
      <p>{description}</p>
      {receiptPath ? (
        <a href={receiptPath} className={recoveryStyles.receiptReturn}>
          <span>返回原报名回执</span>
          <span aria-hidden="true">↗</span>
        </a>
      ) : null}
    </div>
  )
}

export default function PasskeyLogin({
  returnTo = '/account',
  unifiedReturnTo = '',
  redirectKey = 'account',
  tournamentSlug = '',
  children,
}: {
  returnTo?: string
  unifiedReturnTo?: string
  redirectKey?: string
  tournamentSlug?: string
  children?: ReactNode
}) {
  const [support, setSupport] = useState<SupportState>('checking')
  const [loginState, setLoginState] = useState<LoginState>('idle')
  const [failure, setFailure] = useState<PasskeyLoginFeedback | null>(null)
  const retryCooldown = usePasskeyRetryCooldown(() => {
    setFailure(current => (current?.action === 'wait' ? null : current))
  })
  const loginInFlight = useRef(false)
  const receiptPath = participantLoginReceiptPath(returnTo)

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (active) setSupport(browserSupportsWebAuthn() ? 'supported' : 'unsupported')
    })
    return () => {
      active = false
    }
  }, [])

  function finishWithFailure(nextFailure: PasskeyLoginFeedback, retryAfter: string | null = null) {
    loginInFlight.current = false
    setFailure(nextFailure)
    if (nextFailure.action === 'wait') {
      retryCooldown.startRetryCooldown(retryAfter)
    } else {
      retryCooldown.clearRetryCooldown()
    }
    setLoginState('idle')
  }

  function handleRejectedResponse(stage: 'options' | 'verification', response: Response) {
    if (passkeyLoginShouldResumeSession(response.status)) {
      replaceLoginHistory(window.location, returnTo)
      return
    }

    const nextFailure = passkeyLoginHttpFailure(stage, response.status)
    finishWithFailure(
      nextFailure,
      nextFailure.action === 'wait' ? response.headers.get('Retry-After') : null,
    )
  }

  async function authenticate() {
    if (support !== 'supported' || loginState === 'working' || loginInFlight.current) return

    loginInFlight.current = true
    setFailure(null)
    retryCooldown.clearRetryCooldown()
    setLoginState('working')
    let requestStage: 'options' | 'verification' = 'options'
    try {
      const query = new URLSearchParams({ redirectKey })
      if (tournamentSlug) query.set('tournamentSlug', tournamentSlug)
      if (unifiedReturnTo) query.set('returnTo', unifiedReturnTo)
      const optionsResponse = await fetch(`/api/auth/passkeys/authenticate/options?${query}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      })
      if (!optionsResponse.ok) {
        handleRejectedResponse('options', optionsResponse)
        return
      }

      const optionsJSON = (await optionsResponse.json()) as AuthenticationOptions
      let authentication: Awaited<ReturnType<typeof startAuthentication>>
      try {
        authentication = await startAuthentication({ optionsJSON })
      } catch (error) {
        finishWithFailure(passkeyLoginDeviceFailure(error))
        return
      }

      requestStage = 'verification'
      const verificationResponse = await fetch('/api/auth/passkeys/authenticate/verify', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(authentication),
      })
      if (!verificationResponse.ok) {
        handleRejectedResponse('verification', verificationResponse)
        return
      }

      const result = (await verificationResponse.json()) as { redirectTo?: string }
      replaceLoginHistory(window.location, result.redirectTo ?? returnTo)
    } catch {
      finishWithFailure(passkeyLoginHttpFailure(requestStage, 0))
    }
  }

  function handlePrimaryAction() {
    if (failure?.action === 'reload') {
      window.location.reload()
      return
    }
    void authenticate()
  }

  const isWorking = loginState === 'working'
  const mustWait = failure?.action === 'wait' && retryCooldown.retryAfterSeconds !== null
  const isUnavailable = support !== 'supported'
  const buttonLabel =
    support === 'checking'
      ? '浏览器功能待确认'
      : support === 'unsupported'
        ? '当前设备暂不可用'
        : isWorking
          ? '正在等待设备确认…'
          : failure?.action === 'reload'
            ? '刷新登录页面'
            : mustWait
              ? `${retryCooldown.retryDelayLabel}后可重试`
              : failure
                ? '重新开始设备确认'
                : '使用通行密钥登录'

  return (
    <div>
      <div className={styles.oauthOptions}>
        <button
          type="button"
          className={styles.oauthButton}
          disabled={isUnavailable || isWorking || mustWait}
          aria-busy={isWorking}
          aria-describedby="passkey-login-status"
          onClick={handlePrimaryAction}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={styles.oauthIcon}
          >
            <path d="M15.5 3.5a5 5 0 0 0-4.7 6.7L4 17v3h3v-3h3v-3l2.8-2.8a5 5 0 1 0 2.7-7.7Z" />
            <path d="M16.5 7.5h.01" />
          </svg>
          <span>{buttonLabel}</span>
        </button>
        {children}
      </div>

      <div
        id="passkey-login-status"
        className={recoveryStyles.status}
        role="status"
        aria-atomic="true"
      >
        {support === 'checking' ? (
          <RecoveryPanel {...PENDING_CLIENT_RECOVERY} receiptPath={receiptPath} />
        ) : null}
        {support === 'unsupported' ? (
          <RecoveryPanel {...UNSUPPORTED_RECOVERY} receiptPath={receiptPath} />
        ) : null}
        {support === 'supported' && failure ? (
          <RecoveryPanel
            code={failure.code}
            title={failure.title}
            description={
              mustWait
                ? `${failure.description} 本页会在${retryCooldown.retryDelayLabel}后自动恢复操作。`
                : failure.description
            }
            receiptPath={receiptPath}
          />
        ) : null}
        {support === 'supported' && isWorking ? (
          <p>设备确认窗口已打开，请在系统界面中继续。</p>
        ) : null}
        {support === 'supported' && loginState === 'idle' && !failure ? (
          <p>已设置过通行密钥？使用指纹、面容或设备解锁，无需输入密码。</p>
        ) : null}
      </div>
    </div>
  )
}
