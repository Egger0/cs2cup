'use client'

import Link from 'next/link'
import type { CSSProperties, Ref } from 'react'
import { Icon } from '@/components/ui/Icon'
import type { SiteNavLink } from './SiteHeaderFallback'
import { ThemeToggle } from './ThemeToggle'
import styles from './StarMap.module.css'

const DOCUMENT_LINKS = new Set(['/me', '/account', '/account/security', '/admin'])

export function StarMap({
  ref,
  open,
  origin,
  links,
  active,
  onNavigate,
}: {
  ref: Ref<HTMLDivElement>
  open: boolean
  origin: string
  links: SiteNavLink[]
  active: number
  onNavigate: () => void
}) {
  const groups = new Map<string, (SiteNavLink & { index: number })[]>()
  links.forEach((link, index) => {
    const group = link.group ?? '我的'
    groups.set(group, [...(groups.get(group) ?? []), { ...link, index }])
  })
  return (
    <>
      <div
        className={styles.scrim}
        data-open={open || undefined}
        aria-hidden="true"
        onClick={onNavigate}
      />
      <div
        id="site-menu"
        ref={ref}
        className={styles.menu}
        data-open={open || undefined}
        aria-hidden={!open}
        inert={!open}
        style={{ '--origin': origin } as CSSProperties}
      >
        <nav className={styles.index} aria-label="全部页面">
          {[...groups].map(([group, items]) => (
            <section key={group} className={styles.group}>
              <h2>{group}</h2>
              <ul>
                {items.map(link => {
                  const shared = {
                    href: link.href,
                    'aria-current': link.index === active ? ('page' as const) : undefined,
                    onClick: onNavigate,
                  }
                  return (
                    <li key={link.href}>
                      {DOCUMENT_LINKS.has(link.href) ? (
                        <a {...shared}>{link.label}</a>
                      ) : (
                        <Link {...shared} prefetch={false}>
                          {link.label}
                        </Link>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </nav>
        <div className={styles.utility}>
          <Link href="/search" className={styles.searchLink} prefetch={false} onClick={onNavigate}>
            <Icon name="search" size={16} />
            <span>搜索赛事、战队与动态</span>
          </Link>
          <ThemeToggle />
        </div>
      </div>
    </>
  )
}
