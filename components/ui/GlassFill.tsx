'use client'

import { lazy, Suspense, useEffect, useRef, useSyncExternalStore } from 'react'

const GlassLayer = lazy(() =>
  import('@vendor/liquid-glass/glass-layer').then(module => ({ default: module.GlassLayer })),
)

const INTENT = ['pointerenter', 'pointerdown', 'focusin'] as const
const listeners = new Set<() => void>()
let wanted = false

function want() {
  if (wanted) return
  wanted = true
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function GlassFill({ disabled }: { disabled?: boolean }) {
  const active = useSyncExternalStore(
    subscribe,
    () => wanted,
    () => false,
  )
  const probe = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const host = probe.current?.parentElement
    if (!host) return
    for (const type of INTENT) host.addEventListener(type, want, { once: true })
    return () => {
      for (const type of INTENT) host.removeEventListener(type, want)
    }
  }, [active])

  if (active)
    return (
      <Suspense>
        <GlassLayer material="tinted" disabled={disabled} />
      </Suspense>
    )
  return <span ref={probe} hidden />
}
