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
    try {
      localStorage.setItem(DISMISS_KEY, '1')
    } catch {
      // Keep the banner hidden for this visit.
    }
  }

  if (!installPrompt) return null

  return (
    <section className={styles.banner} aria-label="官网应用安装">
      <div className={styles.copy}>
        <strong>安装电竞社官网</strong>
        <span>从桌面打开赛程和星尘</span>
      </div>
      <button
        type="button"
        className={styles.install}
        onClick={() => {
          hidden.current = true
          delete window.nbtInstallPrompt
          setInstallPrompt(null)
          void installPrompt.prompt().catch(() => {})
        }}
      >
        <Icon name="download" size={16} />
        安装
      </button>
      <button type="button" className={styles.close} aria-label="关闭安装提示" onClick={dismiss}>
        <Icon name="close" />
      </button>
    </section>
  )
}
