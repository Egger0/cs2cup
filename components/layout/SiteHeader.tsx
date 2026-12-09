'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { GlassFill } from '@/components/ui/GlassFill'
import type { SiteSetting } from '@/lib/types'
import { AccountPortal } from './AccountPortal'
import { SiteHeaderFallback, type SiteNavLink } from './SiteHeaderFallback'
import styles from './SiteHeader.module.css'
import { HeaderSearch } from './HeaderSearch'
import { PrimaryNav } from './PrimaryNav'
import { StarMap } from './StarMap'
import { TabBar } from './TabBar'

export interface SiteHeaderProps {
  setting: SiteSetting
  links: SiteNavLink[]
  accountLink: SiteNavLink
}

function controlFitsViewport(button: HTMLButtonElement) {
  const { left, top, right, bottom } = button.getBoundingClientRect()
  return left >= 0 && top >= 0 && right <= window.innerWidth && bottom <= window.innerHeight
}

export function SiteHeader({ setting, links, accountLink }: SiteHeaderProps) {
  const pathname = usePathname()
  const [{ open, instant }, setMenu] = useState({ open: false, instant: false })
  const [clientReady, setClientReady] = useState(false)
  const brandRef = useRef<HTMLAnchorElement>(null)
  const headerRef = useRef<HTMLElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const desktopToggleRef = useRef<HTMLButtonElement>(null)
  const moreRef = useRef<HTMLButtonElement>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const restoreFocus = useRef(false)
  const brandName = setting.clubName === '宁波理工电竞社' ? '宁理电竞社' : setting.clubName
  const usesDefaultMark = !setting.logoUrl || setting.logoUrl === '/brand/club-logo.jpg'
  const active = links.reduce((best, link, index) => {
    const target = link.href.split('#', 1)[0]!
    const hit = link.href.includes('#')
      ? pathname === target
      : pathname === target || pathname.startsWith(`${target}/`)
    return hit && (best < 0 || link.href.length > links[best]!.href.length) ? index : best
  }, -1)

  useEffect(() => {
    let alive = true
    Promise.resolve().then(() => {
      if (alive) setClientReady(true)
    })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    let last = window.scrollY
    const root = document.documentElement
    const update = () => {
      const y = window.scrollY
      if (y > 8) root.dataset.scrolled = ''
      else delete root.dataset.scrolled
      const down = y > last + 6 && y > 120
      const up = y < last - 6 || y < 24
      if (down && !headerRef.current?.contains(document.activeElement))
        root.dataset.headerHidden = ''
      else if (up) delete root.dataset.headerHidden
      if (down || up) last = y
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    return () => {
      window.removeEventListener('scroll', update)
      delete root.dataset.headerHidden
      delete root.dataset.scrolled
    }
  }, [])

  const closeMenu = useCallback((instant: boolean) => {
    restoreFocus.current = true
    setMenu({ open: false, instant })
  }, [])

  useEffect(() => {
    const close = () => setMenu({ open: false, instant: true })
    window.addEventListener('popstate', close)
    return () => {
      window.removeEventListener('popstate', close)
      delete document.documentElement.dataset.directoryGutter
    }
  }, [])

  useLayoutEffect(() => {
    const root = document.documentElement
    if (open) {
      const previousOverflow = root.style.overflow
      const inertTargets = document.querySelectorAll<HTMLElement>('main, footer, .skip')
      root.style.overflow = 'hidden'
      inertTargets.forEach(element => {
        element.inert = true
      })
      return () => {
        root.style.overflow = previousOverflow
        inertTargets.forEach(element => {
          element.inert = false
        })
      }
    }

    const update = () =>
      root.toggleAttribute('data-directory-gutter', root.clientWidth < window.innerWidth)
    const resizeObserver = new ResizeObserver(update)
    update()
    resizeObserver.observe(root)
    window.addEventListener('resize', update)
    return () => {
      resizeObserver.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [open])

  useLayoutEffect(() => {
    if (open || !restoreFocus.current) return
    restoreFocus.current = false
    const desktopToggle = desktopToggleRef.current
    for (const button of new Set([triggerRef.current, desktopToggle, moreRef.current])) {
      if (!button?.isConnected || button.disabled || button.closest('[inert]')) continue
      const { visibility, pointerEvents } = getComputedStyle(button)
      if (visibility !== 'visible' || pointerEvents === 'none' || !button.getClientRects().length)
        continue
      const isDesktop = button === desktopToggle
      if (isDesktop) delete document.documentElement.dataset.headerHidden
      if (!controlFitsViewport(button)) {
        const container = button.closest(isDesktop ? '[data-layout-container]' : 'nav')
        for (const animation of container?.getAnimations() ?? []) {
          if (
            animation instanceof CSSAnimation ||
            (animation instanceof CSSTransition && animation.transitionProperty === 'transform')
          )
            animation.finish()
        }
        if (!controlFitsViewport(button)) continue
      }
      button.focus({ preventScroll: true })
      if (document.activeElement === button) break
    }
  }, [open])

  useEffect(() => {
    if (!open) return

    const focusMenu = () =>
      menuRef.current
        ?.querySelectorAll<HTMLElement>('nav a')
        [Math.max(0, active)]?.focus({ preventScroll: true })
    const focusTimer = instant ? undefined : window.setTimeout(focusMenu, 80)
    if (instant) focusMenu()
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeMenu(true)
        return
      }
      if (event.key !== 'Tab') return

      const focusables = [
        ...(menuRef.current?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled)') ?? []),
      ]
      const first = brandRef.current ?? focusables[0]
      const last = focusables.at(-1)
      if (!first || !last) return
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      window.clearTimeout(focusTimer)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, active, instant, closeMenu])

  const toggle = (event: MouseEvent<HTMLButtonElement>) => {
    const instant = event.detail === 0
    if (open) {
      closeMenu(instant)
      return
    }
    restoreFocus.current = false
    triggerRef.current = event.currentTarget
    setMenu({ open: true, instant })
  }

  return (
    <header
      ref={headerRef}
      className={styles.dock}
      data-open={open || undefined}
      data-menu-instant={instant || undefined}
      role={open ? 'dialog' : undefined}
      aria-modal={open ? 'true' : undefined}
      aria-label={open ? '全站目录' : undefined}
    >
      <div className={styles.inner} data-layout-container>
        <Link
          ref={brandRef}
          href="/"
          className={styles.brand}
          onClick={() => setMenu({ open: false, instant: true })}
        >
          <span className={styles.mark}>
            <Image
              src={usesDefaultMark ? '/brand/club-mark.svg' : setting.logoUrl!}
              alt=""
              width={72}
              height={72}
              className={usesDefaultMark ? styles.defaultMark : undefined}
              priority
            />
          </span>
          <span className={styles.names}>{brandName}</span>
        </Link>

        <div className={styles.navigation} inert={open}>
          <PrimaryNav />
        </div>

        <div className={styles.actions}>
          <div className={styles.utilities} inert={open}>
            <HeaderSearch />
            <AccountPortal href={accountLink.href} label={accountLink.label} />
            {accountLink.href === '/login' ? (
              <Link href="/register" className={styles.register} data-glass-host="">
                <GlassFill />
                注册
              </Link>
            ) : null}
          </div>
          {clientReady ? (
            <button
              ref={desktopToggleRef}
              type="button"
              className={`${styles.toggle} ${styles.menuToggle}`}
              aria-controls="site-menu"
              aria-expanded={open}
              aria-label={open ? '关闭全站目录' : '打开全站目录'}
              onClick={toggle}
            >
              <span className={styles.menuIcon} aria-hidden="true" />
            </button>
          ) : (
            <SiteHeaderFallback links={links} />
          )}
        </div>
      </div>

      {clientReady ? (
        <TabBar accountHref={accountLink.href} hidden={open} moreRef={moreRef} onMore={toggle} />
      ) : null}

      <StarMap
        ref={menuRef}
        open={open}
        links={links}
        active={active}
        onDismiss={() => closeMenu(false)}
        onNavigate={() => setMenu({ open: false, instant: true })}
      />
    </header>
  )
}
