'use client'

import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import theme from '@/app/site-theme.module.css'
import styles from './HomeWall.module.css'

type Shown = { src: string; srcSet?: string; alt: string; width: number; height: number }
type Start = (update: () => void) => { finished: Promise<void> }

const NAME = 'wall-photo'

function transition(update: () => void) {
  const start = (document as Document & { startViewTransition?: Start }).startViewTransition
  if (!start || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    update()
    return null
  }
  return start.call(document, update)
}

export function HomeWallViewer() {
  const dialog = useRef<HTMLDialogElement>(null)
  const origin = useRef<HTMLImageElement | null>(null)
  const [shown, setShown] = useState<Shown | null>(null)

  useEffect(() => {
    const wall = dialog.current?.closest('section')
    if (!wall) return
    const open = (event: MouseEvent) => {
      const button = (event.target as Element).closest<HTMLButtonElement>('[data-wall-photo]')
      const image = button?.querySelector('img')
      if (!image?.currentSrc) return
      origin.current = image
      image.style.viewTransitionName = NAME
      transition(() => {
        image.style.viewTransitionName = ''
        flushSync(() =>
          setShown({
            src: image.currentSrc,
            alt: image.alt,
            width: image.naturalWidth,
            height: image.naturalHeight,
          }),
        )
        dialog.current?.showModal()
      })
    }
    wall.addEventListener('click', open)
    return () => wall.removeEventListener('click', open)
  }, [])

  const close = () => {
    const image = origin.current
    const view = transition(() => {
      flushSync(() => setShown(null))
      dialog.current?.close()
      if (image) image.style.viewTransitionName = NAME
    })
    const done = () => {
      if (image) image.style.viewTransitionName = ''
      image?.closest('button')?.focus()
    }
    if (view) void view.finished.then(done, done)
    else done()
  }

  return (
    <dialog
      ref={dialog}
      className={`${theme.dark} ${styles.viewer}`}
      aria-label={shown?.alt ?? '现场照片'}
      onCancel={event => {
        event.preventDefault()
        close()
      }}
      onClick={close}
    >
      {shown ? (
        <img
          src={shown.src}
          alt={shown.alt}
          width={shown.width}
          height={shown.height}
          style={{ viewTransitionName: NAME }}
        />
      ) : null}
    </dialog>
  )
}
