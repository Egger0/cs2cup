'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import type {
  Newyear2027DrawSuccessResponse,
  Newyear2027ErrorResponse,
  Newyear2027StateResponse,
  Newyear2027Status,
} from '@/lib/newyear-2027/types'
import { NEWYEAR_ASSETS, createDrawRequestId, mergeDrawOutcome } from './assets'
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
  const unlockTimerRef = useRef<number | null>(null)
  const pendingRequestIdRef = useRef<string | null>(null)
  const boundaryRefreshRef = useRef<string | null>(null)
  const outcomeRef = useRef<Newyear2027DrawSuccessResponse | null>(null)

  const fetchState = useCallback(async () => {
    try {
      const response = await fetch('/api/newyear-2027/state', {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
      })
      if (!response.ok) {
        setLoadError('无法获取活动状态，请稍后刷新重试。')
        return
      }
      const data = (await response.json()) as Newyear2027StateResponse
      if (!data.ok) {
        setLoadError('活动数据异常，请稍后刷新重试。')
        return
      }
      const offset = data.serverTime - Date.now()
      serverOffsetRef.current = offset
      setNowMs(Date.now() + offset)
      setState(data)
      setLoadError(null)
      if (typeof window !== 'undefined') {
        const urls = new Set([
          NEWYEAR_ASSETS.goldSpecialImageUrl,
          ...data.prizes.map(prize => prize.imageUrl),
        ])
        for (const url of urls) {
          const img = new window.Image()
          img.src = url
        }
      }
    } catch {
      setLoadError('网络连接异常，请检查网络后重试。')
    }
  }, [])

  useEffect(() => {
    const initialMuted = readStoredMuted()
    const engine = new NewyearSoundEngine(initialMuted)
    soundRef.current = engine
    let alive = true
    Promise.resolve().then(() => {
      if (!alive) return
      setMuted(initialMuted)
      void fetchState()
    })
    return () => {
      alive = false
      if (unlockTimerRef.current !== null) window.clearTimeout(unlockTimerRef.current)
      engine.dispose()
      soundRef.current = null
    }
  }, [fetchState])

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
        void fetchState()
      } else if (
        state.status === 'active' &&
        calibrated > state.window.endsAt &&
        boundaryRefreshRef.current !== 'to-ended'
      ) {
        boundaryRefreshRef.current = 'to-ended'
        void fetchState()
      }
    }, 1000)
    return () => window.clearInterval(timer)
  }, [state, fetchState])

  const completeReveal = useCallback(
    (result: Newyear2027DrawSuccessResponse) => {
      if (unlockTimerRef.current !== null) {
        window.clearTimeout(unlockTimerRef.current)
        unlockTimerRef.current = null
      }
      soundRef.current?.playReveal(result.tier)
      setState(prev => mergeDrawOutcome(prev, result, true))
      setPhase('revealed')
      void fetchState()
    },
    [fetchState],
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
    if (phase === 'requesting' || phase === 'unlocking' || phase === 'spinning') return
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

    try {
      const response = await fetch('/api/newyear-2027/draw', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId }),
      })
      const payload = (await response.json()) as
        | Newyear2027DrawSuccessResponse
        | Newyear2027ErrorResponse

      if (!response.ok || !payload.ok) {
        pendingRequestIdRef.current = null
        setPhase('idle')
        const err = payload as Newyear2027ErrorResponse
        if (err.code === 'UNAUTHORIZED') {
          window.location.assign(err.loginUrl ?? state.rules.loginUrl)
          return
        }
        setActionError(err.error || '开箱请求失败，请重试。')
        void fetchState()
        return
      }

      pendingRequestIdRef.current = null
      outcomeRef.current = payload
      setOutcome(payload)
      setState(prev => mergeDrawOutcome(prev, payload, false))

      const plan = buildReelPlan(state.prizes, payload.prize)
      setReelPlan(plan)

      if (prefersReducedMotion()) {
        completeReveal(payload)
        return
      }

      setPhase('unlocking')
      soundRef.current?.playOpen()
      unlockTimerRef.current = window.setTimeout(() => {
        unlockTimerRef.current = null
        setPhase('spinning')
      }, plan.unlockDurationMs)
    } catch {
      setPhase('idle')
      setActionError('网络波动未收到结果，再次点击将使用同一凭证安全重试。')
    }
  }, [state, phase, fetchState, completeReveal])

  const handleSkipAnimation = useCallback(() => {
    const current = outcomeRef.current
    if (!current) return
    completeReveal(current)
  }, [completeReveal])

  const handleSpinFinished = useCallback(() => {
    const current = outcomeRef.current
    if (!current) return
    completeReveal(current)
  }, [completeReveal])

  const handlePlayTick = useCallback((speedRatio: number) => {
    soundRef.current?.playTick(speedRatio)
  }, [])

  const handleCollect = useCallback(() => {
    setPhase('idle')
    setReelPlan(null)
    setOutcome(null)
    outcomeRef.current = null
    void fetchState()
  }, [fetchState])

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
            <button type="button" className={styles.retryBtn} onClick={() => void fetchState()}>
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
