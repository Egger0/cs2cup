'use client'

import type { CSSProperties } from 'react'
import type { Newyear2027WinnerFeedItem } from '@/lib/newyear-2027/types'
import { TIER_META, formatShanghaiShortTime } from './assets'
import styles from './EndedBoard.module.css'

interface EndedBoardProps {
  winnerList: Newyear2027WinnerFeedItem[]
}

export function EndedBoard({ winnerList }: EndedBoardProps) {
  return (
    <>
      <div className={styles.endedHeader}>
        <span className={styles.endedPill}>活动已结束</span>
        <h2 className={styles.endedTitle}>2027 跨年武器箱已封存</h2>
        <p className={styles.endedNote}>
          星尘已自动到账。限量奖品请凭「我的记录」联系社团管理员领取。
        </p>
      </div>
      <div className={styles.winnerBoard} data-testid="newyear-ended-winners">
        <div className={styles.winnerBoardHead}>
          <h3>中奖名单（脱敏公示）</h3>
          <span>共 {winnerList.length} 条记录</span>
        </div>
        {winnerList.length === 0 ? (
          <p className={styles.emptyWinners}>本次活动暂无中奖记录。</p>
        ) : (
          <ul className={styles.winnerList}>
            {winnerList.map(item => {
              const meta = TIER_META[item.tier]
              return (
                <li
                  key={item.id}
                  className={styles.winnerRow}
                  style={{ '--ny-row-tier': meta.color } as CSSProperties}
                >
                  <span className={styles.winnerTierDot} aria-hidden="true" />
                  <span className={styles.winnerNick}>{item.maskedNickname}</span>
                  <span className={styles.winnerPrize}>{item.prizeName}</span>
                  <span className={styles.winnerTierText}>{meta.label}</span>
                  <time className={styles.winnerTime}>
                    {formatShanghaiShortTime(item.createdAt)}
                  </time>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </>
  )
}
