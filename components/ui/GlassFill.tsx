'use client'

import type { GlassLayerProps, GlassMaterial } from '@vendor/liquid-glass/glass-layer'
import { lazy, Suspense, useEffect, useRef, useSyncExternalStore, type ComponentType } from 'react'

const GlassLayer = lazy(async (): Promise<{ default: ComponentType<GlassLayerProps> }> => {
  const { hasHardwareGlass } = await import('@/lib/hardware-glass')
  if (!hasHardwareGlass()) return { default: () => null }
  return { default: (await import('@vendor/liquid-glass/glass-layer')).GlassLayer }
})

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

export function GlassFill({
  disabled,
  eager,
  material = 'tinted',
}: {
  disabled?: boolean
  eager?: boolean
  material?: GlassMaterial
}) {
  const active = useSyncExternalStore(
    subscribe,
    () => wanted,
    () => false,
  )
  const probe = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (eager) want()
  }, [eager])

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
        <GlassLayer material={material} disabled={disabled} />
      </Suspense>
    )
  return <span ref={probe} hidden />
}
