'use client'

import Image from 'next/image'
import Link from 'next/link'
import type {
  Newyear2027DrawSuccessResponse,
  Newyear2027StateResponse,
} from '@/lib/newyear-2027/types'
import { NEWYEAR_ASSETS, formatShanghaiDateTime, splitCountdown } from './assets'
import { CaseOpeningRig, type RigMode } from './CaseOpeningRig'
import { EndedBoard } from './EndedBoard'
import type { ReelPlan } from './reel-engine'
import { ReelStrip } from './ReelStrip'
import { RevealPanel } from './RevealPanel'
import styles from './CaseStage.module.css'

export type StagePhase = 'idle' | 'requesting' | 'opening' | 'unfolding' | 'spinning' | 'revealed'

interface CaseStageProps {
  state: Newyear2027StateResponse
  nowMs: number
  phase: StagePhase
  reelPlan: ReelPlan | null
  outcome: Newyear2027DrawSuccessResponse | null
  errorMessage: string | null
  onPlayTick: (speedRatio: number) => void
  onOpenCase: () => void
  onSkipAnimation: () => void
  onSpinFinished: () => void
  onCollect: () => void
}

function resolveRigMode(phase: StagePhase): RigMode {
  if (phase === 'requesting') return 'requesting'
  if (phase === 'opening' || phase === 'unfolding') return 'opening'
  if (phase === 'spinning') return 'backdrop'
  return 'idle'
}

export function CaseStage({
  state,
  nowMs,
  phase,
  reelPlan,
  outcome,
  errorMessage,
  onPlayTick,
  onOpenCase,
  onSkipAnimation,
  onSpinFinished,
  onCollect,
}: CaseStageProps) {
  if (state.status === 'upcoming') {
    const countdown = splitCountdown(state.window.startsAt - nowMs)
    return (
      <section className={styles.stage} aria-label="活动尚未开始">
        <div className={styles.caseShowcase}>
          <div className={styles.caseGlow} aria-hidden="true" />
          <Image
            src={NEWYEAR_ASSETS.caseImageUrl}
            alt="2027 跨年武器箱"
            width={280}
            height={217}
            unoptimized
            priority
            className={styles.caseImg}
          />
        </div>
        <div className={styles.countdownBlock}>
          <p className={styles.stageEyebrow}>距离 2027 跨年武器箱开启</p>
          <div className={styles.clockRow} data-testid="newyear-countdown">
            <span className={styles.clockUnit}>
              <strong>{countdown.days}</strong>
              <small>天</small>
            </span>
            <span className={styles.clockSep}>:</span>
            <span className={styles.clockUnit}>
              <strong>{countdown.hours}</strong>
              <small>时</small>
            </span>
            <span className={styles.clockSep}>:</span>
            <span className={styles.clockUnit}>
              <strong>{countdown.minutes}</strong>
              <small>分</small>
            </span>
            <span className={styles.clockSep}>:</span>
            <span className={styles.clockUnit}>
              <strong>{countdown.seconds}</strong>
              <small>秒</small>
            </span>
          </div>
          <p className={styles.stageNote}>
            开启时间：{formatShanghaiDateTime(state.window.startsAt)}（北京时间）
          </p>
        </div>
        <div className={styles.ctaBar}>
          <button type="button" className={styles.disabledBtn} disabled>
            活动未开始 · 敬请期待
          </button>
          {!state.viewer.signedIn ? (
            <Link href={state.rules.loginUrl} className={styles.ghostLink}>
              提前登录账号 →
            </Link>
          ) : null}
        </div>
      </section>
    )
  }

  const inSequence =
    phase === 'opening' || phase === 'unfolding' || phase === 'spinning' || phase === 'revealed'

  if (state.status === 'ended' && !inSequence) {
    return (
      <section className={styles.stage} aria-label="活动已结束">
        <EndedBoard winnerList={state.winnerList} />
      </section>
    )
  }

  if (phase === 'revealed' && outcome) {
    return (
      <section className={styles.stage} aria-label="开箱结果揭晓">
        <RevealPanel
          outcome={outcome}
          canDrawAgain={state.status === 'active'}
          onCollect={onCollect}
          onDrawAgain={onOpenCase}
        />
      </section>
    )
  }

  const remainingCountdown = splitCountdown(state.window.endsAt - nowMs)
  const remainingLabel =
    remainingCountdown.days !== '00'
      ? `${remainingCountdown.days}天 ${remainingCountdown.hours}:${remainingCountdown.minutes}:${remainingCountdown.seconds}`
      : `${remainingCountdown.hours}:${remainingCountdown.minutes}:${remainingCountdown.seconds}`
  const isBusy = phase === 'requesting' || phase === 'opening' || phase === 'unfolding'
  const showReelOverlay = (phase === 'unfolding' || phase === 'spinning') && reelPlan !== null
  const outOfDraws = state.viewer.signedIn && state.viewer.remainingDraws <= 0

  return (
    <section className={styles.stage} aria-label="2027 跨年武器箱开箱区">
      <div className={styles.activeMeta}>
        <span className={styles.activeTimer}>距活动结束 {remainingLabel}</span>
        <span className={styles.activeQuota} data-testid="newyear-remaining-draws">
          {state.viewer.signedIn
            ? `剩余次数 ${state.viewer.remainingDraws} / ${state.viewer.maxDraws}`
            : `登录后可免费开启 ${state.rules.maxDrawsPerUser} 次`}
        </span>
      </div>

      <div className={styles.theater} data-phase={phase}>
        <div className={styles.rigBackdropSlot}>
          <CaseOpeningRig mode={resolveRigMode(phase)} />
        </div>

        {showReelOverlay ? (
          <div className={styles.reelOverlaySlot}>
            <ReelStrip
              reelPlan={reelPlan}
              spinning={phase === 'spinning'}
              onPlayTick={onPlayTick}
              onSkip={onSkipAnimation}
              onFinished={onSpinFinished}
            />
          </div>
        ) : null}
      </div>

      {!showReelOverlay ? (
        <div className={styles.ctaBar}>
          {!state.viewer.signedIn ? (
            <Link
              href={state.rules.loginUrl}
              className={styles.openBtn}
              data-testid="newyear-login-cta"
            >
              登录并开启武器箱
            </Link>
          ) : outOfDraws ? (
            <button type="button" className={styles.disabledBtn} disabled>
              开启次数已用完（0 / {state.viewer.maxDraws}）
            </button>
          ) : (
            <button
              type="button"
              className={styles.openBtn}
              disabled={isBusy}
              onClick={onOpenCase}
              data-testid="newyear-open-btn"
            >
              {phase === 'requesting'
                ? '正在连接武器库…'
                : phase === 'opening'
                  ? '正在解锁武器箱…'
                  : '开启武器箱'}
            </button>
          )}
          {errorMessage ? (
            <p className={styles.errorText} role="alert">
              {errorMessage}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
