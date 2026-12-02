'use client'

import { useActionState } from 'react'
import { placeProPickAction } from './actions'
import styles from './picks.module.css'

export function WinnerForm({
  matchId,
  teamA,
  teamB,
  maximum,
}: {
  matchId: number
  teamA: string
  teamB: string
  maximum: number
}) {
  const [message, action, pending] = useActionState(placeProPickAction.bind(null, matchId), '')
  return (
    <form action={action} className={styles.form}>
      <label>
        选择获胜队伍
        <select name="winnerSide" required defaultValue="">
          <option value="" disabled>
            选择队伍
          </option>
          <option value="A">A · {teamA}</option>
          <option value="B">B · {teamB}</option>
        </select>
      </label>
      <label>
        投入星尘
        <input name="stake" type="number" min={10} max={maximum} defaultValue={10} required />
      </label>
      <button type="submit" disabled={pending}>
        {pending ? '正在提交…' : '确认投入'}
      </button>
      <p className={styles.muted}>
        每场至少投入 10 星尘，最多可用当前余额。每个账号每场限提交一次。
      </p>
      {message ? <p role="status">{message}</p> : null}
    </form>
  )
}
