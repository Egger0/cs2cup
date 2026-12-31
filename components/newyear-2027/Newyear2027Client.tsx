'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import type {
  Newyear2027DrawSuccessResponse,
  Newyear2027StateResponse,
  Newyear2027Status,
} from '@/lib/newyear-2027/types'
import { fetchNewyearState, postNewyearDraw, preloadNewyearImages } from './api'
import { OPEN_SEQUENCE_TIMING, createDrawRequestId, mergeDrawOutcome } from './assets'
import { NewyearSoundEngine, readStoredMuted } from './audio'
import { CaseStage, type StagePhase } from './CaseStage'
import { LotterySections } from './LotterySections'
import { buildReelPlan, type ReelPlan } from './reel-engine'
import styles from './Newyear2027Client.module.css'

const STATUS_LABELS: Record<Newyear2027Status, string> = {
  upcoming: '即将开启',
  active: '进行中',
  ended: '已结束',
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function Newyear2027Client() {
  const [state, setState] = useState<Newyear2027StateResponse | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [nowMs, setNowMs] = useState<number>(() => Date.now())
  const [phase, setPhase] = useState<StagePhase>('idle')
  const [reelPlan, setReelPlan] = useState<ReelPlan | null>(null)
  const [outcome, setOutcome] = useState<Newyear2027DrawSuccessResponse | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [muted, setMuted] = useState<boolean>(false)

  const serverOffsetRef = useRef<number>(0)
  const soundRef = useRef<NewyearSoundEngine | null>(null)
  const unfoldTimerRef = useRef<number | null>(null)
  const spinTimerRef = useRef<number | null>(null)
  const pendingRequestIdRef = useRef<string | null>(null)
  const boundaryRefreshRef = useRef<string | null>(null)
  const outcomeRef = useRef<Newyear2027DrawSuccessResponse | null>(null)

  const clearStageTimers = useCallback(() => {
    if (unfoldTimerRef.current !== null) {
      window.clearTimeout(unfoldTimerRef.current)
      unfoldTimerRef.current = null
    }
    if (spinTimerRef.current !== null) {
      window.clearTimeout(spinTimerRef.current)
      spinTimerRef.current = null
    }
  }, [])

  const refreshState = useCallback(async () => {
    const result = await fetchNewyearState()
    if (!result.ok) {
      setLoadError(result.error)
      return
    }
    const offset = result.data.serverTime - Date.now()
    serverOffsetRef.current = offset
    setNowMs(Date.now() + offset)
    setState(result.data)
    setLoadError(null)
    preloadNewyearImages(result.data.prizes)
  }, [])

  useEffect(() => {
    const initialMuted = readStoredMuted()
    const engine = new NewyearSoundEngine(initialMuted)
    soundRef.current = engine
    let alive = true
    Promise.resolve().then(() => {
      if (!alive) return
      setMuted(initialMuted)
      void refreshState()
    })
    return () => {
      alive = false
      clearStageTimers()
      engine.dispose()
      soundRef.current = null
    }
  }, [refreshState, clearStageTimers])

  useEffect(() => {
    if (!state) return
    const timer = window.setInterval(() => {
      const calibrated = Date.now() + serverOffsetRef.current
      setNowMs(calibrated)
      if (
        state.status === 'upcoming' &&
        calibrated >= state.window.startsAt &&
        boundaryRefreshRef.current !== 'to-active'
      ) {
        boundaryRefreshRef.current = 'to-active'
        void refreshState()
      } else if (
        state.status === 'active' &&
        calibrated > state.window.endsAt &&
        boundaryRefreshRef.current !== 'to-ended'
      ) {
        boundaryRefreshRef.current = 'to-ended'
        void refreshState()
      }
    }, 1000)
    return () => window.clearInterval(timer)
  }, [state, refreshState])

  const completeReveal = useCallback(
    (result: Newyear2027DrawSuccessResponse) => {
      clearStageTimers()
      soundRef.current?.playReveal(result.tier)
      setState(prev => mergeDrawOutcome(prev, result, true))
      setPhase('revealed')
      void refreshState()
    },
    [refreshState, clearStageTimers],
  )

  const handleToggleMute = useCallback(() => {
    setMuted(prev => {
      const next = !prev
      soundRef.current?.setMuted(next)
      return next
    })
  }, [])

  const handleOpenCase = useCallback(async () => {
    if (!state || state.status !== 'active') return
    if (
      phase === 'requesting' ||
      phase === 'opening' ||
      phase === 'unfolding' ||
      phase === 'spinning'
    ) {
      return
    }
    if (!state.viewer.signedIn) {
      window.location.assign(state.rules.loginUrl)
      return
    }
    if (state.viewer.remainingDraws <= 0) {
      setActionError('你的开启次数已全部用完。')
      return
    }

    soundRef.current?.unlock()
    setActionError(null)
    setPhase('requesting')

    const requestId = pendingRequestIdRef.current ?? createDrawRequestId()
    pendingRequestIdRef.current = requestId
    const res = await postNewyearDraw(requestId)

    if (!res.ok) {
      setPhase('idle')
      if (res.networkError) {
        setActionError('网络波动未收到结果，再次点击将使用同一凭证安全重试。')
        return
      }
      pendingRequestIdRef.current = null
      if (res.payload.code === 'UNAUTHORIZED') {
        window.location.assign(res.payload.loginUrl ?? state.rules.loginUrl)
        return
      }
      setActionError(res.payload.error || '开箱请求失败，请重试。')
      void refreshState()
      return
    }

    pendingRequestIdRef.current = null
    outcomeRef.current = res.data
    setOutcome(res.data)
    setState(prev => mergeDrawOutcome(prev, res.data, false))

    const hasLimited = state.myDraws.some(record => record.tier !== 'blue')
    const pool = state.prizes.filter(
      prize => prize.isFallback || (!hasLimited && (prize.stockLeft ?? 0) > 0),
    )
    const plan = buildReelPlan(pool, res.data.prize)
    setReelPlan(plan)

    if (prefersReducedMotion()) {
      completeReveal(res.data)
      return
    }

    clearStageTimers()
    setPhase('opening')
    soundRef.current?.playOpen()
    unfoldTimerRef.current = window.setTimeout(() => {
      unfoldTimerRef.current = null
      setPhase('unfolding')
    }, OPEN_SEQUENCE_TIMING.reelEnterDelayMs)
    spinTimerRef.current = window.setTimeout(() => {
      spinTimerRef.current = null
      setPhase('spinning')
    }, plan.openingDurationMs)
  }, [state, phase, refreshState, completeReveal, clearStageTimers])

  const handleSkipAnimation = useCallback(() => {
    if (outcomeRef.current) completeReveal(outcomeRef.current)
  }, [completeReveal])

  const handleSpinFinished = useCallback(() => {
    if (outcomeRef.current) completeReveal(outcomeRef.current)
  }, [completeReveal])

  const handlePlayTick = useCallback((speedRatio: number) => {
    soundRef.current?.playTick(speedRatio)
  }, [])

  const handleCollect = useCallback(() => {
    setPhase('idle')
    setReelPlan(null)
    setOutcome(null)
    outcomeRef.current = null
    void refreshState()
  }, [refreshState])

  return (
    <div className={styles.page} data-newyear-2027="">
      <div className={styles.inner}>
        <header className={styles.heroBar}>
          <div className={styles.titleWrap}>
            <span className={styles.seasonTag}>CS2CUP · NEW YEAR CONTAINER</span>
            <div className={styles.titleRow}>
              <h1 className={styles.title}>2027 · 电竞社跨年开箱</h1>
              {state ? (
                <span className={styles.statusPill} data-status={state.status}>
                  {STATUS_LABELS[state.status]}
                </span>
              ) : null}
            </div>
          </div>

          <div className={styles.toolbar}>
            <button
              type="button"
              className={styles.muteBtn}
              onClick={handleToggleMute}
              aria-pressed={muted}
              data-testid="newyear-mute-btn"
            >
              {muted ? '音效已静音' : '音效开启'}
            </button>
            {state ? (
              state.viewer.signedIn ? (
                <span className={styles.viewerChip}>
                  {state.viewer.displayName ?? '已登录'} · 剩 {state.viewer.remainingDraws} 次
                </span>
              ) : (
                <Link href={state.rules.loginUrl} className={styles.loginChip}>
                  登录参与
                </Link>
              )
            ) : null}
          </div>
        </header>

        {loadError && !state ? (
          <section className={styles.fallbackCard} role="alert">
            <p>{loadError}</p>
            <button type="button" className={styles.retryBtn} onClick={() => void refreshState()}>
              重新加载
            </button>
          </section>
        ) : !state ? (
          <section className={styles.skeletonStage} aria-busy="true" aria-label="加载武器箱中">
            <div className={styles.skeletonBox} />
            <p>正在校准服务器时间并加载 2027 跨年武器箱…</p>
          </section>
        ) : (
          <>
            <CaseStage
              state={state}
              nowMs={nowMs}
              phase={phase}
              reelPlan={reelPlan}
              outcome={outcome}
              errorMessage={actionError}
              onPlayTick={handlePlayTick}
              onOpenCase={() => void handleOpenCase()}
              onSkipAnimation={handleSkipAnimation}
              onSpinFinished={handleSpinFinished}
              onCollect={handleCollect}
            />
            <LotterySections state={state} />
          </>
        )}
      </div>
    </div>
  )
}
