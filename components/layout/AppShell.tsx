'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useTransition } from 'react'
import styles from './AppShell.module.css'

const EDGE = 24
const TRIGGER = 90
const DIRECTION_THRESHOLD = 12

type Gesture = {
  kind: 'back' | 'refresh'
  id: number
  x: number
  y: number
  distance: number
  tracking: boolean
}

function hasInnerScroll(target: Element | null) {
  for (
    let element = target;
    element && element !== document.body;
    element = element.parentElement
  ) {
    const style = getComputedStyle(element)
    if (
      (element.scrollHeight > element.clientHeight && /auto|scroll/.test(style.overflowY)) ||
      (element.scrollWidth > element.clientWidth && /auto|scroll/.test(style.overflowX))
    )
      return true
  }
  return false
}

export function AppShell() {
  const router = useRouter()
  const back = useRef<HTMLDivElement>(null)
  const refresh = useRef<HTMLDivElement>(null)
  const [refreshing, startRefresh] = useTransition()

  useEffect(() => {
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator)
      void navigator.serviceWorker.register('/sw.js').catch(() => {})
  }, [])

  useEffect(() => {
    if (!window.matchMedia('(display-mode: standalone)').matches) return
    let gesture: Gesture | null = null
    const paint = (next: Gesture | null) => {
      for (const [kind, cue] of [
        ['back', back.current],
        ['refresh', refresh.current],
      ] as const) {
        if (!cue) continue
        const tracking = next?.kind === kind && next.tracking
        cue.toggleAttribute('data-tracking', tracking)
        cue.style.setProperty(
          '--pull',
          tracking ? String(Math.min(next.distance / TRIGGER, 1)) : '0',
        )
      }
    }
    const clear = () => {
      gesture = null
      paint(null)
    }
    const hasModal = () => Boolean(document.querySelector('dialog:modal, [aria-modal="true"]'))
    const down = (event: TouchEvent) => {
      clear()
      const touch = event.touches[0]
      if (!touch || event.touches.length !== 1 || hasModal()) return
      const kind =
        touch.clientX <= EDGE && history.length > 1 ? 'back' : scrollY <= 0 ? 'refresh' : null
      if (!kind) return
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('input, textarea, select, [contenteditable]') || hasInnerScroll(target))
        return
      gesture = {
        kind,
        id: touch.identifier,
        x: touch.clientX,
        y: touch.clientY,
        distance: 0,
        tracking: false,
      }
    }
    const move = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (!gesture || !touch || touch.identifier !== gesture.id) return
      if (hasModal() || (gesture.kind === 'refresh' && scrollY > 0)) return clear()
      const dx = touch.clientX - gesture.x
      const dy = touch.clientY - gesture.y
      const [along, across] = gesture.kind === 'back' ? [dx, dy] : [dy, dx]
      if (!gesture.tracking) {
        if (Math.max(Math.abs(along), Math.abs(across)) < DIRECTION_THRESHOLD) return
        if (along <= Math.abs(across)) return clear()
        gesture.tracking = true
      }
      gesture.distance = Math.max(along, 0) * (gesture.kind === 'refresh' ? 0.6 : 1)
      paint(gesture)
    }
    const end = (event: TouchEvent) => {
      const touch = Array.from(event.changedTouches).find(touch => touch.identifier === gesture?.id)
      if (!touch) return
      const done = gesture && gesture.distance >= TRIGGER && !hasModal() ? gesture.kind : null
      clear()
      if (!done) return
      navigator.vibrate?.(8)
      if (done === 'back') router.back()
      else startRefresh(() => router.refresh())
    }
    addEventListener('touchstart', down, { passive: true })
    addEventListener('touchmove', move, { passive: true })
    addEventListener('touchend', end, { passive: true })
    addEventListener('touchcancel', clear, { passive: true })
    return () => {
      removeEventListener('touchstart', down)
      removeEventListener('touchmove', move)
      removeEventListener('touchend', end)
      removeEventListener('touchcancel', clear)
    }
  }, [router])

  return (
    <>
      <div ref={back} className={styles.back} aria-hidden />
      <div
        ref={refresh}
        className={styles.refresh}
        data-busy={refreshing ? '' : undefined}
        aria-hidden
      />
    </>
  )
}
