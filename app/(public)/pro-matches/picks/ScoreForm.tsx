'use client'

import { useActionState } from 'react'
import { placeProPickAction } from './actions'
import styles from './picks.module.css'

export function ScoreForm({
  matchId,
  options,
  maximum,
}: {
  matchId: number
  options: string[]
  maximum: number
}) {
  const [message, action, pending] = useActionState(placeProPickAction.bind(null, matchId), '')
  return (
    <form action={action} className={styles.form}>
      <label>
        猜最终比分
        <select name="score" required defaultValue="">
          <option value="" disabled>
            选择比分
          </option>
          {options.map(option => (
            <option key={option}>{option}</option>
          ))}
        </select>
      </label>
      <label>
        投入星尘
        <input name="stake" type="number" min={10} max={maximum} defaultValue={10} required />
      </label>
      <button type="submit" disabled={pending}>
        {pending ? '正在提交…' : '确认投入'}
      </button>
      <p className={styles.muted}>每场限提交一次，确认后以当前比分选项入池。</p>
      {message ? <p role="status">{message}</p> : null}
    </form>
  )
}
