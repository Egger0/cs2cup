'use client'

import { useEffect, useRef, type CSSProperties } from 'react'
import Image from 'next/image'
import { CASE_RIG_ANCHORS, NEWYEAR_ASSETS, OPEN_SEQUENCE_TIMING } from './assets'
import styles from './CaseOpeningRig.module.css'

export type RigMode = 'idle' | 'requesting' | 'opening' | 'backdrop'

interface CaseOpeningRigProps {
  mode: RigMode
}

const SHEET_COLS = 4
const SHEET_LAST_FRAME = 15
const BEHIND_BASE_FRAME = 4

function applyLidFrame(element: HTMLDivElement | null, frameIndex: number): void {
  if (!element) return
  const clamped = Math.max(0, Math.min(SHEET_LAST_FRAME, frameIndex))
  const col = clamped % SHEET_COLS
  const row = Math.floor(clamped / SHEET_COLS)
  element.style.backgroundPosition = `${(col / (SHEET_COLS - 1)) * 100}% ${(row / (SHEET_COLS - 1)) * 100}%`
  element.style.zIndex = clamped >= BEHIND_BASE_FRAME ? '1' : '4'
}

export function CaseOpeningRig({ mode }: CaseOpeningRigProps) {
  const lidRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const preloader = new window.Image()
    preloader.decoding = 'async'
    preloader.src = NEWYEAR_ASSETS.caseLidSheetUrl
  }, [])

  useEffect(() => {
    if (mode === 'backdrop') {
      applyLidFrame(lidRef.current, SHEET_LAST_FRAME)
      return
    }
    if (mode !== 'opening') {
      applyLidFrame(lidRef.current, 0)
      return
    }

    applyLidFrame(lidRef.current, 0)
    let rafId = 0
    const startAt = performance.now()
    const step = (now: number) => {
      const elapsed = now - startAt - OPEN_SEQUENCE_TIMING.lidStartDelayMs
      if (elapsed <= 0) {
        applyLidFrame(lidRef.current, 0)
        rafId = window.requestAnimationFrame(step)
        return
      }
      const ratio = Math.min(1, elapsed / OPEN_SEQUENCE_TIMING.lidOpenDurationMs)
      applyLidFrame(lidRef.current, Math.round(ratio * SHEET_LAST_FRAME))
      if (ratio < 1) {
        rafId = window.requestAnimationFrame(step)
      }
    }
    rafId = window.requestAnimationFrame(step)
    return () => window.cancelAnimationFrame(rafId)
  }, [mode])

  const initialFrame = mode === 'backdrop' ? SHEET_LAST_FRAME : 0
  const initCol = initialFrame % SHEET_COLS
  const initRow = Math.floor(initialFrame / SHEET_COLS)
  const lidSpriteStyle = {
    backgroundImage: `url(${NEWYEAR_ASSETS.caseLidSheetUrl})`,
    backgroundPosition: `${(initCol / (SHEET_COLS - 1)) * 100}% ${(initRow / (SHEET_COLS - 1)) * 100}%`,
    zIndex: initialFrame >= BEHIND_BASE_FRAME ? 1 : 4,
  } as CSSProperties

  const rigStyle = {
    '--ny-lock-x': `${CASE_RIG_ANCHORS.lockCenterXPercent}%`,
    '--ny-lock-y': `${CASE_RIG_ANCHORS.lockCenterYPercent}%`,
  } as CSSProperties

  return (
    <div className={styles.stageWrap} data-mode={mode} style={rigStyle}>
      <div className={styles.ambientGlow} aria-hidden="true" />
      <div className={styles.rigBody}>
        <div className={styles.caseStack}>
          <div ref={lidRef} className={styles.lidSheet} style={lidSpriteStyle} aria-hidden="true" />

          <div className={styles.baseBox}>
            <Image
              src={NEWYEAR_ASSETS.caseBaseImageUrl}
              alt="2027 跨年武器箱箱体"
              width={768}
              height={594}
              loading="eager"
              unoptimized
              priority
              className={styles.baseImg}
            />

            <div className={styles.lockPivot}>
              <Image
                src={NEWYEAR_ASSETS.caseLockImageUrl}
                alt=""
                width={768}
                height={594}
                loading="eager"
                unoptimized
                priority
                aria-hidden="true"
                className={styles.lockImg}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
