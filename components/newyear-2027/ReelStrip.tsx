'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import Image from 'next/image'
import { OPEN_SEQUENCE_TIMING, TIER_META } from './assets'
import {
  computeReelOffsets,
  reelDisplacementProgress,
  reelNormalizedSpeed,
  type ReelPlan,
} from './reel-engine'
import styles from './ReelStrip.module.css'

interface ReelStripProps {
  reelPlan: ReelPlan
  spinning: boolean
  onPlayTick: (speedRatio: number) => void
  onSkip: () => void
  onFinished: () => void
}

function readReelMetrics(viewportWidth: number): { cardWidth: number; cardGap: number } {
  if (viewportWidth <= 560) return { cardWidth: 118, cardGap: 8 }
  if (viewportWidth <= 860) return { cardWidth: 132, cardGap: 9 }
  return { cardWidth: 148, cardGap: 10 }
}

export function ReelStrip({ reelPlan, spinning, onPlayTick, onSkip, onFinished }: ReelStripProps) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const pointerRef = useRef<HTMLDivElement>(null)
  const finishedRef = useRef(onFinished)
  const tickRef = useRef(onPlayTick)
  const [settled, setSettled] = useState(false)

  useEffect(() => {
    finishedRef.current = onFinished
    tickRef.current = onPlayTick
  }, [onFinished, onPlayTick])

  useEffect(() => {
    const viewport = viewportRef.current
    const track = trackRef.current
    if (!viewport || !track) return

    const viewportWidth = viewport.clientWidth || 360
    const { cardWidth, cardGap } = readReelMetrics(viewportWidth)
    track.style.setProperty('--ny-card-w', `${cardWidth}px`)
    track.style.setProperty('--ny-card-gap', `${cardGap}px`)

    const { startOffsetPx, targetOffsetPx, stepPx } = computeReelOffsets(
      viewportWidth,
      cardWidth,
      cardGap,
      reelPlan.winIndex,
      reelPlan.landingRatio,
    )
    track.style.transform = `translate3d(${-startOffsetPx}px, 0, 0)`

    if (!spinning) return

    const centerX = viewportWidth / 2
    const travelPx = targetOffsetPx - startOffsetPx
    const startTime = performance.now()
    let lastCardIndex = Math.floor((startOffsetPx + centerX) / stepPx)
    let rafId = 0
    let settleTimer: number | null = null
    let cancelled = false

    const step = (now: number) => {
      if (cancelled) return
      const elapsed = now - startTime
      const progress = reelDisplacementProgress(elapsed, reelPlan.spinDurationMs)
      const currentOffset = startOffsetPx + travelPx * progress
      track.style.transform = `translate3d(${-currentOffset}px, 0, 0)`

      const pointerIndex = Math.floor((currentOffset + centerX) / stepPx)
      if (pointerIndex > lastCardIndex) {
        lastCardIndex = pointerIndex
        const speed = reelNormalizedSpeed(elapsed, reelPlan.spinDurationMs)
        tickRef.current(speed)
        if (pointerRef.current) {
          pointerRef.current.dataset.tick = pointerIndex % 2 === 0 ? 'a' : 'b'
        }
      }

      if (elapsed < reelPlan.spinDurationMs) {
        rafId = window.requestAnimationFrame(step)
      } else {
        track.style.transform = `translate3d(${-targetOffsetPx}px, 0, 0)`
        setSettled(true)
        settleTimer = window.setTimeout(() => {
          if (!cancelled) finishedRef.current()
        }, OPEN_SEQUENCE_TIMING.settleHoldMs)
      }
    }

    rafId = window.requestAnimationFrame(step)

    return () => {
      cancelled = true
      window.cancelAnimationFrame(rafId)
      if (settleTimer !== null) window.clearTimeout(settleTimer)
    }
  }, [reelPlan, spinning])

  return (
    <div className={settled ? `${styles.reelLayer} ${styles.reelSettled}` : styles.reelLayer}>
      <div className={styles.reelHeader}>
        <span className={styles.liveLabel}>OPENING CONTAINER</span>
        <button
          type="button"
          className={styles.skipBtn}
          onClick={onSkip}
          data-testid="newyear-skip-btn"
        >
          跳过动画
        </button>
      </div>

      <div className={styles.reelCabinet}>
        <div className={styles.reelViewport} ref={viewportRef} data-testid="newyear-reel">
          <div className={styles.reelTrack} ref={trackRef}>
            {reelPlan.cards.map(card => {
              const meta = TIER_META[card.tier]
              return (
                <div
                  key={card.key}
                  className={
                    card.isSpecialGold ? `${styles.reelCard} ${styles.goldCard}` : styles.reelCard
                  }
                  style={
                    {
                      '--ny-card-tier': meta.color,
                      '--ny-card-rgb': meta.glowRgb,
                    } as CSSProperties
                  }
                  data-winner={card.isWinner ? 'true' : undefined}
                  data-prize-id={card.prizeId}
                >
                  <div className={styles.reelCardMedia}>
                    <Image
                      src={card.imageUrl}
                      alt={card.name}
                      width={116}
                      height={88}
                      loading="eager"
                      unoptimized
                      className={styles.reelCardImg}
                    />
                  </div>
                  <div className={styles.reelCardBar} />
                  <div className={styles.reelCardFoot}>
                    <span className={styles.reelCardSub}>{card.subtitle}</span>
                    <strong className={styles.reelCardName}>{card.name}</strong>
                  </div>
                </div>
              )
            })}
          </div>
          <div className={styles.maskLeft} aria-hidden="true" />
          <div className={styles.maskRight} aria-hidden="true" />
          <div className={styles.pointerLine} ref={pointerRef} aria-hidden="true">
            <span className={styles.pointerTop} />
            <span className={styles.pointerBottom} />
          </div>
        </div>
      </div>

      <p className={styles.reelHint}>结果已由服务器锁定，卷轴正在揭晓所属物品…</p>
    </div>
  )
}
