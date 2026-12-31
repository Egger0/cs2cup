'use client'

import type { CSSProperties } from 'react'
import Image from 'next/image'
import type { Newyear2027DrawSuccessResponse } from '@/lib/newyear-2027/types'
import { TIER_META } from './assets'
import styles from './RevealPanel.module.css'

interface RevealPanelProps {
  outcome: Newyear2027DrawSuccessResponse
  canDrawAgain: boolean
  onCollect: () => void
  onDrawAgain: () => void
}

const GOLD_PARTICLES = Array.from({ length: 24 }, (_, index) => {
  const angle = (index / 24) * 360
  const distance = 96 + (index % 4) * 34
  const delay = (index % 6) * 0.045
  return { id: index, angle, distance, delay }
})

export function RevealPanel({ outcome, canDrawAgain, onCollect, onDrawAgain }: RevealPanelProps) {
  const tierInfo = TIER_META[outcome.tier]
  const isGold = outcome.tier === 'gold'
  const panelStyle = {
    '--ny-tier-color': tierInfo.color,
    '--ny-tier-glow': tierInfo.glowRgb,
  } as CSSProperties

  return (
    <div
      className={isGold ? `${styles.panel} ${styles.goldPanel}` : styles.panel}
      style={panelStyle}
      data-testid="newyear-reveal-panel"
      data-tier={outcome.tier}
      data-prize-id={outcome.prize.id}
      role="status"
      aria-live="polite"
    >
      <div className={styles.aura} aria-hidden="true" />
      {isGold ? (
        <div className={styles.goldBurst} aria-hidden="true">
          <div className={styles.goldRays} />
          {GOLD_PARTICLES.map(particle => (
            <span
              key={particle.id}
              className={styles.particle}
              style={
                {
                  '--p-angle': `${particle.angle}deg`,
                  '--p-dist': `${particle.distance}px`,
                  '--p-delay': `${particle.delay}s`,
                } as CSSProperties
              }
            />
          ))}
        </div>
      ) : null}

      <div className={styles.header}>
        <span className={styles.tierCode}>{tierInfo.code}</span>
        <span className={styles.tierBadge}>{tierInfo.label}</span>
      </div>

      <div className={styles.card}>
        <div className={styles.cardMedia}>
          <Image
            src={outcome.prize.imageUrl}
            alt={outcome.prize.name}
            width={220}
            height={165}
            unoptimized
            className={styles.cardImage}
          />
        </div>
        <div className={styles.cardBar} />
      </div>

      <div className={styles.info}>
        <p className={styles.eyebrow}>
          {outcome.prize.isFallback
            ? '星尘已自动到账'
            : isGold
              ? '★ 罕见特殊物品降临 ★'
              : '已获得限量奖品'}
        </p>
        <h2 className={styles.prizeName}>{outcome.prize.name}</h2>
        <p className={styles.subline}>
          {outcome.prize.isFallback ? '已计入你的星尘余额' : '凭「我的记录」联系社团管理员领取'}
          {outcome.remainingDraws > 0
            ? outcome.prize.isFallback
              ? ` · 剩余 ${outcome.remainingDraws} 次`
              : ' · 剩余次数可抽星尘'
            : ' · 次数已用完'}
        </p>
      </div>

      <div className={styles.actions}>
        <button type="button" className={styles.secondaryBtn} onClick={onCollect}>
          收入囊中
        </button>
        {canDrawAgain && outcome.remainingDraws > 0 ? (
          <button type="button" className={styles.primaryBtn} onClick={onDrawAgain}>
            再开一次（剩 {outcome.remainingDraws} 次）
          </button>
        ) : null}
      </div>
    </div>
  )
}
