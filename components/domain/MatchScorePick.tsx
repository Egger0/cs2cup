'use client'

import Link from 'next/link'
import { useEffect, useId, useState, type FormEvent } from 'react'
import type { readScorePick } from '@/lib/qq-score-picks'
import styles from './MatchPrediction.module.css'

type Pick = NonNullable<Awaited<ReturnType<typeof readScorePick>>>
type Payload = { pick: Pick | null; signedIn?: boolean }

export function MatchScorePick({ matchId }: { matchId: number }) {
  const heading = useId()
  const [data, setData] = useState<Payload | null>(null)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const endpoint = `/api/matches/${matchId}/score-pick`

  useEffect(() => {
    const controller = new AbortController()
    fetch(endpoint, { signal: controller.signal })
      .then(response => response.json() as Promise<Payload>)
      .then(setData)
      .catch(() => undefined)
    return () => controller.abort()
  }, [endpoint])

  const pick = data?.pick
  if (!pick || (!pick.open && pick.scoreA === null)) return null
  const wins = Math.floor(pick.bestOf / 2) + 1
  const scores = Array.from({ length: wins }, (_, score) => [
    `${wins}:${score}`,
    `${score}:${wins}`,
  ]).flat()
  const saved = pick.scoreA === null ? '' : `${pick.scoreA}:${pick.scoreB}`

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || !pick) return
    const score = String(new FormData(event.currentTarget).get('score'))
    setPending(true)
    setMessage(null)
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        body: new URLSearchParams({ score, teamA: String(pick.teamA), teamB: String(pick.teamB) }),
      })
      const result = (await response.json()) as { ok?: boolean; error?: string }
      if (!result.ok) {
        setMessage({ ok: false, text: result.error ?? '比分竞猜暂时不可用，请稍后重试。' })
        return
      }
      const scoreA = Number(score.charAt(0))
      const scoreB = Number(score.charAt(2))
      setData({ signedIn: true, pick: { ...pick, scoreA, scoreB } })
      setMessage({ ok: true, text: '比分已保存，将计入 QQ 群竞猜榜。' })
    } catch {
      setMessage({ ok: false, text: '比分竞猜暂时不可用，请稍后重试。' })
    } finally {
      setPending(false)
    }
  }

  return (
    <section className={styles.panel} aria-labelledby={heading} aria-busy={pending}>
      <header className={styles.head}>
        <h2 id={heading}>猜比分</h2>
        <p>
          {pick.tagA} 对 {pick.tagB} · BO{pick.bestOf} · 和 QQ 群共用竞猜记录
        </p>
      </header>
      {saved ? <p className={styles.receipt}>你最后提交的比分为 {saved}</p> : null}
      {pick.open && data?.signedIn ? (
        <form className={styles.form} onSubmit={submit}>
          <label className={styles.scoreSelect}>
            最终比分
            <select name="score" defaultValue={saved} required>
              <option value="" disabled>
                选择比分
              </option>
              {scores.map(score => (
                <option key={score}>{score}</option>
              ))}
            </select>
          </label>
          <button className={styles.submit} disabled={pending}>
            {pending ? '正在保存…' : saved ? '更新预测' : '提交预测'}
          </button>
        </form>
      ) : pick.open ? (
        <p className={styles.gate}>
          <Link href="/login">登录</Link>后参与比分竞猜。
        </p>
      ) : (
        <p className={styles.gate}>比分竞猜已截止。</p>
      )}
      {message ? (
        <p
          className={message.ok ? styles.success : styles.error}
          role={message.ok ? 'status' : 'alert'}
        >
          {message.text}
        </p>
      ) : null}
    </section>
  )
}
