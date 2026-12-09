'use client'

import Link from 'next/link'
import { createContext, useContext, useLayoutEffect, useRef, type ReactNode } from 'react'

const FilterScroll = createContext<((href: string | null) => void) | null>(null)

export function FixtureFilters({
  selection,
  className,
  children,
}: {
  selection: string
  className: string
  children: ReactNode
}) {
  const pending = useRef<{ href: string; top: number } | null>(null)

  useLayoutEffect(() => {
    const previous = pending.current
    pending.current = null
    if (previous?.href !== selection) return
    const calendar = document.getElementById('fixture-calendar')
    if (calendar)
      window.scrollBy({
        top: calendar.getBoundingClientRect().top - previous.top,
        behavior: 'instant',
      })
  }, [selection])

  const rememberCalendar = (href: string | null) => {
    const calendar = document.getElementById('fixture-calendar')
    pending.current = href && calendar ? { href, top: calendar.getBoundingClientRect().top } : null
  }

  return (
    <FilterScroll value={rememberCalendar}>
      <div className={className}>{children}</div>
    </FilterScroll>
  )
}

export function FixtureFilterLink({
  href,
  active,
  children,
}: {
  href: string
  active: boolean
  children: ReactNode
}) {
  const rememberCalendar = useContext(FilterScroll)
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? 'page' : undefined}
      onNavigate={() => rememberCalendar?.(active ? null : href)}
    >
      {children}
    </Link>
  )
}
