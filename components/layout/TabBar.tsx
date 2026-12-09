'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  useEffect,
  useState,
  type ComponentProps,
  type MouseEventHandler,
  type ReactNode,
  type Ref,
} from 'react'
import { Icon } from '@/components/ui/Icon'
import { ACCOUNT_PREFIXES, isCurrentPath } from '@/lib/site-navigation'
import styles from './TabBar.module.css'
import { UnreadBadge } from './UnreadBadge'

const GlassLens = dynamic(
  async () => {
    const { hasHardwareGlass } = await import('@/lib/hardware-glass')
    if (!hasHardwareGlass()) return () => null
    return (await import('@vendor/liquid-glass/glass-lens')).GlassLens
  },
  { ssr: false },
)
const COMPACT = '(max-width: 960px)'

const TABS = [
  { href: '/', label: '首页', icon: 'home' },
  { href: '/tournaments', label: '赛事', icon: 'trophy' },
  { href: '/news', label: '动态', icon: 'news' },
] as const

export function TabBar({
  accountHref,
  hidden,
  moreRef,
  onMore,
}: {
  accountHref: string
  hidden: boolean
  moreRef: Ref<HTMLButtonElement>
  onMore: MouseEventHandler<HTMLButtonElement>
}) {
  const pathname = usePathname()
  const compact = useMatchMedia(COMPACT)
  const signedIn = accountHref !== '/login'
  const onAccount = signedIn && ACCOUNT_PREFIXES.some(prefix => isCurrentPath(pathname, prefix))
  const onGames = !signedIn && isCurrentPath(pathname, '/games')
  const accountTab = signedIn
    ? { href: accountHref, label: '我的', icon: 'user' as const, current: onAccount }
    : { href: '/games', label: '项目', icon: 'grid' as const, current: onGames }
  const tabs = [
    ...TABS.map(tab => ({ ...tab, current: isCurrentPath(pathname, tab.href) })),
    accountTab,
  ]
  const selected = tabs.find(tab => tab.current)?.href ?? null
  const onMoreRoute = selected === null
  return (
    <nav
      className={styles.bar}
      onClick={() => navigator.vibrate?.(8)}
      aria-label="底部导航"
      inert={hidden}
      data-menu-hidden={hidden || undefined}
      data-glass-host=""
    >
      {compact ? <GlassLens value={selected} /> : null}
      <div className={styles.tabs} role="tablist" aria-label="底部导航">
        {tabs.map(tab => (
          <Tab key={tab.href} href={tab.href} current={tab.current} icon={tab.icon}>
            {tab.label}
            {tab.href === '/me' ? <UnreadBadge enabled /> : null}
          </Tab>
        ))}
      </div>
      <button
        ref={moreRef}
        type="button"
        aria-haspopup="dialog"
        data-active={onMoreRoute || undefined}
        aria-controls="site-menu"
        onClick={onMore}
      >
        <Icon name="more" size={22} />
        <span className={styles.label}>更多</span>
      </button>
    </nav>
  )
}

function Tab({
  href,
  current,
  icon,
  children,
}: {
  href: string
  current: boolean
  icon: ComponentProps<typeof Icon>['name']
  children: ReactNode
}) {
  return (
    <Link
      href={href}
      role="tab"
      aria-selected={current}
      aria-current={current ? 'page' : undefined}
    >
      {current ? <span className={styles.highlight} data-glass-highlight="" aria-hidden /> : null}
      <Icon name={icon} size={22} />
      <span className={styles.label}>{children}</span>
    </Link>
  )
}

function useMatchMedia(query: string) {
  const [matches, setMatches] = useState(false)
  useEffect(() => {
    const media = matchMedia(query)
    const update = () => setMatches(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])
  return matches
}
