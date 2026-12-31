'use client'

import { useState, type CSSProperties } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import type { Newyear2027StateResponse } from '@/lib/newyear-2027/types'
import {
  TIER_META,
  computeEffectiveOdds,
  formatPercent,
  formatShanghaiDateTime,
  formatShanghaiShortTime,
  isPrizeAvailable,
} from './assets'
import styles from './LotterySections.module.css'

interface LotterySectionsProps {
  state: Newyear2027StateResponse
}

export function LotterySections({ state }: LotterySectionsProps) {
  const [feedTab, setFeedTab] = useState<'recent' | 'mine'>('recent')
  const sortedPrizes = [...state.prizes].sort(
    (a, b) => TIER_META[b.tier].rank - TIER_META[a.tier].rank || a.sortOrder - b.sortOrder,
  )
  const hasLimited = state.myDraws.some(record => record.tier !== 'blue')
  const effectiveOdds = computeEffectiveOdds(state.prizes, hasLimited)
  const total = state.prizes.reduce((sum, p) => sum + p.weight, 0)

  return (
    <div className={styles.sections}>
      <div className={styles.mainGrid}>
        <section className={styles.cardBlock} aria-labelledby="newyear-pool-title">
          <div className={styles.blockHeader}>
            <div>
              <p className={styles.blockCode}>CONTAINER CONTENTS</p>
              <h2 id="newyear-pool-title" className={styles.blockTitle}>
                武器箱奖池一览
              </h2>
            </div>
            <span className={styles.blockMeta}>{sortedPrizes.length} 款 · 图片仅供示意</span>
          </div>

          <div className={styles.prizeGrid} data-testid="newyear-prize-pool">
            {sortedPrizes.map(prize => {
              const meta = TIER_META[prize.tier]
              const available = isPrizeAvailable(prize)
              const locked = hasLimited && !prize.isFallback
              const stockText =
                prize.isFallback || prize.stockTotal === null || prize.stockLeft === null
                  ? '自动到账'
                  : `剩余 ${prize.stockLeft} / ${prize.stockTotal}`
              const odds = effectiveOdds.get(prize.id) ?? 0

              return (
                <article
                  key={prize.id}
                  className={
                    available && !locked
                      ? styles.prizeCard
                      : `${styles.prizeCard} ${styles.soldOutCard}`
                  }
                  style={
                    {
                      '--ny-item-tier': meta.color,
                      '--ny-item-rgb': meta.glowRgb,
                    } as CSSProperties
                  }
                  data-prize-id={prize.id}
                >
                  <div className={styles.prizeTop}>
                    <span className={styles.prizeTier}>{meta.label}</span>
                    <span className={styles.prizeStock}>{available ? stockText : '已领完'}</span>
                  </div>
                  <div className={styles.prizeMedia}>
                    <Image
                      src={prize.imageUrl}
                      alt={prize.name}
                      width={136}
                      height={102}
                      unoptimized
                      className={styles.prizeImg}
                    />
                  </div>
                  <div className={styles.prizeBar} />
                  <div className={styles.prizeFoot}>
                    <h3 className={styles.prizeName}>{prize.name}</h3>
                    <span className={styles.prizeOdds}>
                      初始 {formatPercent((prize.weight / total) * 100)}
                      <br />
                      {locked ? '已中限量奖' : '当前'} {formatPercent(odds)}
                    </span>
                  </div>
                </article>
              )
            })}
          </div>
        </section>

        <section className={styles.cardBlock} aria-labelledby="newyear-feed-title">
          <div className={styles.blockHeader}>
            <div>
              <p className={styles.blockCode}>LIVE DROP FEED</p>
              <h2 id="newyear-feed-title" className={styles.blockTitle}>
                中奖播报与记录
              </h2>
            </div>
            <div className={styles.tabGroup} role="tablist" aria-label="播报切换">
              <button
                type="button"
                role="tab"
                aria-selected={feedTab === 'recent'}
                className={
                  feedTab === 'recent' ? `${styles.tabBtn} ${styles.tabActive}` : styles.tabBtn
                }
                onClick={() => setFeedTab('recent')}
              >
                最近中奖
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={feedTab === 'mine'}
                className={
                  feedTab === 'mine' ? `${styles.tabBtn} ${styles.tabActive}` : styles.tabBtn
                }
                onClick={() => setFeedTab('mine')}
                data-testid="newyear-my-draws-tab"
              >
                我的记录（{state.myDraws.length}）
              </button>
            </div>
          </div>

          {feedTab === 'recent' ? (
            state.recentWinners.length === 0 ? (
              <p className={styles.emptyBox}>暂无开箱播报，开启后将实时展示最新掉落。</p>
            ) : (
              <ul className={styles.feedList} data-testid="newyear-recent-feed">
                {state.recentWinners.map(item => {
                  const meta = TIER_META[item.tier]
                  return (
                    <li
                      key={item.id}
                      className={styles.feedItem}
                      style={{ '--ny-feed-tier': meta.color } as CSSProperties}
                    >
                      <span className={styles.feedDot} aria-hidden="true" />
                      <div className={styles.feedMain}>
                        <div className={styles.feedLine}>
                          <strong className={styles.feedNick}>{item.maskedNickname}</strong>
                          <span className={styles.feedVerb}>开出了</span>
                          <span className={styles.feedPrize}>{item.prizeName}</span>
                        </div>
                        <div className={styles.feedSub}>
                          <span className={styles.feedTier}>{meta.label}</span>
                          <time>{formatShanghaiShortTime(item.createdAt)}</time>
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )
          ) : !state.viewer.signedIn ? (
            <div className={styles.emptyBox}>
              <p>登录后可查看你的全部 2027 跨年开箱记录与兑奖状态。</p>
              <Link href={state.rules.loginUrl} className={styles.inlineLink}>
                前往登录 →
              </Link>
            </div>
          ) : state.myDraws.length === 0 ? (
            <p className={styles.emptyBox}>你还没有开启过 2027 跨年武器箱。</p>
          ) : (
            <ul className={styles.feedList} data-testid="newyear-my-draws-list">
              {state.myDraws.map(record => {
                const meta = TIER_META[record.tier]
                return (
                  <li
                    key={record.id}
                    className={styles.feedItem}
                    style={{ '--ny-feed-tier': meta.color } as CSSProperties}
                    data-prize-id={record.prizeId}
                  >
                    <span className={styles.feedDot} aria-hidden="true" />
                    <div className={styles.feedMain}>
                      <div className={styles.feedLine}>
                        <strong className={styles.feedPrize}>{record.prizeName}</strong>
                        <span className={styles.redeemBadge}>
                          {record.tier === 'blue' && record.redeemed
                            ? '已到账'
                            : record.redeemed
                              ? '已核销'
                              : '待领取'}
                        </span>
                      </div>
                      <div className={styles.feedSub}>
                        <span className={styles.feedTier}>{meta.label}</span>
                        <time>{formatShanghaiShortTime(record.createdAt)}</time>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>

      <section className={styles.cardBlock} aria-labelledby="newyear-rules-title">
        <div className={styles.blockHeader}>
          <div>
            <p className={styles.blockCode}>RULES & ODDS</p>
            <h2 id="newyear-rules-title" className={styles.blockTitle}>
              活动规则与概率说明
            </h2>
          </div>
        </div>
        <div className={styles.rulesGrid}>
          <article className={styles.ruleCard}>
            <h3>参与次数</h3>
            <p>
              登录后每个账号可免费开箱 <strong>{state.rules.maxDrawsPerUser} 次</strong>，最多中 1
              份限量奖。中奖后仍可使用剩余次数抽星尘。
            </p>
          </article>
          <article className={styles.ruleCard}>
            <h3>活动时间</h3>
            <p>
              {formatShanghaiDateTime(state.window.startsAt)} 至{' '}
              {formatShanghaiDateTime(state.window.endsAt)}（北京时间）。窗口外自动切换状态。
            </p>
          </article>
          <article className={styles.ruleCard}>
            <h3>兑奖方式</h3>
            <p>星尘自动计入账号余额。周边和通行证请凭「我的记录」联系社团管理员领取。</p>
          </article>
          <article className={styles.ruleCard}>
            <h3>概率与库存</h3>
            <p>
              上方列出初始与当前单抽概率。奖品领完后，其概率转入 66
              星尘。中限量奖后，所有限量奖概率都转入 66 星尘。库存以开箱时为准。
            </p>
          </article>
        </div>
      </section>
    </div>
  )
}
