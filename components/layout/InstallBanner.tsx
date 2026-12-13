'use client'

import { useEffect, useRef, useState } from 'react'
import { Icon } from '@/components/ui/Icon'
import styles from './InstallBanner.module.css'

const DISMISS_KEY = 'pwa-install-banner-dismissed'

interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>
}

declare global {
  interface Window {
    nbtInstallPrompt?: InstallPromptEvent
  }
}

export function InstallBanner() {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null)
  const [status, setStatus] = useState<'idle' | 'pending' | 'failed'>('idle')
  const hidden = useRef(false)

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)')

    const offerInstall = () => {
      if (hidden.current || standalone.matches) return
      try {
        if (localStorage.getItem(DISMISS_KEY)) return
      } catch {
        // The banner can still be dismissed for this visit when storage is unavailable.
      }
      setInstallPrompt(window.nbtInstallPrompt ?? null)
    }

    const markInstalled = () => {
      hidden.current = true
      setInstallPrompt(null)
      setStatus('idle')
    }

    window.addEventListener('beforeinstallprompt', offerInstall)
    window.addEventListener('appinstalled', markInstalled)
    offerInstall()
    return () => {
      window.removeEventListener('beforeinstallprompt', offerInstall)
      window.removeEventListener('appinstalled', markInstalled)
    }
  }, [])

  function dismiss() {
    hidden.current = true
    delete window.nbtInstallPrompt
    setInstallPrompt(null)
    setStatus('idle')
    try {
      localStorage.setItem(DISMISS_KEY, '1')
    } catch {
      // Keep the banner hidden for this visit.
    }
  }

  async function install() {
    if (!installPrompt || window.nbtInstallPrompt !== installPrompt) return
    delete window.nbtInstallPrompt
    setInstallPrompt(null)
    setStatus('pending')
    try {
      await installPrompt.prompt()
      setStatus('idle')
    } catch {
      if (!hidden.current) setStatus('failed')
    }
  }

  if (!installPrompt && status === 'idle') return null

  const failed = status === 'failed'
  const needsRefresh = failed && !installPrompt
  const failureMessage = needsRefresh ? '安装失败，请刷新页面后重试' : '安装失败，请重试'

  return (
    <section className={styles.banner} aria-label="官网应用安装">
      <div className={styles.copy}>
        <strong>安装电竞社官网</strong>
        <span role="status">{failed ? failureMessage : '从桌面打开赛程和星尘'}</span>
      </div>
      <button
        type="button"
        className={styles.install}
        disabled={status === 'pending'}
        onClick={needsRefresh ? () => window.location.reload() : install}
      >
        {!needsRefresh && <Icon name="download" size={16} />}
        {needsRefresh ? '刷新' : failed ? '重试' : '安装'}
      </button>
      <button type="button" className={styles.close} aria-label="关闭安装提示" onClick={dismiss}>
        <Icon name="close" />
      </button>
    </section>
  )
}
